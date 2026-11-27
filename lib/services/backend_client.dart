import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:http/http.dart' as http;

class BackendUser {
  final String uid;
  final String email;
  final bool emailVerified;

  const BackendUser({
    required this.uid,
    required this.email,
    this.emailVerified = true,
  });

  Future<void> sendEmailVerification() =>
      BackendAuth.instance.requestEmailVerification();

  Future<void> reload() => BackendAuth.instance.restoreSession();
}

class BackendAuthException implements Exception {
  final String message;
  final String code;
  const BackendAuthException(this.message) : code = 'backend_error';
  const BackendAuthException.withCode(this.message, this.code);

  @override
  String toString() => message;
}

class BackendAuth {
  BackendAuth._();
  static final BackendAuth instance = BackendAuth._();
  BackendUser? currentUser;

  Future<void> register(String email, String password) async {
    try {
      final credential = await FirebaseAuth.instance
          .createUserWithEmailAndPassword(email: email, password: password);
      await credential.user?.sendEmailVerification();
      await restoreSession();
    } on FirebaseAuthException catch (error) {
      throw BackendAuthException.withCode(
        error.message ?? 'Registration failed',
        error.code,
      );
    }
  }

  Future<void> createUserWithEmailAndPassword({
    required String email,
    required String password,
  }) => register(email, password);

  Future<void> signInWithEmailAndPassword({
    required String email,
    required String password,
  }) async {
    try {
      await FirebaseAuth.instance.signInWithEmailAndPassword(
        email: email,
        password: password,
      );
      await restoreSession();
    } on FirebaseAuthException catch (error) {
      throw BackendAuthException.withCode(
        error.message ?? 'Login failed',
        error.code,
      );
    }
  }

  Future<void> sendPasswordResetEmail({required String email}) async {
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email);
    } on FirebaseAuthException catch (error) {
      throw BackendAuthException.withCode(
        error.message ?? 'Password reset failed',
        error.code,
      );
    }
  }

  Future<void> requestEmailVerification() async {
    await FirebaseAuth.instance.currentUser?.sendEmailVerification();
  }

  Future<void> confirmPasswordReset(String token, String password) async {
    await FirebaseAuth.instance.confirmPasswordReset(
      code: token,
      newPassword: password,
    );
  }

  Future<void> signOut() async {
    await GoogleSignIn().signOut();
    await FirebaseAuth.instance.signOut();
    currentUser = null;
  }

  Future<void> restoreSession() async {
    final firebaseUser = FirebaseAuth.instance.currentUser;
    if (firebaseUser == null) {
      currentUser = null;
      return;
    }
    await firebaseUser.reload();
    final response = await BackendClient.instance.request('GET', '/auth/me');
    if (response.statusCode >= 300) {
      await signOut();
      throw BackendAuthException(BackendClient.errorMessage(response));
    }
    final data = BackendClient.decode(response);
    currentUser = BackendUser(
      uid: data['id'] as String,
      email: data['email'] as String,
      emailVerified:
          data['emailVerified'] as bool? ?? firebaseUser.emailVerified,
    );
  }

  Future<void> signInWithCredential(Object credential) {
    throw const BackendAuthException(
      'Social sign-in must be configured as a NestJS OAuth provider.',
    );
  }

  Stream<BackendUser?> authStateChanges() {
    return FirebaseAuth.instance.authStateChanges().asyncMap((fbUser) async {
      if (fbUser == null) {
        currentUser = null;
        return null;
      }
      if (currentUser != null && currentUser!.uid == fbUser.uid) {
        return currentUser;
      }
      await restoreSession();
      return currentUser;
    });
  }
}

class BackendClient {
  BackendClient._();
  static final BackendClient instance = BackendClient._();
  String baseUrl = 'http://localhost:3000/api';

  void configure(String url) {
    baseUrl = url.replaceAll(RegExp(r'/$'), '');
  }

  Future<http.Response> request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? query,
    bool authenticated = true,
    Uint8List? bytes,
    String? contentType,
  }) async {
    String? token;
    if (authenticated) {
      token = await FirebaseAuth.instance.currentUser?.getIdToken();
    }
    return _send(
      method,
      path,
      body: body,
      query: query,
      token: token,
      bytes: bytes,
      contentType: contentType,
    );
  }

  Future<http.Response> _send(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? query,
    String? token,
    Uint8List? bytes,
    String? contentType,
  }) {
    final uri = Uri.parse('$baseUrl$path').replace(queryParameters: query);
    final headers = <String, String>{
      if (token != null) 'Authorization': 'Bearer $token',
      if (body != null) 'Content-Type': 'application/json',
      if (contentType != null) 'Content-Type': contentType,
    };
    final encoded = bytes ?? (body == null ? null : jsonEncode(body));
    switch (method) {
      case 'GET':
        return http.get(uri, headers: headers);
      case 'POST':
        return http.post(uri, headers: headers, body: encoded);
      case 'PATCH':
        return http.patch(uri, headers: headers, body: encoded);
      case 'DELETE':
        return http.delete(uri, headers: headers);
      default:
        throw ArgumentError('Unsupported HTTP method: $method');
    }
  }

  BackendQuery from(String table) => BackendQuery(this, table);
  BackendStorage get storage => BackendStorage(this, '');

  Future<dynamic> rpc(String function, {Map<String, dynamic>? params}) async {
    final response = await request(
      'POST',
      '/rpc/$function',
      body: params ?? const {},
    );
    if (response.statusCode >= 300) {
      throw BackendAuthException(errorMessage(response));
    }
    return jsonDecode(response.body);
  }

  static String resolveImageUrl(dynamic rawUrl) {
    if (rawUrl == null) return '';
    String? url;
    if (rawUrl is Map) {
      url =
          rawUrl['url']?.toString() ??
          rawUrl['image_url']?.toString() ??
          rawUrl['guest_photo_url']?.toString() ??
          rawUrl['profile_image']?.toString() ??
          rawUrl['avatar_url']?.toString() ??
          rawUrl['cover_image_url']?.toString() ??
          rawUrl['publicUrl']?.toString() ??
          rawUrl['path']?.toString();
    } else {
      url = rawUrl.toString();
    }
    if (url == null || url.trim().isEmpty) return '';
    final trimmed = url.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    if (trimmed.startsWith('/')) {
      return '${BackendClient.instance.baseUrl}$trimmed';
    }
    return '${BackendClient.instance.baseUrl}/storage/presigned-download/$trimmed';
  }

  static Map<String, dynamic> decode(http.Response response) {
    final value = jsonDecode(response.body);
    return value is Map<String, dynamic> ? value : {'data': value};
  }

  static String errorMessage(http.Response response) {
    final value = jsonDecode(response.body);
    if (value is Map<String, dynamic> && value['message'] != null) {
      return value['message'].toString();
    }
    return 'Request failed (${response.statusCode})';
  }
}

class BackendQuery implements Future<dynamic> {
  BackendQuery(this.client, this.table);
  final BackendClient client;
  final String table;
  String? fields;
  final filters = <String, String>{};
  String? orderField;
  bool ascending = true;
  int? maxRows;
  String method = 'GET';
  Map<String, dynamic>? body;

  BackendQuery select([String? value]) {
    fields = value;
    return this;
  }

  BackendQuery eq(String field, dynamic value) {
    filters[field] = value.toString();
    return this;
  }

  BackendQuery order(String field, {bool ascending = true}) {
    orderField = field;
    this.ascending = ascending;
    return this;
  }

  BackendQuery limit(int value) {
    maxRows = value;
    return this;
  }

  BackendQuery insert(Map<String, dynamic> value) {
    method = 'POST';
    body = value;
    return this;
  }

  BackendQuery update(Map<String, dynamic> value) {
    method = 'PATCH';
    body = value;
    return this;
  }

  BackendQuery upsert(Map<String, dynamic> value) {
    method = 'POST';
    body = value;
    return this;
  }

  BackendQuery delete() {
    method = 'DELETE';
    return this;
  }

  Future<dynamic> maybeSingle() => _execute(single: true, required: false);
  Future<dynamic> single() => _execute(single: true, required: true);
  Future<dynamic> execute() => _execute();

  Future<dynamic>? _future;
  Future<dynamic> get _delegate => _future ??= _execute();

  @override
  Stream<dynamic> asStream() => _delegate.asStream();

  @override
  Future<dynamic> catchError(
    Function onError, {
    bool Function(Object error)? test,
  }) => _delegate.catchError(onError, test: test);

  @override
  Future<R> then<R>(
    FutureOr<R> Function(dynamic value) onValue, {
    Function? onError,
  }) => _delegate.then(onValue, onError: onError);

  @override
  Future<dynamic> whenComplete(FutureOr<void> Function() action) =>
      _delegate.whenComplete(action);

  @override
  Future<dynamic> timeout(
    Duration timeLimit, {
    FutureOr<dynamic> Function()? onTimeout,
  }) => _delegate.timeout(timeLimit, onTimeout: onTimeout);

  Future<dynamic> _execute({bool single = false, bool required = false}) async {
    final query = <String, String>{
      ...filters.map((key, value) => MapEntry('filter[$key]', value)),
      if (fields != null) 'select': fields!,
      if (orderField != null) 'order': orderField!,
      if (orderField != null) 'ascending': ascending.toString(),
      if (maxRows != null) 'limit': maxRows.toString(),
      if (single) 'single': 'true',
      if (required) 'required': 'true',
    };
    final isProfileRequest = table == 'profiles';
    final requestMethod =
        isProfileRequest && (method == 'POST' || method == 'PATCH')
        ? 'POST'
        : method;
    final requestBody = isProfileRequest && requestMethod == 'POST'
        ? {'data': _profileData(body ?? const {})}
        : body;
    final response = await client.request(
      requestMethod,
      isProfileRequest ? '/profiles' : '/data/$table',
      query: isProfileRequest ? null : query,
      body: requestBody,
    );
    if (response.statusCode >= 300) {
      throw BackendAuthException(BackendClient.errorMessage(response));
    }
    final decoded = jsonDecode(response.body);
    if (isProfileRequest) {
      final records = decoded is List ? decoded : [decoded];
      final profiles = records
          .whereType<Map<String, dynamic>>()
          .map((profile) => {...profile, 'profile_image': profile['photo_url']})
          .toList();
      if (single) {
        if (profiles.isEmpty && required) {
          throw const BackendAuthException('Profile not found');
        }
        return profiles.isEmpty ? null : profiles.first;
      }
      return profiles;
    }
    if (decoded is Map<String, dynamic> && decoded.containsKey('data')) {
      return decoded['data'];
    }
    return decoded;
  }

  Map<String, dynamic> _profileData(Map<String, dynamic> profile) {
    final data = Map<String, dynamic>.from(profile);
    if (!data.containsKey('photo_url') && data['profile_image'] is String) {
      data['photo_url'] = data['profile_image'];
    }
    data.remove('id');
    data.remove('profile_image');
    return data;
  }
}

class FileOptions {
  const FileOptions({this.contentType, this.upsert});
  final String? contentType;
  final bool? upsert;
}

class BackendStorage {
  BackendStorage(this.client, this.bucket);
  final BackendClient client;
  final String bucket;

  BackendStorage from(String name) => BackendStorage(client, name);

  Future<void> upload(
    String path,
    Object bytes, {
    FileOptions? fileOptions,
  }) async {
    final data = bytes is Uint8List
        ? bytes
        : throw ArgumentError('File bytes are required');
    final response = await client.request(
      'POST',
      '/storage/presigned-upload',
      body: {
        'key': '$bucket/$path',
        'contentType': fileOptions?.contentType ?? 'application/octet-stream',
      },
    );
    if (response.statusCode >= 300) {
      throw BackendAuthException(BackendClient.errorMessage(response));
    }
    final uploadUrl = (BackendClient.decode(response)['url'] as String?)!;
    final uploadResponse = await http.put(
      Uri.parse(uploadUrl),
      headers: {
        'Content-Type': fileOptions?.contentType ?? 'application/octet-stream',
      },
      body: data,
    );
    if (uploadResponse.statusCode >= 300) {
      throw BackendAuthException(
        'Storage upload failed (${uploadResponse.statusCode})',
      );
    }
  }

  Future<void> uploadBinary(
    String path,
    Object bytes, {
    FileOptions? fileOptions,
  }) => upload(path, bytes, fileOptions: fileOptions);

  String getPublicUrl(String path) =>
      '${client.baseUrl}/storage/presigned-download/$bucket/$path';

  Future<void> remove(List<String> paths) async {
    for (final path in paths) {
      await client.request('DELETE', '/storage/$bucket/$path');
    }
  }
}

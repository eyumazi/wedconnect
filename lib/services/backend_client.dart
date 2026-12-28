import 'dart:async';
import 'dart:convert';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, kIsWeb, Uint8List;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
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

enum BackendAuthStatus {
  unauthenticated,
  emailVerificationRequired,
  mfaEnrollmentRequired,
  mfaVerificationRequired,
  authenticated,
}

class BackendAuth {
  BackendAuth._();
  static final BackendAuth instance = BackendAuth._();
  BackendUser? currentUser;
  BackendAuthStatus status = BackendAuthStatus.unauthenticated;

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

  Future<void> signOut() => _signOut(revokeAll: false);

  Future<void> signOutEverywhere() => _signOut(revokeAll: true);

  Future<void> _signOut({required bool revokeAll}) async {
    http.Response? response;
    try {
      if (FirebaseAuth.instance.currentUser != null) {
        response = await BackendClient.instance.request(
          'POST',
          revokeAll ? '/auth/logout-all' : '/auth/mfa/logout',
        );
      }
    } finally {
      try {
        await GoogleSignIn().signOut();
      } finally {
        try {
          await FirebaseAuth.instance.signOut();
        } finally {
          currentUser = null;
          status = BackendAuthStatus.unauthenticated;
        }
      }
    }
    if (response != null && response.statusCode >= 300) {
      throw BackendAuthException(BackendClient.errorMessage(response));
    }
  }

  Future<BackendAuthStatus> restoreSession() async {
    var firebaseUser = FirebaseAuth.instance.currentUser;
    if (firebaseUser == null) {
      currentUser = null;
      status = BackendAuthStatus.unauthenticated;
      return status;
    }
    await firebaseUser.reload();
    firebaseUser = FirebaseAuth.instance.currentUser;
    if (firebaseUser == null) {
      currentUser = null;
      status = BackendAuthStatus.unauthenticated;
      return status;
    }
    if (!firebaseUser.emailVerified) {
      currentUser = BackendUser(
        uid: firebaseUser.uid,
        email: firebaseUser.email ?? '',
        emailVerified: false,
      );
      status = BackendAuthStatus.emailVerificationRequired;
      return status;
    }

    // Verification links update the user record before the cached ID token.
    // Refresh it so the server receives email_verified=true.
    await firebaseUser.getIdToken(true);

    final response = await BackendClient.instance.request(
      'GET',
      '/auth/mfa/status',
    );
    if (response.statusCode >= 300) {
      throw BackendAuthException(BackendClient.errorMessage(response));
    }
    final authStatus = BackendClient.decode(response)['status'];
    if (authStatus == 'enrollment_required') {
      status = BackendAuthStatus.mfaEnrollmentRequired;
      return status;
    }
    if (authStatus == 'verification_required') {
      status = BackendAuthStatus.mfaVerificationRequired;
      return status;
    }
    if (authStatus != 'verified') {
      throw const BackendAuthException('Unexpected MFA status from server.');
    }

    final profileResponse = await BackendClient.instance.request(
      'GET',
      '/auth/me',
    );
    if (profileResponse.statusCode >= 300) {
      throw BackendAuthException(BackendClient.errorMessage(profileResponse));
    }
    final data = BackendClient.decode(profileResponse);
    currentUser = BackendUser(
      uid: data['id'] as String,
      email: data['email'] as String? ?? firebaseUser.email ?? '',
      emailVerified: data['emailVerified'] as bool? ?? true,
    );
    status = BackendAuthStatus.authenticated;
    return status;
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
      final restoredStatus = await restoreSession();
      return restoredStatus == BackendAuthStatus.authenticated
          ? currentUser
          : null;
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
    Map<String, String>? headers,
  }) async {
    String? token;
    if (authenticated) {
      token = await FirebaseAuth.instance.currentUser?.getIdToken();
    }
    final appCheckToken = await _getAppCheckToken();
    if (appCheckToken == null || appCheckToken.isEmpty) {
      throw const BackendAuthException(
        'Firebase App Check did not provide a valid token.',
      );
    }
    return _send(
      method,
      path,
      body: body,
      query: query,
      token: token,
      appCheckToken: appCheckToken,
      bytes: bytes,
      contentType: contentType,
      extraHeaders: headers,
    );
  }

  Future<String?> _getAppCheckToken() async {
    try {
      return await FirebaseAppCheck.instance.getToken();
    } catch (error) {
      final detail = error.toString();
      final platformHint =
          !kIsWeb && defaultTargetPlatform == TargetPlatform.android
          ? 'For an Android debug build, register its App Check debug token '
                'in Firebase Console > App Check > Manage debug tokens, then '
                'restart the app.'
          : 'Check that this app is registered with the correct Firebase App '
                'Check provider and that its attestation is configured.';
      throw BackendAuthException(
        'Could not obtain a Firebase App Check token. $platformHint '
        'Details: $detail',
      );
    }
  }

  Future<http.Response> _send(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? query,
    String? token,
    String? appCheckToken,
    Uint8List? bytes,
    String? contentType,
    Map<String, String>? extraHeaders,
  }) {
    final uri = Uri.parse('$baseUrl$path').replace(queryParameters: query);
    final headers = <String, String>{
      if (token != null) 'Authorization': 'Bearer $token',
      if (appCheckToken != null) 'X-Firebase-AppCheck': appCheckToken,
      if (body != null) 'Content-Type': 'application/json',
      if (contentType != null) 'Content-Type': contentType,
      ...?extraHeaders,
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

  /// Fetches image bytes from a backend storage URL with the Firebase Bearer token.
  ///
  /// Step 1: authenticated GET to the backend download endpoint (guarded by JwtAuthGuard).
  /// Step 2: backend issues a 302 redirect to a short-lived B2 presigned URL.
  /// Step 3: we follow the redirect WITHOUT the Bearer token (B2 uses query-string auth).
  ///
  /// Uses an in-memory cache keyed by the resolved URL to avoid re-fetching the same
  /// image within a single app session. The cache is shared across all widgets.
  static final _imageCache = <String, Uint8List>{};

  Future<Uint8List?> fetchImageBytes(String url, {String? guestToken}) async {
    if (url.isEmpty) return null;
    final cached = _imageCache[url];
    if (cached != null) return cached;
    try {
      final token = await FirebaseAuth.instance.currentUser?.getIdToken();
      final appCheckToken = await _getAppCheckToken();
      if (appCheckToken == null || appCheckToken.isEmpty) {
        throw const BackendAuthException(
          'Firebase App Check did not provide a valid token.',
        );
      }
      final client = http.Client();
      try {
        // Step 1 — authenticated request, do NOT follow redirects automatically.
        final requestUrl = guestToken == null ? url : _guestStorageUrl(url);
        if (requestUrl == null) return null;
        final request = http.Request('GET', Uri.parse(requestUrl))
          ..followRedirects = false
          ..headers['Authorization'] = token != null ? 'Bearer $token' : '';
        request.headers['X-Firebase-AppCheck'] = appCheckToken;
        if (guestToken != null) {
          request.headers['X-Guest-Invitation'] = guestToken;
        }
        final streamed = await client.send(request);

        Uint8List? bytes;
        if (streamed.statusCode == 200) {
          // Proxy path (backward compat): backend returned bytes directly.
          bytes = await streamed.stream.toBytes();
        } else if (streamed.statusCode == 302 || streamed.statusCode == 301) {
          // Redirect path: follow Location header WITHOUT auth headers.
          final location = streamed.headers['location'];
          if (location != null && location.isNotEmpty) {
            final b2Response = await client.get(Uri.parse(location));
            if (b2Response.statusCode == 200) bytes = b2Response.bodyBytes;
          }
        }
        if (bytes != null && bytes.isNotEmpty) {
          _imageCache[url] = bytes;
          return bytes;
        }
      } finally {
        client.close();
      }
    } catch (_) {}
    return null;
  }

  String? _guestStorageUrl(String url) {
    final path = Uri.tryParse(url)?.path;
    if (path == null) return null;
    for (final marker in const [
      '/storage/download/',
      '/storage/presigned-download/',
    ]) {
      final index = path.indexOf(marker);
      if (index >= 0) {
        final key = path.substring(index + marker.length);
        return '$baseUrl/guest-invitations/storage/$key';
      }
    }
    return null;
  }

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
    var trimmed = url.trim();
    // Legacy rows may still point at the old POST presigned-download endpoint;
    // rewrite them to the GET download redirect endpoint.
    trimmed = trimmed.replaceAll(
      '/storage/presigned-download/',
      '/storage/download/',
    );
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    if (trimmed.startsWith('/')) {
      return '${BackendClient.instance.baseUrl}$trimmed';
    }
    return '${BackendClient.instance.baseUrl}/storage/download/$trimmed';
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
    final isProfileRequest = table == 'profiles';

    // Map Flutter table names to backend route paths.
    // The backend exposes fixed routes; there is no generic /data/:table endpoint.
    final routeMap = <String, String>{
      'weddings': '/weddings',
      'guests': '/guests',
      'memories': '/memories',
      'sign_board_wishes': '/sign-board-wishes',
    };

    if (isProfileRequest) {
      // Profiles use a dedicated code path unchanged from before.
      final requestMethod = (method == 'POST' || method == 'PATCH')
          ? 'POST'
          : method;
      final requestBody = requestMethod == 'POST'
          ? {'data': _profileData(body ?? const {})}
          : body;
      final response = await client.request(
        requestMethod,
        '/profiles',
        body: requestBody,
      );
      if (response.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(response));
      }
      final decoded = jsonDecode(response.body);
      final records = decoded is List ? decoded : [decoded];
      final profiles = records
          .whereType<Map<String, dynamic>>()
          .map(
            (p) => {
              ...p,
              'profile_image': p['photo_url'] ?? p['profile_image'],
            },
          )
          .toList();
      if (single) {
        if (profiles.isEmpty && required) {
          throw const BackendAuthException('Profile not found');
        }
        return profiles.isEmpty ? null : profiles.first;
      }
      return profiles;
    }

    final basePath = routeMap[table] ?? '/$table';

    // For DELETE and PATCH with an id filter, embed the id in the path.
    final idFilter = filters['id'];

    if (method == 'DELETE') {
      if (idFilter == null) {
        throw BackendAuthException(
          'DELETE requires an id filter on table $table',
        );
      }
      final response = await client.request('DELETE', '$basePath/$idFilter');
      if (response.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(response));
      }
      return jsonDecode(response.body);
    }

    if (method == 'PATCH') {
      if (idFilter == null) {
        throw BackendAuthException(
          'PATCH requires an id filter on table $table',
        );
      }
      final response = await client.request(
        'PATCH',
        '$basePath/$idFilter',
        body: {'data': body ?? const {}},
      );
      if (response.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(response));
      }
      return jsonDecode(response.body);
    }

    if (method == 'POST') {
      // For memories and sign-board wishes, guestId comes from the body.
      final response = await client.request(
        'POST',
        basePath,
        body: {'data': body ?? const {}, ...?_guestIdParam()},
      );
      if (response.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(response));
      }
      return jsonDecode(response.body);
    }

    // GET — build query params the backend actually accepts.
    final query = <String, String>{};
    // memories and sign-board-wishes accept ?guestId=
    final guestIdFilter = filters['guest_id'] ?? filters['guestId'];

    // Host view: no guestId filter means "all memories/wishes for my guests"
    // — the backend provides dedicated /host endpoints for that.
    final isHostScopedFetch =
        (table == 'memories' || table == 'sign_board_wishes') &&
        guestIdFilter == null;
    final getPath = isHostScopedFetch ? '$basePath/host' : basePath;

    if (guestIdFilter != null) query['guestId'] = guestIdFilter;

    final response = await client.request(
      'GET',
      getPath,
      query: query.isEmpty ? null : query,
    );
    if (response.statusCode >= 300) {
      throw BackendAuthException(BackendClient.errorMessage(response));
    }
    final decoded = jsonDecode(response.body);
    // The backend returns a plain list; normalise to list.
    final list = decoded is List
        ? decoded
        : (decoded is Map && decoded.containsKey('data')
              ? decoded['data']
              : [decoded]);
    if (single) {
      if ((list as List).isEmpty && required) {
        throw BackendAuthException('$table record not found');
      }
      // Apply client-side id filter for single-record lookups the backend scopes by user.
      if (idFilter != null) {
        final match = list.firstWhere(
          (r) => r is Map && (r['id'] == idFilter),
          orElse: () => null,
        );
        if (match == null && required)
          throw BackendAuthException('$table record not found');
        return match;
      }
      return list.isEmpty ? null : list.first;
    }
    // Apply client-side filters for fields the backend does not accept as query params.
    var result = list.cast<dynamic>();
    for (final entry in filters.entries) {
      if (entry.key == 'guest_id' || entry.key == 'guestId')
        continue; // already sent as query
      result = result
          .where((r) => r is Map && r[entry.key]?.toString() == entry.value)
          .toList();
    }
    return result;
  }

  Map<String, dynamic>? _guestIdParam() {
    final guestId = filters['guest_id'] ?? body?['guest_id'];
    if (guestId == null) return null;
    return {'guestId': guestId};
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
    String? guestToken,
  }) async {
    final data = bytes is Uint8List
        ? bytes
        : throw ArgumentError('File bytes are required');
    final response = await client.request(
      'POST',
      guestToken == null
          ? '/storage/presigned-upload'
          : '/guest-invitations/storage-upload',
      body: {
        'key': '$bucket/$path',
        'contentType': fileOptions?.contentType ?? 'application/octet-stream',
      },
      authenticated: guestToken == null,
      headers: guestToken == null ? null : {'X-Guest-Invitation': guestToken},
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
    String? guestToken,
  }) => upload(path, bytes, fileOptions: fileOptions, guestToken: guestToken);

  String getPublicUrl(String path) =>
      '${client.baseUrl}/storage/download/$bucket/$path';

  Future<void> remove(List<String> paths, {String? guestToken}) async {
    for (final path in paths) {
      await client.request(
        'DELETE',
        guestToken == null
            ? '/storage/$bucket/$path'
            : '/guest-invitations/storage/$bucket/$path',
        authenticated: guestToken == null,
        headers: guestToken == null ? null : {'X-Guest-Invitation': guestToken},
      );
    }
  }
}

/// Displays a backend storage image that requires a Firebase Bearer token.
///
/// Use in place of [Image.network] for any URL returned by [BackendStorage.getPublicUrl]
/// or [BackendClient.resolveImageUrl]. Falls back to [errorWidget] on failure.
class AuthImage extends StatefulWidget {
  final String? url;
  final String? guestToken;
  final BoxFit fit;
  final double? width;
  final double? height;
  final Widget? loadingWidget;
  final Widget? errorWidget;

  const AuthImage({
    super.key,
    required this.url,
    this.guestToken,
    this.fit = BoxFit.cover,
    this.width,
    this.height,
    this.loadingWidget,
    this.errorWidget,
  });

  @override
  State<AuthImage> createState() => _AuthImageState();
}

class _AuthImageState extends State<AuthImage> {
  late Future<Uint8List?> _future;

  @override
  void initState() {
    super.initState();
    _future = _fetch();
  }

  Future<Uint8List?> _fetch() {
    final url = widget.url;
    if (url == null || url.isEmpty) return Future.value(null);
    // Always resolve through resolveImageUrl so bare keys, relative /storage/...
    // paths, and legacy presigned-download paths all become full absolute URLs.
    final resolved = BackendClient.resolveImageUrl(url);
    if (resolved.isEmpty) return Future.value(null);
    return BackendClient.instance.fetchImageBytes(
      resolved,
      guestToken: widget.guestToken,
    );
  }

  @override
  void didUpdateWidget(AuthImage old) {
    super.didUpdateWidget(old);
    if (old.url != widget.url || old.guestToken != widget.guestToken) {
      setState(() => _future = _fetch());
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Uint8List?>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return SizedBox(
            width: widget.width,
            height: widget.height,
            child:
                widget.loadingWidget ??
                const Center(child: CircularProgressIndicator(strokeWidth: 2)),
          );
        }
        final bytes = snap.data;
        if (bytes == null || bytes.isEmpty) {
          return SizedBox(
            width: widget.width,
            height: widget.height,
            child:
                widget.errorWidget ??
                Container(
                  color: Colors.grey[200],
                  child: const Icon(Icons.broken_image, color: Colors.grey),
                ),
          );
        }
        return Image.memory(
          bytes,
          fit: widget.fit,
          width: widget.width,
          height: widget.height,
          errorBuilder: (_, __, ___) =>
              widget.errorWidget ??
              Container(
                color: Colors.grey[200],
                child: const Icon(Icons.broken_image, color: Colors.grey),
              ),
        );
      },
    );
  }
}

/// Displays a [CircleAvatar] whose background image is fetched with a Firebase Bearer token.
///
/// Use in place of [CircleAvatar(backgroundImage: NetworkImage(url))] for B2 storage URLs.
class AuthCircleAvatar extends StatefulWidget {
  final String? url;
  final String? guestToken;
  final double radius;
  final Widget? fallbackChild;

  const AuthCircleAvatar({
    super.key,
    required this.url,
    this.guestToken,
    this.radius = 24,
    this.fallbackChild,
  });

  @override
  State<AuthCircleAvatar> createState() => _AuthCircleAvatarState();
}

class _AuthCircleAvatarState extends State<AuthCircleAvatar> {
  late Future<Uint8List?> _future;

  @override
  void initState() {
    super.initState();
    _future = _fetch();
  }

  @override
  void didUpdateWidget(AuthCircleAvatar old) {
    super.didUpdateWidget(old);
    if (old.url != widget.url || old.guestToken != widget.guestToken) {
      setState(() => _future = _fetch());
    }
  }

  Future<Uint8List?> _fetch() {
    final url = widget.url;
    if (url == null || url.isEmpty) return Future.value(null);
    final resolved = BackendClient.resolveImageUrl(url);
    if (resolved.isEmpty) return Future.value(null);
    return BackendClient.instance.fetchImageBytes(
      resolved,
      guestToken: widget.guestToken,
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Uint8List?>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return CircleAvatar(
            radius: widget.radius,
            backgroundColor: Colors.grey[200],
            child: const CircularProgressIndicator(strokeWidth: 2),
          );
        }
        final bytes = snap.data;
        return CircleAvatar(
          radius: widget.radius,
          backgroundImage: bytes != null && bytes.isNotEmpty
              ? MemoryImage(bytes)
              : null,
          child: bytes == null || bytes.isEmpty
              ? (widget.fallbackChild ?? const Icon(Icons.person))
              : null,
        );
      },
    );
  }
}

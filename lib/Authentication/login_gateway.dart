import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:wedconnect/services/backend_client.dart';

class LoginGatewayException implements Exception {
  final String code;
  final int? retryAfterSeconds;
  final int? httpStatus;

  const LoginGatewayException(
    this.code, {
    this.retryAfterSeconds,
    this.httpStatus,
  });
}

Future<String> signInThroughLockoutGateway({
  required String email,
  required String password,
}) async {
  late final http.Response response;
  try {
    response = await BackendClient.instance
        .request(
          'POST',
          '/auth/login',
          authenticated: false,
          body: {'email': email.trim(), 'password': password},
        )
        .timeout(const Duration(seconds: 20));
  } on SocketException {
    throw const LoginGatewayException('api-unreachable');
  } on TimeoutException {
    throw const LoginGatewayException('api-timeout');
  } on BackendAuthException {
    throw const LoginGatewayException('app-check-unavailable');
  } on http.ClientException {
    throw const LoginGatewayException('api-unreachable');
  }

  Map<String, dynamic> body = const {};
  if (response.body.isNotEmpty) {
    final contentType = response.headers['content-type']?.toLowerCase() ?? '';
    if (!contentType.contains('application/json')) {
      throw LoginGatewayException(
        'authentication-unavailable',
        httpStatus: response.statusCode,
      );
    }
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map<String, dynamic>) {
        body = decoded;
      }
    } on FormatException {
      throw LoginGatewayException(
        'authentication-unavailable',
        httpStatus: response.statusCode,
      );
    }
  }

  if (response.statusCode == 423) {
    throw LoginGatewayException(
      'account-locked',
      retryAfterSeconds: body['retryAfterSeconds'] as int?,
    );
  }
  if (response.statusCode == 401) {
    throw const LoginGatewayException('invalid-credentials');
  }
  if (response.statusCode != 200 || body['customToken'] is! String) {
    throw LoginGatewayException(
      'authentication-unavailable',
      httpStatus: response.statusCode,
    );
  }

  return body['customToken'] as String;
}

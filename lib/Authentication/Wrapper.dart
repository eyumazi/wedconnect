import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';
import 'package:get/get.dart';
import 'package:wedconnect/Authentication/EmailVerification.dart';
import 'package:wedconnect/Authentication/biometric_session_gate.dart';
import 'package:wedconnect/Authentication/mfa_screens.dart';
import 'package:wedconnect/screens/Form%20Screens/ProfileSetup.dart';
import 'package:wedconnect/screens/main%20screens/HomeScreen.dart';
import 'package:wedconnect/screens/splashscreen.dart';
import 'package:wedconnect/services/backend_client.dart';

class Wrapper extends StatelessWidget {
  const Wrapper({super.key, this.authenticatorJustVerified = false});

  final bool authenticatorJustVerified;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: StreamBuilder<User?>(
        stream: FirebaseAuth.instance.authStateChanges(),
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snapshot.hasError) {
            return _AuthError(message: snapshot.error.toString());
          }
          final user = snapshot.data;
          if (user == null) return Splashscreen();
          if (!user.emailVerified) return const EmailVerification();

          return FutureBuilder<BackendAuthStatus>(
            future: BackendAuth.instance.restoreSession(),
            builder: (context, authSnapshot) {
              if (authSnapshot.connectionState == ConnectionState.waiting) {
                return const Center(child: CircularProgressIndicator());
              }
              if (authSnapshot.hasError) {
                return _AuthError(message: authSnapshot.error.toString());
              }
              switch (authSnapshot.data) {
                case BackendAuthStatus.emailVerificationRequired:
                  return const EmailVerification();
                case BackendAuthStatus.mfaEnrollmentRequired:
                  return MfaEnrollmentScreen(
                    onComplete: () => Get.offAll(
                      () => const Wrapper(authenticatorJustVerified: true),
                    ),
                  );
                case BackendAuthStatus.mfaVerificationRequired:
                  return MfaVerificationScreen(
                    onComplete: () => Get.offAll(
                      () => const Wrapper(authenticatorJustVerified: true),
                    ),
                  );
                case BackendAuthStatus.authenticated:
                  return FutureBuilder<dynamic>(
                    future: _profileDestination(),
                    builder: (context, profileSnapshot) {
                      if (profileSnapshot.connectionState ==
                          ConnectionState.waiting) {
                        return const Center(child: CircularProgressIndicator());
                      }
                      if (profileSnapshot.hasError) {
                        return _AuthError(
                          message: profileSnapshot.error.toString(),
                        );
                      }
                      return BiometricSessionGate(
                        key: ValueKey(user.uid),
                        authenticatorJustVerified: authenticatorJustVerified,
                        child: profileSnapshot.data as Widget,
                      );
                    },
                  );
                case BackendAuthStatus.unauthenticated:
                case null:
                  return Splashscreen();
              }
            },
          );
        },
      ),
    );
  }

  Future<Widget> _profileDestination() async {
    final profile = await BackendClient.instance
        .from('profiles')
        .select('id, role')
        .maybeSingle();
    final role = profile?['role'];
    if (role == 'groom' || role == 'bride') return const HomeScreen();
    return const ProfileSetupScreen();
  }
}

class _AuthError extends StatelessWidget {
  const _AuthError({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.error_outline, size: 48, color: Colors.red),
            const SizedBox(height: 12),
            const Text(
              'Could not verify your account security',
              textAlign: TextAlign.center,
              style: TextStyle(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: () => Get.offAll(() => const Wrapper()),
              child: const Text('Retry'),
            ),
            TextButton(
              onPressed: () async {
                try {
                  await BackendAuth.instance.signOut();
                } catch (error) {
                  Get.snackbar('Sign-out warning', error.toString());
                }
              },
              child: const Text('Sign out'),
            ),
          ],
        ),
      ),
    );
  }
}

class IdleSessionTimeout extends StatefulWidget {
  const IdleSessionTimeout({super.key, required this.child});

  final Widget child;

  @override
  State<IdleSessionTimeout> createState() => _IdleSessionTimeoutState();
}

class _IdleSessionTimeoutState extends State<IdleSessionTimeout> {
  static const _timeout = Duration(minutes: 30);
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _resetTimer();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _resetTimer([PointerEvent? _]) {
    _timer?.cancel();
    _timer = Timer(_timeout, _expireSession);
  }

  Future<void> _expireSession() async {
    if (BackendAuth.instance.status != BackendAuthStatus.authenticated) {
      _resetTimer();
      return;
    }
    try {
      await BackendAuth.instance.signOut();
    } catch (error) {
      Get.snackbar(
        'Session expired',
        'You were signed out locally. Server logout failed: $error',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Focus(
      onKeyEvent: (node, event) {
        _resetTimer();
        return KeyEventResult.ignored;
      },
      child: Listener(
        behavior: HitTestBehavior.translucent,
        onPointerDown: _resetTimer,
        onPointerMove: _resetTimer,
        child: widget.child,
      ),
    );
  }
}

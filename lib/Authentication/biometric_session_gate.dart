import 'dart:async';

import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:material_ui/material_ui.dart';
import 'package:get/get.dart';
import 'package:local_auth/local_auth.dart';
import 'package:wedconnect/Authentication/mfa_screens.dart';
import 'package:wedconnect/services/backend_client.dart';

class BiometricSessionGate extends StatefulWidget {
  static int _trustedExternalActivityDepth = 0;

  /// Runs a system picker without treating its temporary foreground handoff as
  /// the user leaving WedConnect. Android may pause the activity while the
  /// picker is open; a real background after the picker still locks normally.
  static Future<T> runWithTrustedExternalActivity<T>(
    Future<T> Function() action,
  ) async {
    _trustedExternalActivityDepth++;
    try {
      return await action();
    } finally {
      _trustedExternalActivityDepth--;
    }
  }

  const BiometricSessionGate({
    super.key,
    required this.child,
    this.authenticatorJustVerified = false,
  });

  final Widget child;
  final bool authenticatorJustVerified;

  @override
  State<BiometricSessionGate> createState() => _BiometricSessionGateState();
}

class _BiometricSessionGateState extends State<BiometricSessionGate>
    with WidgetsBindingObserver {
  final LocalAuthentication _localAuth = LocalAuthentication();
  bool _checking = true;
  bool _unlocked = false;
  bool _authenticatorRequired = false;
  bool _authenticating = false;
  bool _lockedUntilResume = false;
  String? _error;

  bool get _isMobile =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_checkAndUnlock(isInitialCheck: true));
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!_isMobile) return;
    if (BiometricSessionGate._trustedExternalActivityDepth > 0) return;

    if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      if (_unlocked && !_authenticating) {
        setState(() {
          _unlocked = false;
          _authenticatorRequired = false;
          _error = null;
        });
        _lockedUntilResume = true;
      }
      return;
    }

    if (state == AppLifecycleState.resumed && _lockedUntilResume) {
      _lockedUntilResume = false;
      unawaited(_checkAndUnlock());
    }
  }

  Future<void> _checkAndUnlock({bool isInitialCheck = false}) async {
    if (!mounted || _authenticating) return;
    setState(() {
      _checking = true;
      _authenticatorRequired = false;
      _error = null;
    });

    if (!_isMobile) {
      setState(() {
        _checking = false;
        _unlocked = true;
      });
      return;
    }

    try {
      final available = await _localAuth.getAvailableBiometrics();
      if (!mounted) return;
      if (available.isEmpty) {
        _showAuthenticatorFallback(
          allowRecentVerification:
              isInitialCheck && widget.authenticatorJustVerified,
        );
        return;
      }
      setState(() => _checking = false);
      await _authenticateBiometric();
    } on LocalAuthException catch (error) {
      if (!mounted) return;
      if (error.code == LocalAuthExceptionCode.noBiometricHardware ||
          error.code == LocalAuthExceptionCode.noBiometricsEnrolled) {
        _showAuthenticatorFallback(
          allowRecentVerification:
              isInitialCheck && widget.authenticatorJustVerified,
        );
      } else {
        setState(() {
          _checking = false;
          _unlocked = false;
          _error =
              'Biometric authentication is unavailable. Try again or sign out.';
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _checking = false;
        _unlocked = false;
        _error =
            "Could not check this device's biometric settings. Try again or sign out.";
      });
    }
  }

  void _showAuthenticatorFallback({required bool allowRecentVerification}) {
    setState(() {
      _checking = false;
      _unlocked = allowRecentVerification;
      _authenticatorRequired = !allowRecentVerification;
      _error = null;
    });
  }

  Future<void> _authenticateBiometric() async {
    if (_authenticating || !mounted) return;
    setState(() {
      _authenticating = true;
      _checking = false;
      _error = null;
    });

    try {
      final authenticated = await _localAuth.authenticate(
        localizedReason: 'Unlock WedConnect after authenticator verification.',
        biometricOnly: true,
        persistAcrossBackgrounding: true,
      );
      if (!mounted) return;
      setState(() {
        _unlocked = authenticated;
        _error = authenticated
            ? null
            : 'Biometric verification was not completed. Try again to unlock.';
      });
    } on LocalAuthException catch (error) {
      if (!mounted) return;
      if (error.code == LocalAuthExceptionCode.noBiometricHardware ||
          error.code == LocalAuthExceptionCode.noBiometricsEnrolled) {
        _showAuthenticatorFallback(allowRecentVerification: false);
      } else {
        setState(() {
          _unlocked = false;
          _error = 'Biometric verification failed. Try again or sign out.';
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _unlocked = false;
        _error = 'Biometric verification failed. Try again or sign out.';
      });
    } finally {
      if (mounted) {
        setState(() => _authenticating = false);
      } else {
        _authenticating = false;
      }
    }
  }

  void _authenticatorVerified() {
    if (!mounted) return;
    setState(() {
      _authenticatorRequired = false;
      _unlocked = true;
      _error = null;
    });
  }

  Future<void> _signOut() async {
    try {
      await BackendAuth.instance.signOut();
    } catch (error) {
      Get.snackbar('Sign-out warning', error.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_unlocked) return widget.child;
    if (_authenticatorRequired) {
      return MfaVerificationScreen(onComplete: _authenticatorVerified);
    }

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: _checking || _authenticating
                ? const CircularProgressIndicator()
                : ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 420),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.fingerprint, size: 56),
                        const SizedBox(height: 16),
                        const Text(
                          'Unlock WedConnect',
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.bold,
                          ),
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Verify with your device biometrics to continue.',
                          textAlign: TextAlign.center,
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 12),
                          Text(
                            _error!,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: Theme.of(context).colorScheme.error,
                            ),
                          ),
                        ],
                        const SizedBox(height: 20),
                        FilledButton.icon(
                          onPressed: _authenticateBiometric,
                          icon: const Icon(Icons.fingerprint),
                          label: const Text('Unlock with biometrics'),
                        ),
                        TextButton(
                          onPressed: _signOut,
                          child: const Text('Sign out'),
                        ),
                      ],
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}

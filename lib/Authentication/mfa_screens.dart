import 'package:material_ui/material_ui.dart';
import 'package:get/get.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:wedconnect/services/backend_client.dart';

Future<void> _signOut() async {
  try {
    await BackendAuth.instance.signOut();
  } catch (error) {
    debugPrint(error.toString());
  }
}


class MfaEnrollmentScreen extends StatefulWidget {
  const MfaEnrollmentScreen({super.key, required this.onComplete});

  final VoidCallback onComplete;

  @override
  State<MfaEnrollmentScreen> createState() => _MfaEnrollmentScreenState();
}

class _MfaEnrollmentScreenState extends State<MfaEnrollmentScreen> {
  final _tokenController = TextEditingController();
  String? _secret;
  String? _uri;
  String? _loadError;
  List<String>? _recoveryCodes;
  bool _isLoading = true;

  @override
  void initState() {
    super.initState();
    _loadEnrollment();
  }

  @override
  void dispose() {
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _loadEnrollment() async {
    setState(() {
      _isLoading = true;
      _loadError = null;
    });
    try {
      final response = await BackendClient.instance.request(
        'POST',
        '/auth/mfa/enroll',
      );
      if (response.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(response));
      }
      final data = BackendClient.decode(response);
      if (!mounted) return;
      setState(() {
        _secret = data['secret'] as String?;
        _uri = data['uri'] as String?;
        _isLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _loadError = error.toString();
      });
      Get.snackbar('MFA setup failed', error.toString());
    }
  }

  Future<void> _confirm() async {
    if (_recoveryCodes != null) {
      widget.onComplete();
      return;
    }
    final token = _tokenController.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(token)) {
      Get.snackbar('Invalid code', 'Enter the six-digit code from your app.');
      return;
    }

    setState(() => _isLoading = true);
    try {
      final response = await BackendClient.instance.request(
        'POST',
        '/auth/mfa/confirm',
        body: {'token': token},
      );
      if (response.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(response));
      }
      final codes = (BackendClient.decode(response)['recoveryCodes'] as List)
          .cast<String>();
      if (!mounted) return;
      setState(() {
        _recoveryCodes = codes;
        _isLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() => _isLoading = false);
      Get.snackbar('MFA setup failed', error.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final recoveryCodes = _recoveryCodes;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Set up two-factor authentication'),
        actions: [
          IconButton(
            onPressed: _signOut,
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (recoveryCodes != null) ...[
                    const Icon(Icons.verified_user, size: 56),
                    const SizedBox(height: 16),
                    const Text(
                      'Save these recovery codes',
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.bold,
                      ),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Each code works once. Store them somewhere private; '
                      'they will not be shown again.',
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 16),
                    SelectableText(
                      recoveryCodes.join('\n'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 18,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                    const SizedBox(height: 24),
                    FilledButton(
                      onPressed: widget.onComplete,
                      child: const Text('I saved the codes'),
                    ),
                  ] else ...[
                    const Text(
                      'Scan the QR code with an authenticator app, then enter '
                      'the six-digit code to enable MFA.',
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 20),
                    if (_isLoading)
                      const CircularProgressIndicator()
                    else if (_uri != null && _secret != null) ...[
                      QrImageView(data: _uri!, size: 220),
                      const SizedBox(height: 12),
                      const Text('Or enter this setup key manually:'),
                      SelectableText(_secret!),
                      const SizedBox(height: 24),
                      TextField(
                        controller: _tokenController,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: const InputDecoration(
                          labelText: 'Authenticator code',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: _isLoading ? null : _confirm,
                        child: const Text('Verify and enable MFA'),
                      ),
                    ] else ...[
                      const Text(
                        'Could not load the MFA setup details.',
                        textAlign: TextAlign.center,
                      ),
                      if (_loadError != null) ...[
                        const SizedBox(height: 8),
                        SelectableText(
                          _loadError!,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ],
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: _loadEnrollment,
                        child: const Text('Try again'),
                      ),
                    ],
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class MfaVerificationScreen extends StatefulWidget {
  const MfaVerificationScreen({super.key, required this.onComplete});

  final VoidCallback onComplete;

  @override
  State<MfaVerificationScreen> createState() => _MfaVerificationScreenState();
}

class _MfaVerificationScreenState extends State<MfaVerificationScreen> {
  final _tokenController = TextEditingController();
  bool _isLoading = false;

  @override
  void dispose() {
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _verify() async {
    final token = _tokenController.text.trim();
    if (!RegExp(r'^(?:\d{6}|\d{8})$').hasMatch(token)) {
      Get.snackbar(
        'Invalid code',
        'Enter a six-digit authenticator code or an eight-digit recovery code.',
      );
      return;
    }

    setState(() => _isLoading = true);
    try {
      final response = await BackendClient.instance.request(
        'POST',
        '/auth/mfa/verify',
        body: {'token': token},
      );
      if (response.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(response));
      }
      if (!mounted) return;
      widget.onComplete();
    } catch (error) {
      if (!mounted) return;
      setState(() => _isLoading = false);
      Get.snackbar('MFA verification failed', error.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Two-factor authentication'),
        actions: [
          IconButton(
            onPressed: _signOut,
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.security, size: 56),
                  const SizedBox(height: 16),
                  const Text(
                    'Verify it’s you',
                    style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Enter your authenticator code or a recovery code.',
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 24),
                  TextField(
                    controller: _tokenController,
                    keyboardType: TextInputType.number,
                    maxLength: 8,
                    decoration: const InputDecoration(
                      labelText: 'Code',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _isLoading ? null : _verify,
                    child: _isLoading
                        ? const CircularProgressIndicator()
                        : const Text('Verify'),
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

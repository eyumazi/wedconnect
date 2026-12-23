import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';
import 'package:material_ui/material_ui.dart';
import 'package:wedconnect/Authentication/Wrapper.dart';
import 'package:wedconnect/services/backend_client.dart';

class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key});

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _currentPassword = TextEditingController();
  final _newPassword = TextEditingController();
  final _confirmPassword = TextEditingController();
  bool _isLoading = false;

  @override
  void dispose() {
    _currentPassword.dispose();
    _newPassword.dispose();
    _confirmPassword.dispose();
    super.dispose();
  }

  Future<void> _changePassword() async {
    if (!_formKey.currentState!.validate()) return;
    final user = FirebaseAuth.instance.currentUser;
    if (user == null || user.email == null) {
      Get.snackbar(
        'Password update failed',
        'Sign in again and try once more.',
      );
      return;
    }

    setState(() => _isLoading = true);
    try {
      final policyResponse = await BackendClient.instance.request(
        'POST',
        '/auth/password-policy/check',
        body: {'password': _newPassword.text},
        authenticated: false,
      );
      if (policyResponse.statusCode >= 300) {
        throw BackendAuthException(BackendClient.errorMessage(policyResponse));
      }

      final credential = EmailAuthProvider.credential(
        email: user.email!,
        password: _currentPassword.text,
      );
      await user.reauthenticateWithCredential(credential);
      await user.updatePassword(_newPassword.text);

      String? logoutError;
      try {
        await BackendAuth.instance.signOutEverywhere();
      } catch (error) {
        logoutError = error.toString();
      }

      if (!mounted) return;
      Get.offAll(() => const Wrapper());
      Get.snackbar(
        logoutError == null
            ? 'Password updated'
            : 'Password updated; logout warning',
        logoutError == null
            ? 'Sign in with your new password.'
            : 'Your password changed, but other sessions may remain active: $logoutError',
      );
    } on FirebaseAuthException catch (error) {
      if (!mounted) return;
      Get.snackbar('Password update failed', error.message ?? error.code);
    } catch (error) {
      if (!mounted) return;
      Get.snackbar('Password update failed', error.toString());
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  String? _validateNewPassword(String? value) {
    if (value == null || value.length < 12) {
      return 'Use at least 12 characters';
    }
    if (value.length > 128) {
      return 'Use no more than 128 characters';
    }
    if (!RegExp(
      r'^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).+$',
    ).hasMatch(value)) {
      return 'Use uppercase, lowercase, a number, and a symbol';
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Change password')),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Confirm your current password before choosing a new one. '
                      'Other active sessions will be revoked after the change.',
                    ),
                    const SizedBox(height: 20),
                    TextFormField(
                      controller: _currentPassword,
                      obscureText: true,
                      autofillHints: const [AutofillHints.password],
                      decoration: const InputDecoration(
                        labelText: 'Current password',
                        border: OutlineInputBorder(),
                      ),
                      validator: (value) => value == null || value.isEmpty
                          ? 'Enter your current password'
                          : null,
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _newPassword,
                      obscureText: true,
                      autofillHints: const [AutofillHints.newPassword],
                      decoration: const InputDecoration(
                        labelText: 'New password',
                        border: OutlineInputBorder(),
                      ),
                      validator: _validateNewPassword,
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _confirmPassword,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Confirm new password',
                        border: OutlineInputBorder(),
                      ),
                      validator: (value) => value != _newPassword.text
                          ? 'Passwords do not match'
                          : null,
                    ),
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _isLoading ? null : _changePassword,
                      child: _isLoading
                          ? const CircularProgressIndicator()
                          : const Text('Update password'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

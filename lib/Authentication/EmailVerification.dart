import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';
import 'package:get/get.dart';
import 'package:wedconnect/services/backend_client.dart';

import 'Wrapper.dart';

class EmailVerification extends StatefulWidget {
  const EmailVerification({super.key});

  @override
  State<EmailVerification> createState() => _EmailVerificationState();
}

class _EmailVerificationState extends State<EmailVerification> {
  User? user;
  bool isLoading = false;
  bool isResending = false;

  @override
  void initState() {
    super.initState();
    user = FirebaseAuth.instance.currentUser;
  }

  Future<void> onVerifiedClicked() async {
    setState(() => isLoading = true);
    try {
      await user?.reload();
      user = FirebaseAuth.instance.currentUser;
      if (user == null || !user!.emailVerified) {
        Get.snackbar(
          'Email not verified',
          'Please verify your email before continuing.',
          snackPosition: SnackPosition.BOTTOM,
          backgroundColor: Colors.orange.withValues(alpha: 0.8),
          colorText: Colors.white,
        );
        return;
      }

      await user!.getIdToken(true);
      await BackendAuth.instance.restoreSession();
      if (mounted) Get.offAll(() => const Wrapper());
    } catch (error) {
      Get.snackbar(
        'Verification check failed',
        error.toString(),
        snackPosition: SnackPosition.BOTTOM,
        backgroundColor: Colors.orange.withValues(alpha: 0.8),
        colorText: Colors.white,
      );
    } finally {
      if (mounted) setState(() => isLoading = false);
    }
  }

  Future<void> resendVerification() async {
    setState(() => isResending = true);
    try {
      await FirebaseAuth.instance.currentUser?.sendEmailVerification();
      Get.snackbar('Email sent', 'Check your inbox for the verification link.');
    } catch (error) {
      Get.snackbar('Could not send email', error.toString());
    } finally {
      if (mounted) setState(() => isResending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Scaffold(
        appBar: AppBar(
          title: const Text("Email Verification"),
          centerTitle: true,
        ),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.email_outlined, size: 80),
              const SizedBox(height: 20),

              const Text(
                "Verify your email",
                style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 10),

              const Text(
                "Check your inbox and click the verification link.",
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 30),

              isLoading
                  ? const CircularProgressIndicator()
                  : ElevatedButton(
                      onPressed: onVerifiedClicked,
                      child: const Text("I've verified my email"),
                    ),
              const SizedBox(height: 12),
              TextButton(
                onPressed: isResending ? null : resendVerification,
                child: Text(
                  isResending ? 'Sending…' : 'Resend verification email',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

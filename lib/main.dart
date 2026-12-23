import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:get/get.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:wedconnect/Authentication/Wrapper.dart';
import 'package:wedconnect/services/backend_client.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  Object? startupError;
  try {
    await dotenv.load(fileName: 'assets/app.env');
    await Firebase.initializeApp(
      options: const FirebaseOptions(
        apiKey: 'AIzaSyCo3QE6RoUHwFW9hNVQ8jW5ktx95WD3Tbo',
        appId: '1:69195515876:android:38ccf0c38f069d171329f1',
        messagingSenderId: '69195515876',
        projectId: 'wedconnect-auth',
        authDomain: 'wedconnect-auth.firebaseapp.com',
        storageBucket: 'wedconnect-auth.firebasestorage.app',
      ),
    );

    if (!kIsWeb &&
        !kDebugMode &&
        defaultTargetPlatform == TargetPlatform.windows) {
      throw UnsupportedError(
        'Firebase App Check has no supported release provider for Windows.',
      );
    }

    const recaptchaSiteKey = String.fromEnvironment('RECAPTCHA_V3_SITE_KEY');
    final configuredRecaptchaSiteKey = recaptchaSiteKey.isNotEmpty
        ? recaptchaSiteKey
        : dotenv.env['RECAPTCHA_V3_SITE_KEY']?.trim() ?? '';
    if (kIsWeb && !kDebugMode && configuredRecaptchaSiteKey.isEmpty) {
      throw StateError(
        'RECAPTCHA_V3_SITE_KEY is required for Firebase App Check on Web.',
      );
    }
    const androidDebugToken = String.fromEnvironment(
      'ANDROID_APP_CHECK_DEBUG_TOKEN',
    );
    const androidRecaptchaSiteKeyOverride = String.fromEnvironment(
      'ANDROID_RECAPTCHA_ENTERPRISE_SITE_KEY',
    );
    final configuredAndroidRecaptchaSiteKey =
        androidRecaptchaSiteKeyOverride.isNotEmpty
        ? androidRecaptchaSiteKeyOverride.trim()
        : dotenv.env['ANDROID_RECAPTCHA_ENTERPRISE_SITE_KEY']?.trim() ?? '';
    if (!kDebugMode &&
        !kIsWeb &&
        defaultTargetPlatform == TargetPlatform.android &&
        configuredAndroidRecaptchaSiteKey.isEmpty) {
      throw StateError(
        'ANDROID_RECAPTCHA_ENTERPRISE_SITE_KEY is required for Android '
        'release builds using Firebase App Check.',
      );
    }
    await FirebaseAppCheck.instance.activate(
      providerAndroid: kDebugMode && configuredAndroidRecaptchaSiteKey.isEmpty
          ? androidDebugToken.isEmpty
                ? const AndroidDebugProvider()
                : AndroidDebugProvider(debugToken: androidDebugToken)
          : AndroidReCaptchaProvider(configuredAndroidRecaptchaSiteKey),
      providerApple: kDebugMode
          ? const AppleDebugProvider()
          : const AppleAppAttestProvider(),
      providerWeb: kDebugMode
          ? WebDebugProvider()
          : ReCaptchaV3Provider(configuredRecaptchaSiteKey),
      providerWindows: const WindowsDebugProvider(),
    );

    const apiUrlOverride = String.fromEnvironment('API_BASE_URL');
    final configuredApiUrl = apiUrlOverride.trim().isNotEmpty
        ? apiUrlOverride.trim()
        : dotenv.env['API_BASE_URL'];
    final apiUrl = configuredApiUrl?.trim().isNotEmpty == true
        ? configuredApiUrl!.trim()
        : kIsWeb
        ? 'http://localhost:3000/api'
        : 'http://10.0.2.2:3000/api';
    BackendClient.instance.configure(apiUrl);
  } on Object catch (error, stackTrace) {
    startupError = error;
    debugPrint('Application startup failed: $error');
    debugPrintStack(stackTrace: stackTrace);
  }

  runApp(MyApp(startupError: startupError));
}

class MyApp extends StatelessWidget {
  final Object? startupError;

  const MyApp({super.key, this.startupError});

  @override
  Widget build(BuildContext context) {
    return GetMaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'WedConnect',
      theme: ThemeData(
        primarySwatch: Colors.blue,
        fontFamily: GoogleFonts.inter().fontFamily,

        textTheme: TextTheme(
          displayLarge: GoogleFonts.inspiration(
            fontSize: 72,
            fontWeight: FontWeight.w700,
          ),
          displayMedium: GoogleFonts.inspiration(
            fontSize: 56,
            fontWeight: FontWeight.w700,
          ),
          bodyLarge: GoogleFonts.allura(
            fontSize: 16,
            fontWeight: FontWeight.w700,
          ),
          bodyMedium: GoogleFonts.instrumentSerif(
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
          labelLarge: GoogleFonts.cormorantGaramond(
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ).apply(fontFamily: GoogleFonts.cormorantGaramond().fontFamily),

        snackBarTheme: SnackBarThemeData(
          contentTextStyle: GoogleFonts.cormorantGaramond(
            fontSize: 15,
            fontWeight: FontWeight.w600,
            color: Colors.white,
          ),
        ),
      ),
      builder: (context, child) =>
          IdleSessionTimeout(child: child ?? const SizedBox.shrink()),
      home: startupError == null
          ? const Wrapper()
          : StartupErrorScreen(error: startupError!),
    );
  }
}

class StartupErrorScreen extends StatelessWidget {
  final Object error;

  const StartupErrorScreen({super.key, required this.error});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, size: 56, color: Colors.red),
              const SizedBox(height: 16),
              const Text(
                'WedConnect could not start',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),
              Text(error.toString(), textAlign: TextAlign.center),
            ],
          ),
        ),
      ),
    );
  }
}

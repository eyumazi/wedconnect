import 'dart:typed_data';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';
import 'package:google_fonts/google_fonts.dart' show GoogleFonts;
import 'package:image_picker/image_picker.dart';
import 'package:wedconnect/Authentication/biometric_session_gate.dart';
import 'package:wedconnect/Reusable%20components/Button2.dart';
import 'package:wedconnect/screens/Form%20Screens/weddingInfo.dart';
import 'package:wedconnect/services/backend_client.dart';

class ProfileSetupScreen extends StatefulWidget {
  const ProfileSetupScreen({super.key});

  @override
  State<ProfileSetupScreen> createState() => _ProfileSetupScreenState();
}

class _ProfileSetupScreenState extends State<ProfileSetupScreen> {
  final ImagePicker _imagePicker = ImagePicker();
  Uint8List? _image;
  String _role = 'groom';

  final backend = BackendClient.instance;
  final uid = FirebaseAuth.instance.currentUser!.uid;
  bool _isUploading = false;

  @override
  void initState() {
    super.initState();
    _restoreLostPickerData();
  }

  Future<void> _restoreLostPickerData() async {
    try {
      final response = await _imagePicker.retrieveLostData();
      final files = response.files;
      if (files == null || files.isEmpty) return;
      final bytes = await files.first.readAsBytes();
      if (mounted && bytes.isNotEmpty) setState(() => _image = bytes);
    } catch (_) {
      // The user can still select the photo again if Android has no saved result.
    }
  }

  Future<void> selectImage() async {
    try {
      final file = await BiometricSessionGate.runWithTrustedExternalActivity(
        () => _imagePicker.pickImage(source: ImageSource.gallery),
      );
      if (file == null) return;
      final bytes = await file.readAsBytes();
      if (mounted && bytes.isNotEmpty) setState(() => _image = bytes);
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not select that photo: $error')),
      );
    }
  }

  Future<void> saveProfile() async {
    if (_image == null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text("Select a profile picture")));
      return;
    }

    setState(() => _isUploading = true);

    final path = '$uid/profile.png';

    try {
      await backend.storage
          .from('profile-pictures')
          .uploadBinary(
            path,
            _image!,
            fileOptions: const FileOptions(upsert: true),
          );

      final imageUrl = backend.storage
          .from('profile-pictures')
          .getPublicUrl(path);

      await backend.from('profiles').upsert({
        'id': uid,
        'role': _role,
        'profile_image': imageUrl,
      });

      if (!mounted) return;

      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (_) => const WeddingInfo()),
      );
    } catch (e) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text("Error: $e")));
    } finally {
      if (mounted) {
        setState(() => _isUploading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(
        image: DecorationImage(
          image: AssetImage("assets/Background/Bg1.png"),
          fit: BoxFit.cover,
        ),
      ),
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          title: Text(
            "Setup your profile",
            style: GoogleFonts.cormorantGaramond(
              fontSize: 25,
              fontWeight: FontWeight.bold,
              color: Colors.white,
            ),
          ),
          backgroundColor: Colors.transparent,
          elevation: 0,
          centerTitle: true,
        ),
        body: Stack(
          children: [
            Column(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                GestureDetector(
                  onTap: _isUploading ? null : selectImage,
                  child: CircleAvatar(
                    radius: 75,
                    backgroundImage: _image != null
                        ? MemoryImage(_image!)
                        : null,
                    backgroundColor: Color(0xFFFE96AF),
                    child: _image == null
                        ? const Icon(Icons.add_a_photo_rounded, size: 45)
                        : null,
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Container(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(50),
                    ),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 30),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(
                          alpha: 0.5,
                        ), // Reduced opacity here directly
                        borderRadius: BorderRadius.circular(50),
                      ),
                      child: Column(
                        children: [
                          Text(
                            "Kindly Specify our title",
                            style: GoogleFonts.cormorantGaramond(
                              fontSize: 25,
                              fontWeight: FontWeight.bold,
                              color: Colors.black,
                              fontStyle: FontStyle.italic,
                            ),
                          ),
                          const SizedBox(height: 20),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              SizedBox(
                                width: 170,
                                height: 150,
                                child: Stack(
                                  children: [
                                    Positioned(
                                      bottom: 0,
                                      right: 3,
                                      child: GestureDetector(
                                        onTap: _isUploading
                                            ? null
                                            : () {
                                                setState(() {
                                                  _role = 'groom';
                                                });
                                              },
                                        child: CircleAvatar(
                                          radius: 50,
                                          backgroundColor: _role == 'groom'
                                              ? Color(0xFFFE96AF)
                                              : Colors.grey,
                                          child: Text(
                                            "The Groom",
                                            style: GoogleFonts.allura(
                                              fontSize: 22,
                                              fontWeight: FontWeight.bold,
                                              color: _role == 'groom'
                                                  ? Colors.black
                                                  : Colors.white,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    Positioned(
                                      left: -15,
                                      top: 20,
                                      child: Image.asset(
                                        "assets/images/groom.png",
                                        height: 120,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              SizedBox(
                                //Choice for the bride
                                width: 180,
                                height: 150,
                                child: Stack(
                                  children: [
                                    Positioned(
                                      bottom: 0,
                                      right: 0,
                                      child: GestureDetector(
                                        onTap: _isUploading
                                            ? null
                                            : () {
                                                setState(() {
                                                  _role = 'bride';
                                                });
                                              },
                                        child: CircleAvatar(
                                          radius: 50,
                                          backgroundColor: _role == 'bride'
                                              ? Color(0xFFFE96AF)
                                              : Colors.grey,
                                          child: Text(
                                            "The Bride",
                                            style: GoogleFonts.allura(
                                              fontSize: 22,
                                              fontWeight: FontWeight.bold,
                                              color: _role == 'bride'
                                                  ? Colors.black
                                                  : Colors.white,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    Positioned(
                                      left: -10,
                                      top: 20,
                                      child: Image.asset(
                                        "assets/images/bride.png",
                                        height: 120,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                CustomElevatedButton2(
                  text: "Continue to Wedding Setup",
                  onPressed: _isUploading ? null : saveProfile,
                ),
              ],
            ),
            // Loading overlay
            if (_isUploading)
              Container(
                color: Colors.black.withValues(alpha: 0.5),
                child: Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Container(
                        padding: EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            SizedBox(
                              width: 50,
                              height: 50,
                              child: CircularProgressIndicator(
                                valueColor: AlwaysStoppedAnimation<Color>(
                                  Color(0xFFFE96AF),
                                ),
                                strokeWidth: 4,
                              ),
                            ),
                            SizedBox(height: 16),
                            Text(
                              "Uploading profile...",
                              style: GoogleFonts.cormorantGaramond(
                                fontSize: 18,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

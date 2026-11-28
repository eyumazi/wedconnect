import 'dart:io';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:material_ui/material_ui.dart';
import 'package:get/get.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:wedconnect/screens/main%20screens/HomeScreen.dart';
import 'package:wedconnect/services/backend_client.dart';

class WeddingCoverUpload extends StatefulWidget {
  const WeddingCoverUpload({super.key});

  @override
  State<WeddingCoverUpload> createState() => _WeddingCoverUploadState();
}

class _WeddingCoverUploadState extends State<WeddingCoverUpload> {
  final backend = BackendClient.instance;
  final uid = FirebaseAuth.instance.currentUser!.uid;

  File? coverImage;
  bool uploading = false;

  Future<void> pickCoverImage() async {
    final picker = ImagePicker();
    final picked = await picker.pickImage(
      source: ImageSource.gallery,
      imageQuality: 85,
    );

    if (picked != null) {
      setState(() => coverImage = File(picked.path));
    }
  }

  Future<void> uploadCoverImage() async {
    if (coverImage == null) return;

    setState(() => uploading = true);

    final ext = coverImage!.path.split('.').last;
    final path = '$uid/cover.$ext';

    try {
      // Read file bytes — BackendStorage requires Uint8List, not File.
      final bytes = await coverImage!.readAsBytes();

      await backend.storage
          .from('wedding-covers')
          .uploadBinary(
            path,
            bytes,
            fileOptions: const FileOptions(
              contentType: 'image/jpeg',
              upsert: true,
            ),
          );
      final imageUrl = backend.storage
          .from('wedding-covers')
          .getPublicUrl(path);

      // Fetch the wedding ID for this user so we can PATCH by ID.
      final weddings = await backend
          .from('weddings')
          .select()
          .eq('user_id', uid)
          .order('created_at', ascending: false)
          .limit(1);

      if ((weddings as List).isEmpty) {
        throw Exception('No wedding found — create wedding info first.');
      }
      final weddingId = weddings[0]['id'] as String;

      await backend
          .from('weddings')
          .update({'cover_image_url': imageUrl})
          .eq('id', weddingId);

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text("Cover uploaded successfully")),
        );
      }
      Get.offAll(() => const HomeScreen());
    } catch (e) {
      debugPrint("Upload error: $e");
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text("Failed to upload cover: $e")));
      }
    }

    if (mounted) setState(() => uploading = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF7EB3DB),
      appBar: AppBar(
        title: Text(
          "Theme & cover",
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
          SingleChildScrollView(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.start,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const SizedBox(height: 10),
                  Text(
                    "Upload your favorite cover photo",
                    style: GoogleFonts.cormorantGaramond(
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 8),
                  _hintText(
                    "Your cover photo will be used to construct your wedding wizard",
                  ),
                  const SizedBox(height: 20),

                  /// Preview
                  GestureDetector(
                    onTap: pickCoverImage,
                    child: Container(
                      height: 700,
                      width: double.infinity,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(16),
                        color: Colors.grey[900],
                        image: coverImage != null
                            ? DecorationImage(
                                image: FileImage(coverImage!),
                                fit: BoxFit.cover,
                              )
                            : null,
                      ),
                      child: coverImage == null
                          ? const Center(
                              child: Icon(
                                Icons.add_photo_alternate_rounded,
                                color: Colors.white,
                                size: 150,
                              ),
                            )
                          : null,
                    ),
                  ),

                  const SizedBox(height: 30),

                  /// Upload Button
                  SizedBox(
                    width: double.infinity,
                    height: 50,
                    child: ElevatedButton(
                      onPressed: coverImage == null || uploading
                          ? null
                          : uploadCoverImage,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                      child: Text(
                        "Upload Cover",
                        style: GoogleFonts.cormorantGaramond(
                          fontSize: 18,
                          fontWeight: FontWeight.w700,
                          color: Colors.black,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 30),
                ],
              ),
            ),
          ),
          if (uploading)
            Container(
              color: Colors.black45,
              child: const Center(
                child: CircularProgressIndicator(color: Colors.white),
              ),
            ),
        ],
      ),
    );
  }

  Widget _hintText(String text) {
    return Text(
      text,
      style: GoogleFonts.cormorantGaramond(
        fontSize: 18,
        fontWeight: FontWeight.w600,
        fontStyle: FontStyle.italic,
        color: Colors.white,
      ),
    );
  }
}

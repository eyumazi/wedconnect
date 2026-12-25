# 💍 WedConnect

<p align="center">
  <b>A modern, elegant mobile application built with Flutter & Firebase</b><br/>
  <i>Seamless onboarding • Secure authentication • Premium UI experience</i>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Flutter-Framework-blue?logo=flutter" />
  <img src="https://img.shields.io/badge/Firebase-Backend-orange?logo=firebase" />
  <img src="https://img.shields.io/badge/GetX-State%20Management-purple" />
  <img src="https://img.shields.io/badge/Platform-Android-green" />
</p>

---

## 🚀 Overview

**WedConnect** is a high-performance mobile application designed to deliver a **smooth, secure, and visually premium user experience**.  

This project showcases:
- Clean architecture
- Firebase authentication integration
- Modern UI/UX design principles
- Smooth animations and transitions

---

## ✨ Features

### 🔐 Authentication
- ✔ Email & Password Sign-Up / Login
- ✔ Google Sign-In (Firebase)
- ✔ Secure session handling

### 🎯 Onboarding Experience
- ✔ Smooth animated transitions
- ✔ Minimal and intuitive UI
- ✔ User-friendly navigation

### ⚡ Performance & Architecture
- ✔ Built with Flutter for cross-platform performance
- ✔ GetX for lightweight state management
- ✔ Modular and scalable structure

---

## 🛠️ Tech Stack

| Category | Technology |
|----------|------------|
| Framework | Flutter (Dart) |
| Backend/Auth | Firebase |
| State Management | GetX |
| Authentication | Google Sign-In |

---

## Prerequisites 
Flutter SDK installed
Android Studio / VS Code
Firebase project configured

Installation

# Clone the repository
git clone https://github.com/your-username/wedconnect.git

# Navigate into the project
cd wedconnect

# Install dependencies
flutter pub get

# Run the app
flutter run --dart-define-from-file=.appcheck-debug.local.json

## 📂 Project Structure

```bash
lib/
├── Authentication/
│   ├── Signup.dart
│   ├── Login.dart
│   └── Wrapper.dart
├── Screens/
│   ├── OnboardingPage.dart
│   └── HomePage.dart
├── Widgets/
│   └── CustomElevatedButton.dart
└── main.dart


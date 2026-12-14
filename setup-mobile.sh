#!/usr/bin/env bash
# Creates the React Native project in ./app and copies the SecureChat source code into it.
# Run from the securechat folder:   bash setup-mobile.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"

if [ ! -d app ]; then
  echo "==> Creating React Native 0.89.0 project (takes a few minutes)..."
  npx -y @react-native-community/cli@latest init SecureChat --version 0.89.0 \
      --directory app --skip-git-init --install-pods false
fi

cd app
echo "==> Installing crypto and storage libraries..."
npm install --save-exact \
  @noble/curves@2.5.0 @noble/ciphers@2.5.0 @noble/hashes@2.5.0 @scure/base@2.5.1 \
  react-native-get-random-values@2.1.0 react-native-keychain@11.0.0 \
  @react-native-async-storage/async-storage@3.1.1

echo "==> Copying SecureChat source files..."
cp "$HERE/mobile/App.tsx" "$HERE/mobile/index.js" "$HERE/mobile/jest.config.js" .
rm -rf src && cp -r "$HERE/mobile/src" ./src
mkdir -p __tests__ && rm -f __tests__/App.test.tsx
cp "$HERE/mobile/__tests__/"*.ts __tests__/

# Use JDK 17 for the Android build if it is installed (React Native's recommended JDK).
if [ -d /usr/lib/jvm/java-17-openjdk-amd64 ] && ! grep -q "org.gradle.java.home" android/gradle.properties; then
  echo "org.gradle.java.home=/usr/lib/jvm/java-17-openjdk-amd64" >> android/gradle.properties
fi

echo "==> Running app tests (crypto + two-user simulation)..."
npx jest

echo ""
echo "Done. Next: edit app/src/config.ts and set API_URL to your server address."

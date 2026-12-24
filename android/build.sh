#!/usr/bin/env bash
# Builds the Android app without Gradle and writes files/chess-phone.apk.
#
# You need:
#   - JDK 17 or newer            (JAVA_HOME)
#   - Kotlin compiler            (KOTLIN_HOME, the folder that has bin/kotlinc)
#   - Android SDK                (ANDROID_HOME) with:
#       platforms;android-34 and build-tools;34.0.0 (or newer)
#
# Example:
#   JAVA_HOME=/path/to/jdk KOTLIN_HOME=/path/to/kotlinc ANDROID_HOME=/path/to/sdk ./android/build.sh
set -euo pipefail

ANDROID_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$ANDROID_DIR/.." && pwd)"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 (or newer) folder}"
: "${KOTLIN_HOME:?Set KOTLIN_HOME to the Kotlin compiler folder}"
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK folder}"

# Use 34.0.0 / android-34 when they exist, else the newest ones installed.
if [ -n "${ANDROID_BUILD_TOOLS:-}" ]; then BT="$ANDROID_BUILD_TOOLS"; else
  BT="$ANDROID_HOME/build-tools/34.0.0"
  [ -d "$BT" ] || BT="$(ls -d "$ANDROID_HOME"/build-tools/* 2>/dev/null | sort -V | tail -1)"
fi
if [ -n "${ANDROID_PLATFORM:-}" ]; then PLATFORM="$ANDROID_PLATFORM/android.jar"; else
  PLATFORM="$ANDROID_HOME/platforms/android-34/android.jar"
  [ -f "$PLATFORM" ] || PLATFORM="$(ls -d "$ANDROID_HOME"/platforms/android-* 2>/dev/null | sort -V | tail -1)/android.jar"
fi
: "$BT/aapt2"
: "$PLATFORM"
OUT="$ANDROID_DIR/build"
APK="$ROOT/files/chess-phone.apk"
export PATH="$JAVA_HOME/bin:$PATH"

rm -rf "$OUT"
mkdir -p "$OUT/assets/www" "$OUT/res" "$OUT/dex" "$OUT/classes" "$ROOT/files"

echo "1/7 Copy the game files into the app assets"
cp "$ROOT/index.html" "$ROOT/style.css" "$ROOT/app.js" "$ROOT/engine.js" "$ROOT/review.js" "$ROOT/engine-client.js" "$ROOT/gpu-note.js" "$OUT/assets/www/"
cp -r "$ROOT/vendor" "$OUT/assets/www/vendor"

echo "2/7 Compile the Kotlin code"
"$KOTLIN_HOME/bin/kotlinc" "$ANDROID_DIR/src/com/freebuff/chess/MainActivity.kt" \
  -classpath "$PLATFORM" -include-runtime -jvm-target 17 -d "$OUT/classes/app.jar"

echo "3/7 Compile and link the resources"
"$BT/aapt2" compile --dir "$ANDROID_DIR/res" -o "$OUT/res/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" -A "$OUT/assets" \
  --min-sdk-version 26 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 \
  "$OUT/res/res.zip"

echo "4/7 Turn the classes into classes.dex"
"$BT/d8" --release --lib "$PLATFORM" --min-api 26 --output "$OUT/dex" "$OUT/classes/app.jar"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
python3 - "$OUT/unsigned.apk" "$OUT/dex/classes.dex" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "a", zipfile.ZIP_DEFLATED) as z:
    z.write(sys.argv[2], "classes.dex")
PY

echo "5/7 Align the APK"
"$BT/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "6/7 Make a debug signing key (once) and sign the APK"
if [ ! -f "$ANDROID_DIR/debug.keystore" ]; then
  keytool -genkeypair -keystore "$ANDROID_DIR/debug.keystore" \
    -storepass android -keypass android -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US" > /dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$ANDROID_DIR/debug.keystore" \
  --ks-pass pass:android --key-pass pass:android \
  --out "$APK" "$OUT/aligned.apk"

echo "7/7 Check the signature"
"$BT/apksigner" verify "$APK"
echo "Done: $APK ($(du -h "$APK" | cut -f1))"

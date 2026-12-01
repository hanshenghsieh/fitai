#!/usr/bin/env bash
# Archive the explicitly verified iOS build on Mac. Upload via Organizer.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROJECT="ios/App/App.xcodeproj"
SCHEME="App"
: "${IOS_BUILD_NUMBER:?Set IOS_BUILD_NUMBER to the build number verified against App Store Connect}"
if [[ ! "$IOS_BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]]; then
  echo "[FAIL] IOS_BUILD_NUMBER must be a positive integer."
  exit 1
fi
export IOS_BUILD_NUMBER
ARCHIVE_PATH="$ROOT/build/BetterBit-Build${IOS_BUILD_NUMBER}.xcarchive"
if [[ -e "$ARCHIVE_PATH" ]]; then
  echo "[FAIL] Archive already exists: $ARCHIVE_PATH. Preserve it and choose a new build number."
  exit 1
fi

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "[FAIL] xcodebuild not found. Run on Mac with Xcode installed."
  exit 1
fi

echo "=== Xcode ==="
xcodebuild -version

echo ""
echo "=== Prep (test + build + cap:sync) ==="
IOS_BUILD_TARGET=local-hybrid \
PREFLIGHT_SKIP_ZIP=1 \
node scripts/testflight-prep.mjs

echo ""
echo "=== Fail-closed iOS release preflight ==="
npm run preflight:ios-local

mkdir -p "$ROOT/build"

echo ""
echo "=== Archive ==="
xcodebuild \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE_PATH" \
  archive

echo ""
echo "[OK] Archive: $ARCHIVE_PATH"
echo ""
echo "Upload:"
echo "  1. open $ARCHIVE_PATH  (opens Organizer)"
echo "  2. Distribute App → App Store Connect → Upload"
echo ""
echo "Or CLI (requires API key / app-specific password configured):"
echo "  xcodebuild -exportArchive -archivePath \"$ARCHIVE_PATH\" -exportPath \"$ROOT/build/export\" -exportOptionsPlist ExportOptions.plist"

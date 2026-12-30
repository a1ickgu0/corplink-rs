#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APP="$ROOT/dist/CorpLink.app"
CORE="$ROOT/../target/release/corplink-rs"
if [ ! -x "$CORE" ]; then
    echo "Missing release binary: $CORE" >&2
    echo "Build corplink-rs before packaging the menu bar app." >&2
    exit 1
fi
swift build -c release --package-path "$ROOT"
BUILD_INFO=$("$CORE" --build-info)
VERSION=$(printf '%s' "$BUILD_INFO" | plutil -extract version raw -o - -)
BUILT_AT=$(printf '%s' "$BUILD_INFO" | plutil -extract built_at raw -o - -)
mkdir -p "$APP/Contents/MacOS"
mkdir -p "$APP/Contents/Resources"
# Replace each file by rename so a running process keeps its original mapping.
STAGE=$(mktemp -d "$ROOT/dist/.package.XXXXXX")
cp "$ROOT/.build/release/corplink-menubar" "$STAGE/corplink-menubar"
cp "$CORE" "$STAGE/corplink-rs"
cat > "$STAGE/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key><string>corplink-menubar</string>
    <key>CFBundleIdentifier</key><string>work.corplink.menubar</string>
    <key>CFBundleName</key><string>CorpLink</string>
    <key>CFBundleShortVersionString</key><string>$VERSION</string>
    <key>CorpLinkBuildEpoch</key><integer>$BUILT_AT</integer>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>LSUIElement</key><true/>
    <key>NSHighResolutionCapable</key><true/>
    <key>NSPrincipalClass</key><string>NSApplication</string>
</dict>
</plist>
PLIST
plutil -lint "$STAGE/Info.plist"
mv -f "$STAGE/corplink-rs" "$APP/Contents/Resources/corplink-rs"
mv -f "$STAGE/corplink-menubar" "$APP/Contents/MacOS/corplink-menubar"
mv -f "$STAGE/Info.plist" "$APP/Contents/Info.plist"
rmdir "$STAGE"
echo "Created $APP (CorpLink $VERSION)"
echo "若应用正在运行，请从菜单栏退出 CorpLink 后再打开新版本。"

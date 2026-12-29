#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest=build/LoadLight.app
icons=build/LoadLight.iconset
mkdir -p "$dest/Contents/MacOS" "$dest/Contents/Resources" "$icons"
cp macos/Info.plist "$dest/Contents/"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" public/icons/loadlight-512.png --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size*2))" "$((size*2))" public/icons/loadlight-512.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$dest/Contents/Resources/LoadLight.icns"
swiftc -parse-as-library -module-cache-path "$PWD/build/Modules" -swift-version 5 -target arm64-apple-macos14.0 -O macos/main.swift -o "$dest/Contents/MacOS/LoadLight"
codesign --force --sign - --options runtime "$dest"
codesign --verify --strict "$dest"
ditto -c -k --keepParent "$dest" build/LoadLight-Mac.zip

#!/bin/sh
# Builds a standalone Spark Canvas that carries its own Node.js. Expects a current dist/.
#   mac      builds "Spark Canvas.app" on Electron, whose Node.js runs the server, installs it
#            (default /Applications; pass another folder as the second argument) and writes
#            a DMG to releases/ for this Mac's chip.
#   windows  writes a zip for 64-bit Windows to releases/, downloading Node.js and
#            esbuild for Windows.
# Both carry the design-canvas and design-system skills and link them for coding agents at each launch.
# With SPARK_CANVAS_RELEASE=1 the Mac build is signed for distribution and notarized (docs/releasing.md).
set -eu
target=${1:?Choose mac or windows.}
repo=$(cd "$(dirname "$0")/.." && pwd)
node "$repo/scripts/check-node-version.mjs"
version=$(node -p "require('$repo/package.json').version")
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$repo/releases"

# Apple's notary service, with the App Store Connect API key named by SPARK_CANVAS_NOTARY_KEY (a .p8 file),
# SPARK_CANVAS_NOTARY_KEY_ID and SPARK_CANVAS_NOTARY_ISSUER. A submission that is not accepted ends the build with
# Apple's log.
notary() {
  xcrun notarytool "$@" --key "$SPARK_CANVAS_NOTARY_KEY" --key-id "$SPARK_CANVAS_NOTARY_KEY_ID" --issuer "$SPARK_CANVAS_NOTARY_ISSUER"
}
notarize() {
  result=$(notary submit "$1" --wait --output-format json) || { echo "Could not submit $(basename "$1") for notarization." >&2; exit 1; }
  field() { printf '%s' "$result" | node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(0, 'utf8')).$1 ?? ''))"; }
  if [ "$(field status)" != Accepted ]; then
    echo "Apple did not accept $(basename "$1") for notarization ($(field status))." >&2
    [ -z "$(field id)" ] || notary log "$(field id)" >&2
    exit 1
  fi
  echo "Notarized $(basename "$1")"
}

bundle() {
  "$repo/node_modules/.bin/esbuild" "$1" --bundle --platform=node --format=esm --target=node22 \
    --external:esbuild --external:vite --log-level=warning --outfile="$2" \
    --banner:js='import { createRequire as sparkCreateRequire } from "node:module"; const require = sparkCreateRequire(import.meta.url);'
}

# The server as one file, plus the editor, the examples and what the server reads at runtime:
# esbuild (a native binary, given as its platform package folder) and the React preview runtime.
# The skills come with the file format they cite, the design-system CLI they run and their linker.
resources() {
  mkdir -p "$1/server" "$1/design" "$1/node_modules/esbuild" "$1/node_modules/@esbuild" "$1/node_modules/react/umd" "$1/node_modules/react-dom/umd"
  bundle "$repo/server/local.ts" "$1/server/local.mjs"
  # The MCP server for coding agents, which renders with the same React runtime and serves the skill (docs/mcp.md).
  bundle "$repo/server/mcp.ts" "$1/server/mcp.mjs"
  cp -R "$repo/dist" "$1/dist"
  cp "$repo/design/canvas.json" "$repo/design/Welcome.dc.html" "$repo/design/Mobile.dc.html" "$1/design/"
  mkdir -p "$1/.agents" "$1/docs" "$1/scripts"
  cp -R "$repo/.agents/skills" "$1/.agents/"
  cp "$repo/docs/canvas-format.md" "$1/docs/"
  bundle "$repo/scripts/design-system.ts" "$1/scripts/design-system.mjs"
  cp "$repo/scripts/link-skills.mjs" "$1/scripts/"
  cp -R "$repo/node_modules/esbuild/package.json" "$repo/node_modules/esbuild/lib" "$1/node_modules/esbuild/"
  cp -R "$2" "$1/node_modules/@esbuild/"
  for package in react react-dom; do
    cp "$repo/node_modules/$package/package.json" "$1/node_modules/$package/"
    cp "$repo/node_modules/$package/umd/$package.production.min.js" "$1/node_modules/$package/umd/"
  done
}

case $target in
mac)
  # A release fails here, before the build, when its signing or notarization settings are missing.
  if [ -n "${SPARK_CANVAS_RELEASE:-}" ]; then
    : "${SPARK_CANVAS_SIGNING_IDENTITY:?A release needs SPARK_CANVAS_SIGNING_IDENTITY, a Developer ID Application identity.}"
    : "${SPARK_CANVAS_NOTARY_KEY:?A release needs SPARK_CANVAS_NOTARY_KEY, SPARK_CANVAS_NOTARY_KEY_ID and SPARK_CANVAS_NOTARY_ISSUER.}"
    : "${SPARK_CANVAS_NOTARY_KEY_ID:?A release needs SPARK_CANVAS_NOTARY_KEY_ID.}" "${SPARK_CANVAS_NOTARY_ISSUER:?A release needs SPARK_CANVAS_NOTARY_ISSUER.}"
  fi
  arch=$(uname -m)
  case $arch in arm64) electron_arch=arm64 ;; x86_64) electron_arch=x64 ;; *) echo "This Mac's chip ($arch) is not supported." >&2; exit 1 ;; esac
  destination="${2:-/Applications}"
  # Replacing a running app would change its files under it, the server's included.
  if ps -axo command= | awk -v app="$destination/Spark Canvas.app/Contents/" 'index($0, app) == 1 { found = 1 } END { exit !found }'; then
    echo "Spark Canvas in $destination is running. Quit it (an earlier version's server: pkill -f server/local.mjs), then build again." >&2
    exit 1
  fi
  files="$stage/app"
  resources "$files" "$repo/node_modules/@esbuild/darwin-$arch"
  # The app's main process, and the preload of its window, which runs sandboxed and so is CommonJS.
  "$repo/node_modules/.bin/esbuild" "$repo/desktop/main.ts" --bundle --platform=node --format=esm --target=node22 \
    --external:electron --log-level=warning --outfile="$files/desktop/main.mjs"
  "$repo/node_modules/.bin/esbuild" "$repo/desktop/preload.ts" --bundle --platform=node --format=cjs --target=node22 \
    --external:electron --log-level=warning --outfile="$files/desktop/preload.cjs"
  cat > "$files/package.json" <<JSON
{"name": "spark-canvas", "productName": "Spark Canvas", "version": "$version", "private": true, "type": "module", "main": "desktop/main.mjs"}
JSON

  iconset="$stage/AppIcon.iconset"
  mkdir "$iconset"
  sips -s format png "$repo/web/public/icon.svg" --out "$stage/icon.png" >/dev/null
  for size in 16 32 128 256 512; do
    sips -z $size $size "$stage/icon.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
    sips -z $((size * 2)) $((size * 2)) "$stage/icon.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil -c icns "$iconset" -o "$stage/AppIcon.icns"

  # A folder opens with the app: `open -a "Spark Canvas" <folder>`, or a drop on its Dock icon.
  cat > "$stage/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleDocumentTypes</key>
  <array><dict>
    <key>CFBundleTypeName</key><string>Folder</string>
    <key>CFBundleTypeRole</key><string>Editor</string>
    <key>LSHandlerRank</key><string>Alternate</string>
    <key>LSItemContentTypes</key><array><string>public.folder</string></array>
  </dict></array>
</dict></plist>
PLIST
  electron=$(node -p "require('$repo/node_modules/electron/package.json').version")
  "$repo/node_modules/.bin/electron-packager" "$files" "Spark Canvas" --platform=darwin --arch="$electron_arch" \
    --electron-version="$electron" --out="$stage/out" --icon="$stage/AppIcon.icns" --extend-info="$stage/Info.plist" \
    --app-bundle-id=local.spark-canvas --app-version="$version" --build-version="$version" \
    --app-category-type=public.app-category.graphics-design --app-copyright="Copyright 2026 Spark Canvas contributors." \
    --no-asar --no-prune --quiet
  out="$stage/out/Spark Canvas-darwin-$electron_arch"
  app="$stage/dmg/Spark Canvas.app"
  mkdir "$stage/dmg"
  mv "$out/Spark Canvas.app" "$app"
  cp "$out/LICENSE" "$app/Contents/Resources/LICENSE.electron.txt"
  cp "$out/LICENSES.chromium.html" "$app/Contents/Resources/"
  # The design-system CLI's Node.js is the app's own: Electron's, run as plain Node.js.
  cat > "$app/Contents/Resources/node" <<'NODE'
#!/bin/sh
ELECTRON_RUN_AS_NODE=1 exec "$(dirname "$0")/../MacOS/Spark Canvas" "$@"
NODE
  chmod +x "$app/Contents/Resources/node"
  # macOS keeps what a person allowed the app, such as opening the Documents folder, for the identity that signed it.
  # An ad-hoc signature is new with every build, so every build is asked again; a certificate's identity stays. The
  # keychain's Developer ID Application certificate signs, else its Apple Development one; SPARK_CANVAS_SIGNING_IDENTITY
  # names another, and `-` (or no certificate) signs ad hoc.
  # A release (SPARK_CANVAS_RELEASE) is signed for distribution instead: only a Developer ID Application certificate
  # can sign software that other people download, so a release refuses any other identity, and is then notarized.
  if [ -n "${SPARK_CANVAS_RELEASE:-}" ]; then
    node "$repo/scripts/sign-mac.mjs" "$app" "$SPARK_CANVAS_SIGNING_IDENTITY"
    case $(codesign -dvv "$app" 2>&1 | sed -n 's/^Authority=//p' | head -n 1) in
      "Developer ID Application: "*) ;;
      *) echo "A release must be signed with a Developer ID Application certificate." >&2; exit 1 ;;
    esac
  else
    identity=${SPARK_CANVAS_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning 2>/dev/null | awk '
      /"Developer ID Application: / && !id { id = $2 }  /"Apple Development: / && !dev { dev = $2 }  END { print id ? id : dev }')}
    if [ "${identity:--}" != - ] && codesign --force --deep --timestamp=none --sign "$identity" "$app"; then
      echo "Signed by $(codesign -dvv "$app" 2>&1 | sed -n 's/^Authority=//p' | head -n 1)"
    else
      [ "${identity:--}" = - ] || echo "Could not sign with $identity; signing ad hoc instead." >&2
      codesign --force --deep --sign - "$app"
      echo "Signed ad hoc: macOS asks again, after each build, for what a person allowed the app."
    fi
  fi
  # Electron's Node.js must carry the same security fixes as a standalone runtime.
  "$app/Contents/Resources/node" "$repo/scripts/check-node-version.mjs"
  # The notarization ticket is stapled to the app as well as to the DMG, so the app opens even offline.
  if [ -n "${SPARK_CANVAS_RELEASE:-}" ]; then
    ditto -c -k --keepParent "$app" "$stage/Spark Canvas.zip"
    notarize "$stage/Spark Canvas.zip"
    xcrun stapler staple "$app"
  fi

  dmg="$repo/releases/Spark-Canvas-$version-mac-$arch.dmg"
  ln -s /Applications "$stage/dmg/Applications"
  hdiutil create -volname "Spark Canvas" -srcfolder "$stage/dmg" -ov -format UDZO "$dmg" >/dev/null
  if [ -n "${SPARK_CANVAS_RELEASE:-}" ]; then
    codesign --force --timestamp --sign "$SPARK_CANVAS_SIGNING_IDENTITY" "$dmg"
    notarize "$dmg"
    xcrun stapler staple "$dmg"
  fi
  rm -rf "$destination/Spark Canvas.app"
  ditto "$app" "$destination/Spark Canvas.app"
  echo "Created $dmg"
  echo "Installed $destination/Spark Canvas.app"
  ;;
windows)
  node_version=$(node -p process.version)
  node_zip="node-$node_version-win-x64.zip"
  curl -fsSL "https://nodejs.org/dist/$node_version/$node_zip" -o "$stage/$node_zip"
  expected=$(curl -fsSL "https://nodejs.org/dist/$node_version/SHASUMS256.txt" | awk -v file="$node_zip" '$2 == file { print $1 }')
  [ -n "$expected" ] && [ "$expected" = "$(shasum -a 256 "$stage/$node_zip" | cut -d' ' -f1)" ] || { echo "The Node.js download does not match its published checksum." >&2; exit 1; }
  esbuild_version=$(node -p "require('$repo/node_modules/esbuild/package.json').version")
  (cd "$stage" && npm pack "@esbuild/win32-x64@$esbuild_version" --silent >/dev/null)
  mkdir "$stage/win32-x64"
  tar -xzf "$stage/esbuild-win32-x64-$esbuild_version.tgz" --strip-components=1 -C "$stage/win32-x64"

  root="$stage/Spark Canvas"
  mkdir -p "$root/runtime"
  unzip -q -j "$stage/$node_zip" "node-$node_version-win-x64/node.exe" -d "$root/runtime"
  resources "$root/runtime/app" "$stage/win32-x64"
  # The server runs in a minimized console window; closing that window stops it.
  awk '{ printf "%s\r\n", $0 }' > "$root/Spark Canvas.cmd" <<'LAUNCHER'
@echo off
setlocal
set "here=%~dp0runtime"
set "url=http://127.0.0.1:4317"
"%here%\node.exe" "%here%\app\scripts\link-skills.mjs" >nul 2>&1
curl -sf "%url%/api/projects" >nul 2>&1 && goto open
set "workspace=%USERPROFILE%\Documents\Spark Canvas"
rem The Documents folder may live in OneDrive.
for /f "usebackq delims=" %%d in (`powershell -NoProfile -Command "[Environment]::GetFolderPath('MyDocuments')"`) do set "workspace=%%d\Spark Canvas"
if not exist "%workspace%" xcopy "%here%\app\design" "%workspace%\design\" /e /i /q >nul
start "Spark Canvas" /min "%here%\node.exe" "%here%\app\server\local.mjs" --workspace "%workspace%" --port 4317
for /l %%i in (1,1,30) do (
  curl -sf "%url%/api/projects" >nul 2>&1 && goto open
  timeout /t 1 /nobreak >nul
)
echo Spark Canvas could not start. See the minimized "Spark Canvas" window.
pause
exit /b 1
:open
start "" msedge --app=%url%
LAUNCHER
  zip="$repo/releases/Spark-Canvas-$version-windows-x64.zip"
  rm -f "$zip"
  (cd "$stage" && zip -qrX "$zip" "Spark Canvas")
  echo "Created $zip"
  ;;
*) echo "Choose mac or windows." >&2; exit 1 ;;
esac

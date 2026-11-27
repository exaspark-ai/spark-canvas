// Signs Spark Canvas.app for distribution, as Apple's notary service requires: every nested binary is signed inside
// out with a Developer ID Application identity, the hardened runtime and a secure timestamp. scripts/desktop-app.sh
// runs it for release builds:
//   node scripts/sign-mac.mjs "/path/to/Spark Canvas.app" <identity: certificate name or SHA-1 hash>
import { closeSync, openSync, readSync } from "node:fs";
import { sign } from "@electron/osx-sign";

const [app, identity] = process.argv.slice(2);
if (!app || !identity) {
  console.error('Usage: node scripts/sign-mac.mjs "/path/to/Spark Canvas.app" <identity>');
  process.exit(1);
}

// Mach-O and universal binaries, in either byte order.
const machO = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca]);
function isMachO(file) {
  const handle = openSync(file, "r");
  try {
    const head = Buffer.alloc(4);
    return readSync(handle, head, 0, 4, 0) === 4 && machO.has(head.readUInt32BE(0));
  } finally {
    closeSync(handle);
  }
}

// The app ships unpacked (no asar), so its Resources hold fonts, images and scripts next to one executable, esbuild.
// Sign only code there: a signature on a plain file lives in extended attributes, which a download can drop.
// Everything inside Electron's own frameworks and helpers is signed as Electron expects.
const ownResources = (file) => file.includes(".app/Contents/Resources/") && !file.includes(".app/Contents/Frameworks/");

await sign({
  app,
  identity,
  identityValidation: false,
  platform: "darwin",
  type: "distribution",
  preAutoEntitlements: false,
  ignore: (file) => ownResources(file) && !isMachO(file),
  // The app and its plain helper, which runs the local server, need only JIT for V8. The GPU, renderer and plugin
  // helpers keep Electron's defaults.
  optionsForFile: (file) => (/\((?:GPU|Renderer|Plugin)\)\.app/.test(file) ? {} : { entitlements: ["com.apple.security.cs.allow-jit"] }),
});
console.log("Signed for distribution with the hardened runtime and a secure timestamp.");

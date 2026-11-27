# Releasing

This guide is for maintainers. A release publishes three files on GitHub Releases:

| File | Built on | Signing |
| --- | --- | --- |
| `Spark-Canvas-<version>-mac-arm64.dmg` | `macos-15` (Apple silicon) | Developer ID, notarized and stapled |
| `Spark-Canvas-<version>-mac-x86_64.dmg` | `macos-15-intel` | Developer ID, notarized and stapled |
| `Spark-Canvas-<version>-windows-x64.zip` | `ubuntu-latest` | Not code-signed |

The [Release workflow](../.github/workflows/release.yml) builds them. Pushing a tag such as `v0.2.0` builds all three and opens a **draft** release; running the workflow by hand from the Actions tab builds the same files as workflow artifacts, without a release, which is a good dry run.

## One-time setup

macOS only lets people open downloaded apps without a warning when they are signed with a **Developer ID Application** certificate and notarized by Apple. An **Apple Development** certificate is for running builds on your own devices: it cannot sign software that other people download, and the release build refuses it.

1. **Join the Apple Developer Program** with the account that will publish the app. Only the account holder can create Developer ID certificates.
2. **Create a Developer ID Application certificate.** In Xcode, open **Settings → Accounts → Manage Certificates** and add one, or create it at developer.apple.com under **Certificates, Identifiers & Profiles** from a certificate signing request made in Keychain Access.
3. **Export it with its private key.** In Keychain Access, select the certificate (expand it to confirm the private key is underneath), choose **File → Export Items…**, save it as a `.p12` file and set a strong password.
4. **Create an App Store Connect API key for notarization.** In App Store Connect, open **Users and Access → Integrations → App Store Connect API**, create a key with the **Developer** role, and download the `.p8` file. Apple lets you download it only once. Note the **Key ID** and the **Issuer ID**.
5. **Add the secrets to GitHub.** In the repository, open **Settings → Environments**, create an environment named `release` (optionally with required reviewers, so every release waits for approval), and add:

   | Secret | Value |
   | --- | --- |
   | `MACOS_CERTIFICATE_P12` | The `.p12` file, base64-encoded: `base64 -i certificate.p12 \| pbcopy` |
   | `MACOS_CERTIFICATE_PASSWORD` | The password you set when exporting the `.p12` |
   | `APPLE_NOTARY_KEY_P8` | The contents of the `.p8` file, including the `BEGIN` and `END` lines |
   | `APPLE_NOTARY_KEY_ID` | The key's Key ID |
   | `APPLE_NOTARY_ISSUER_ID` | The Issuer ID shown above the list of keys |

6. Delete the exported `.p12` and `.p8` files from your computer once the secrets are saved, or keep them only in a password manager.

The workflow imports the certificate into a throwaway keychain, signs with it, and deletes the keychain and the key file when the job ends.

## Cut a release

1. Update `version` in `package.json` and move the **Unreleased** notes in `CHANGELOG.md` under the new version.
2. Merge that change into `main`, then tag the merge commit and push the tag:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

3. Watch the **Release** workflow. Each Mac build is signed, then the app and the DMG are notarized and stapled; notarization usually takes a few minutes.
4. Open the draft release, replace the generated notes with the `CHANGELOG.md` entry, and download the files to check them (below).
5. Publish the release.

## Check the downloads

On a Mac that has never run a development build:

```sh
xcrun stapler validate Spark-Canvas-0.2.0-mac-arm64.dmg
spctl --assess --type open --context context:primary-signature --verbose=2 Spark-Canvas-0.2.0-mac-arm64.dmg
codesign --verify --deep --strict --verbose=2 "/Applications/Spark Canvas.app"
spctl --assess --type execute --verbose=2 "/Applications/Spark Canvas.app"
```

`spctl` should report `source=Notarized Developer ID`. Opening the app from the DMG should show only macOS's standard "downloaded from the internet" prompt.

On Windows, unzip the archive and run `Spark Canvas.cmd`. The files are not code-signed, so SmartScreen can ask for confirmation.

## How signing works

`npm run app` builds the macOS app. With `SPARK_CANVAS_RELEASE=1` it:

1. stops at once unless `SPARK_CANVAS_SIGNING_IDENTITY`, `SPARK_CANVAS_NOTARY_KEY` (the path of the `.p8` file), `SPARK_CANVAS_NOTARY_KEY_ID` and `SPARK_CANVAS_NOTARY_ISSUER` are set;
2. signs every binary in the app from the inside out with the hardened runtime and a secure timestamp ([`scripts/sign-mac.mjs`](../scripts/sign-mac.mjs)), and refuses any certificate that is not a Developer ID Application certificate;
3. submits the app to Apple's notary service and staples the ticket to it;
4. builds the DMG, signs it, notarizes it and staples it too.

Without `SPARK_CANVAS_RELEASE`, `npm run app` makes a build for your own Mac, as described in [Desktop app](desktop-app.md#code-signing-on-macos).

A signing certificate carries the name of the account that owns it. Every app and DMG signed with it shows that name in macOS's signature details.

## Windows code signing

The Windows build is a ZIP with a `.cmd` launcher, and a `.cmd` file cannot carry an Authenticode signature. Signing the Windows build therefore needs two changes: an executable launcher or an installer, and a code-signing certificate whose private key lives in a hardware or cloud signing service that the workflow can use.

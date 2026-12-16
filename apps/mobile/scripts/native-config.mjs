// Adds what Mateo needs to the native projects that `npx cap add android|ios` generates (and `cap sync` keeps):
//   - mateo:// links and https://www.mateo.uz links open the app (deep links to profiles, games, streams)
//   - iOS: mateo.uz is an "app-bound domain" (this also turns on the site's offline cache inside WKWebView),
//     push notifications and the Associated Domains entitlement
//   - Android: release signing read from android/keystore.properties (never committed, see README)
// Safe to run again: every change checks whether it is already there.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOSTS = ['www.mateo.uz', 'mateo.uz'];
const only = process.argv[2];
const edit = (file, fn) => { const before = readFileSync(file, 'utf8'); const after = fn(before); if (after !== before) { writeFileSync(file, after); console.log('updated', file.slice(root.length + 1)); } };
const must = (s, marker, file) => { if (!s.includes(marker)) throw new Error(`${file}: "${marker}" not found — the Capacitor template changed, update scripts/native-config.mjs`); };

// ---------------------------------------------------------------- Android
function android() {
  const manifest = join(root, 'android/app/src/main/AndroidManifest.xml');
  if (!existsSync(manifest)) return console.log('android/ not found (run npm run add:android first)');
  edit(manifest, (s) => {
    if (s.includes('android:scheme="mateo"')) return s;
    must(s, '</activity>', 'AndroidManifest.xml');
    const filters = `
            <!-- mateo://play/online, mateo://profile/name … -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="mateo" />
            </intent-filter>
            <!-- https://www.mateo.uz/… links (verified through /.well-known/assetlinks.json) -->
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
${HOSTS.map((h) => `                <data android:scheme="https" android:host="${h}" />`).join('\n')}
            </intent-filter>
        </activity>`;
    return s.replace('</activity>', filters.trimStart());
  });
  const gradle = join(root, 'android/app/build.gradle');
  edit(gradle, (s) => {
    if (s.includes('keystore.properties')) return s;
    must(s, 'android {', 'app/build.gradle');
    const head = `def keystorePropertiesFile = rootProject.file("keystore.properties")
def keystoreProperties = new Properties()
if (keystorePropertiesFile.exists()) { keystoreProperties.load(new FileInputStream(keystorePropertiesFile)) }

`;
    let out = head + s;
    out = out.replace(/android \{/, `android {
    signingConfigs {
        release {
            if (keystorePropertiesFile.exists()) {
                storeFile file(keystoreProperties['storeFile'])
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
    }`);
    out = out.replace(/buildTypes \{\s*release \{/, (m) => `${m}\n            if (keystorePropertiesFile.exists()) { signingConfig signingConfigs.release }`);
    return out;
  });
  const ignore = join(root, 'android/.gitignore');
  if (existsSync(ignore)) edit(ignore, (s) => (s.includes('keystore.properties') ? s : `${s.trimEnd()}\n\n# release signing: never commit\nkeystore.properties\n*.jks\n*.keystore\n`));
}

// ---------------------------------------------------------------- iOS
function ios() {
  const plist = join(root, 'ios/App/App/Info.plist');
  if (!existsSync(plist)) return console.log('ios/ not found (run npm run add:ios first; needs Xcode)');
  edit(plist, (s) => {
    let out = s;
    const add = (key, xml) => { if (!out.includes(`<key>${key}</key>`)) { must(out, '</dict>\n</plist>', 'Info.plist'); out = out.replace(/<\/dict>\n<\/plist>/, `\t<key>${key}</key>\n${xml}\n</dict>\n</plist>`); } };
    add('WKAppBoundDomains', `\t<array>\n${HOSTS.map((h) => `\t\t<string>${h}</string>`).join('\n')}\n\t</array>`);
    add('CFBundleURLTypes', `\t<array>\n\t\t<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>uz.mateo.app</string>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>mateo</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>`);
    add('UIBackgroundModes', `\t<array>\n\t\t<string>remote-notification</string>\n\t</array>`);
    add('ITSAppUsesNonExemptEncryption', '\t<false/>'); // only standard HTTPS: answers the export-compliance question
    return out;
  });
  const ent = join(root, 'ios/App/App/App.entitlements');
  if (!existsSync(ent)) {
    mkdirSync(dirname(ent), { recursive: true });
    writeFileSync(ent, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>aps-environment</key>
\t<string>production</string>
\t<key>com.apple.developer.associated-domains</key>
\t<array>
${HOSTS.map((h) => `\t\t<string>applinks:${h}</string>`).join('\n')}
\t</array>
</dict>
</plist>
`);
    console.log('created ios/App/App/App.entitlements (select it under Signing & Capabilities in Xcode)');
  }
}

if (!only || only === 'android') android();
if (!only || only === 'ios') ios();

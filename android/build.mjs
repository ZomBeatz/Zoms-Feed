// Builds the Android app: node android/build.mjs [--debug]
// It needs Node, a JDK (17 or newer) and the Android SDK, and nothing else: no Gradle, no libraries.
// The feed rules, the service readers and the pages are copied from server/ and web/, so the phone
// and the computer always run the same code. Only what Node itself does is swapped for app/node/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.dirname(here), out = path.join(here, 'build');
const MIN = 29, TARGET = 36;
export const SHARED = ['feed', 'look', 'defaults', 'grown', 'sources', 'ai', 'net', 'store', 'services/bluesky', 'services/collections', 'services/common', 'services/fediverse', 'services/feeds'];
const NODE = { crypto: 'crypto', zlib: 'zlib', net: 'net', path: 'path', fs: 'none', http: 'none', https: 'none', dns: 'none', stream: 'none' };
// Words that only make sense on a computer. Each has to be found, so a change over there can't slip by here.
const WORDS = {
  'server/feed.mjs': [['This computer is out of space.', 'This phone is out of space.'], ['Check this computer’s internet connection.', 'Check your internet connection.']],
  'server/net.mjs': [['only sends to servers you added in Settings', 'doesn’t send anything']],
  'server/sources.mjs': [[/ If you run a feed bridge like RSSHub.*?for that account\./, ''], [' If it’s a feed bridge you run, add it in Settings first, under Feed bridges.', '']],
  'web/feed.js': [['Options on this device', 'Options'], ['Download it</a>', 'Save to gallery</a>'], ['Download them all', 'Save them all to gallery'], ['Download all', 'Save all to gallery'], ['Try Download it.', 'Try saving it to your gallery.']],
  'web/zb.js': [['Can’t reach Zom’s Feed. Check that it’s still running on your computer.', 'Something went wrong. Close Zom’s Feed and open it again.']],
};

export function assemble(to) {
  const put = (name, text) => { const f = path.join(to, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const read = name => {
    let s = fs.readFileSync(path.join(root, name), 'utf8');
    for (const [a, b] of WORDS[name] || []) { const n = s.replace(a, () => b); if (n === s) throw new Error(`${name} doesn’t say “${a}” anymore. Update WORDS in android/build.mjs.`); s = n; }
    return s;
  };
  for (const m of SHARED) put(`core/${m}.mjs`, read(`server/${m}.mjs`).replace(/from 'node:([a-z]+)'/g, (_, n) => { if (!NODE[n]) throw new Error(`The phone has no stand-in for node:${n} (server/${m}.mjs)`); return `from '/node/${NODE[n]}.js'`; }));
  put('core/services/folder.mjs', '// Folders on a computer. Not on the phone.\nexport default [];\n');
  for (const f of ['zb.js', 'zb.css', 'feed.js', 'icon.svg']) put(`assets/${f}`, read(`web/${f}`));
  fs.cpSync(path.join(here, 'app'), to, { recursive: true });
}

function newest(dir) { return fs.readdirSync(dir).filter(n => /\d/.test(n)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]; }
function tools() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || [path.join(os.homedir(), 'Android/Sdk'), path.join(os.homedir(), 'Library/Android/sdk')].find(fs.existsSync);
  if (!sdk) throw new Error('Set ANDROID_HOME to your Android SDK folder.');
  const bt = path.join(sdk, 'build-tools', newest(path.join(sdk, 'build-tools'))), jar = path.join(sdk, 'platforms', `android-${TARGET}`, 'android.jar');
  if (!fs.existsSync(jar)) throw new Error(`Install the Android ${TARGET} platform in your SDK first.`);
  const java = n => process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', n) : n;
  return { bt: n => path.join(bt, n), jar, java, env: process.env };
}
const run = (cmd, args, more = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...more });
const list = (dir, ext) => fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, f)).filter(f => f.endsWith(ext));

// Your own key, if android/keystore.properties names one (it never goes to GitHub). Otherwise the test key
// every Android SDK makes for itself. Android only installs an update that's signed with the same key.
function key(t) {
  const own = path.join(here, 'keystore.properties');
  if (fs.existsSync(own)) {
    const p = Object.fromEntries(fs.readFileSync(own, 'utf8').split('\n').map(l => l.match(/^\s*(\w+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map(m => [m[1], m[2]]));
    return { file: path.resolve(here, p.storeFile), alias: p.keyAlias, env: { ZF_STORE: p.storePassword, ZF_KEY: p.keyPassword || p.storePassword } };
  }
  const file = path.join(os.homedir(), '.android/debug.keystore');
  if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); run(t.java('keytool'), ['-genkeypair', '-keystore', file, '-alias', 'androiddebugkey', '-storepass', 'android', '-keypass', 'android', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10950', '-dname', 'CN=Android Debug,O=Android,C=US']); }
  return { file, alias: 'androiddebugkey', env: { ZF_STORE: 'android', ZF_KEY: 'android' }, test: true };
}

export function build({ debug = false } = {}) {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, [a, b, c] = version.split('.').map(Number), code = a * 10000 + b * 100 + c;
  const t = tools(), tmp = path.join(out, 'tmp'), at = (...p) => path.join(tmp, ...p);
  fs.rmSync(tmp, { recursive: true, force: true }); for (const d of ['assets/app', 'gen', 'classes', 'dex']) fs.mkdirSync(at(d), { recursive: true });
  assemble(at('assets/app'));
  run(t.bt('aapt2'), ['compile', '--dir', path.join(here, 'res'), '-o', at('res.zip')]);
  run(t.bt('aapt2'), ['link', '-I', t.jar, '--manifest', path.join(here, 'AndroidManifest.xml'), '--java', at('gen'), '-A', at('assets'), '-o', at('app.apk'), '--min-sdk-version', `${MIN}`, '--target-sdk-version', `${TARGET}`, '--version-code', `${code}`, '--version-name', version, ...(debug ? ['--debug-mode'] : []), at('res.zip')]);
  run(t.java('javac'), ['-source', '17', '-target', '17', '-encoding', 'UTF-8', '-Xlint:-options', '-Xlint:-deprecation', '-nowarn', '-classpath', t.jar, '-d', at('classes'), ...list(path.join(here, 'src'), '.java'), ...list(at('gen'), '.java')]);
  run(t.bt('d8'), [debug ? '--debug' : '--release', '--min-api', `${MIN}`, '--lib', t.jar, '--output', at('dex'), ...list(at('classes'), '.class')]);
  // aapt2 made the package. The code goes in next to it, and jar can add a file to a zip.
  run(t.java('jar'), ['--update', '--file', at('app.apk'), '--no-manifest', '-C', at('dex'), 'classes.dex']);
  const apk = path.join(out, `zoms-feed-${version}${debug ? '-debug' : ''}.apk`), k = key(t);
  run(t.bt('zipalign'), ['-f', '4', at('app.apk'), at('aligned.apk')]);
  run(t.bt('apksigner'), ['sign', '--ks', k.file, '--ks-key-alias', k.alias, '--ks-pass', 'env:ZF_STORE', '--key-pass', 'env:ZF_KEY', '--v4-signing-enabled', 'false', '--out', apk, at('aligned.apk')], { env: { ...process.env, ...k.env } });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${path.relative(process.cwd(), apk)}  ${Math.round(fs.statSync(apk).size / 1024)} KB, version ${version}${k.test ? ', signed with this computer’s test key' : ''}`);
  return apk;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) try { build({ debug: process.argv.includes('--debug') }); } catch (e) { console.error(e.message); process.exit(1); }

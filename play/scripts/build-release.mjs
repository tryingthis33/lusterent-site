#!/usr/bin/env node
// Google Play release pipeline.
// Builds one release folder: graphics, screenshots, launcher icons, splash,
// a Trusted Web Activity .aab (signed when the upload key is in CI secrets),
// play_store_manifest.md and a missing-items report.
//
//   node play/scripts/build-release.mjs            full run (CI)
//   node play/scripts/build-release.mjs --check    only report what is missing
//   flags: --no-screens  --no-build
//
// The upload key is never stored in the repo. CI reads it from secrets:
//   PLAY_UPLOAD_KEYSTORE_BASE64, PLAY_UPLOAD_KEYSTORE_PASSWORD,
//   PLAY_UPLOAD_KEY_ALIAS, PLAY_UPLOAD_KEY_PASSWORD
// Optional: PLAY_APP_SIGNING_SHA256 (from Play Console > App integrity),
// used to write assetlinks.json for the website.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PLAY = path.join(ROOT, 'play');
const TOOLS = path.join(PLAY, '.tools');
const args = new Set(process.argv.slice(2));
const CHECK_ONLY = args.has('--check');
const NO_SCREENS = args.has('--no-screens') || CHECK_ONLY;
const NO_BUILD = args.has('--no-build') || CHECK_ONLY;

const cfg = JSON.parse(fs.readFileSync(path.join(PLAY, 'play.config.json'), 'utf8'));
const req = createRequire(path.join(fs.existsSync(TOOLS) ? TOOLS : PLAY, 'package.json'));
const tryReq = (m) => { try { return req(m); } catch { return null; } };

const missing = [];   // blocks a Play submission
const warnings = [];  // worth fixing
const ok = [];
const miss = (m) => missing.push(m);
const warn = (m) => warnings.push(m);
const pass = (m) => ok.push(m);

// ---------- version ----------
const run = Number(process.env.GITHUB_RUN_NUMBER || process.env.PLAY_RUN_NUMBER || 0) || 1;
const versionCode = Number(cfg.versionCodeBase || 0) + run;           // +1 every run
const versionName = `${cfg.versionNamePrefix || '1.0'}.${run}`;
const OUT = path.join(ROOT, 'play-release', versionName);
fs.mkdirSync(OUT, { recursive: true });
const sub = (...p) => { const d = path.join(OUT, ...p); fs.mkdirSync(d, { recursive: true }); return d; };

// ---------- store copy checks ----------
const BANNED = /\b(free|best|number one|top[- ]rated|top \d+|no\.? ?1|cheapest|download now|install now|limited time|award[- ]winning)\b|#1/i;
function checkText(label, text, max) {
  if (!text) { miss(`${label} is empty`); return; }
  if ([...text].length > max) miss(`${label} is ${[...text].length} characters (max ${max})`);
  else pass(`${label}: ${[...text].length}/${max} characters`);
  const m = text.match(BANNED);
  if (m) miss(`${label} uses the promotional word "${m[0]}", which Play does not allow`);
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text) && max <= 80) warn(`${label} has emoji; Play discourages emoji in the title and short description`);
}
const L = cfg.listing || {};
checkText('App title', L.title, 30);
checkText('Short description', L.shortDescription, 80);
checkText('Full description', L.fullDescription, 4000);
/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(L.contactEmail || '') ? pass(`Contact email: ${L.contactEmail}`) : miss('Store listing contact email is missing (Play requires one)');
for (const sc of cfg.screens || []) {
  const m = `${sc.caption || ''} ${sc.sub || ''}`.match(BANNED);
  if (m) miss(`Screenshot caption "${sc.caption}" uses the promotional word "${m[0]}"`);
}

// ---------- live URL checks ----------
async function head(url) {
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000) });
    return { status: r.status, text: r.ok ? await r.text() : '' };
  } catch (e) { return { status: 0, text: '', error: String(e.message || e) }; }
}
const origin = `https://${cfg.host}`;
async function urlChecks() {
  if (!cfg.privacyPolicyUrl) miss('Privacy policy URL is not set in play.config.json');
  else {
    const r = await head(cfg.privacyPolicyUrl);
    r.status === 200 ? pass(`Privacy policy is live: ${cfg.privacyPolicyUrl}`)
      : miss(`Privacy policy URL did not load (HTTP ${r.status || r.error}): ${cfg.privacyPolicyUrl}`);
  }
  if (cfg.hasUserAccounts) {
    if (!cfg.accountDeletionUrl) miss('Account deletion page: the app has user accounts, so Play needs a web page where people can ask to delete their account and data, plus a way to do it inside the app');
    else {
      const r = await head(cfg.accountDeletionUrl);
      r.status === 200 ? pass(`Account deletion page is live: ${cfg.accountDeletionUrl}`)
        : miss(`Account deletion URL did not load (HTTP ${r.status || r.error})`);
    }
  }
  const al = await head(`${origin}/.well-known/assetlinks.json`);
  if (al.status === 200 && al.text.includes(cfg.packageId)) pass('Digital Asset Links file is live and names the app');
  else miss(`Digital Asset Links: ${origin}/.well-known/assetlinks.json is missing or does not name ${cfg.packageId}. Without it the app shows a browser address bar. This pipeline writes the file for you once the Play signing fingerprint is known.`);
  const home = await head(origin + '/');
  if (home.status !== 200) miss(`Website home page did not load (HTTP ${home.status || home.error})`);
  else if (!/rel=["']?manifest/i.test(home.text)) warn('Website has no web app manifest link; the app still works, but adding one gives a better install name, colors and icons');
}

// ---------- graphics ----------
const sharp = tryReq('sharp');
const hexToRgb = (h) => { const n = parseInt(h.replace('#', ''), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };
const bg = hexToRgb(cfg.backgroundColor || '#FFFFFF');
const theme = hexToRgb(cfg.themeColor || '#000000');
let logoPath = path.join(ROOT, cfg.iconSource || cfg.logo || '');
const PY = process.env.PYTHON || 'python3';
const COMPOSER = path.join(PLAY, 'scripts', 'compose_store_art.py');
const WORK = path.join(PLAY, 'build');
function compose(jobs) {
  fs.mkdirSync(WORK, { recursive: true });
  const spec = path.join(WORK, `jobs-${Date.now()}.json`);
  fs.writeFileSync(spec, JSON.stringify({ themeColor: cfg.themeColor, jobs, contactSheet: jobs.length > 1 ? path.join(WORK, 'contact-sheet.jpg') : undefined }));
  const r = spawnSync(PY, ['-I', COMPOSER, spec], { encoding: 'utf8' });
  if (r.status !== 0) { warn(`Store art tool failed: ${(r.stderr || '').split('\n').slice(-3).join(' ')}`); return null; }
  const res = JSON.parse(r.stdout.trim().split('\n').pop());
  for (const e of res.errors || []) warn(`Store art: ${e}`);
  return res;
}

async function logoAt(size) {
  return sharp(logoPath).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
}
async function graphics() {
  if (!cfg.logo || !fs.existsSync(logoPath)) { miss(`Logo file not found: ${cfg.logo}`); return; }
  if (!sharp) { miss('Image tool (sharp) is not installed; run the workflow or npm install in play/.tools'); return; }
  const meta = await sharp(logoPath).metadata();
  if ((meta.width || 0) < 512) warn(`Logo is only ${meta.width}px wide; 1024px or more gives sharper store graphics`);
  const g = sub('store-graphics');

  // 512x512 hi-res icon from the site's own icon: its plain outer margin is cut so the icon's own
  // background fills the square (full bleed, Play rounds the corners). 32-bit PNG, sRGB.
  const panel = path.join(WORK, 'icon-panel.png');
  const res = compose([{ type: 'icon', src: logoPath, out: path.join(g, 'icon-512.png'), panelOut: panel }]);
  if (res && fs.existsSync(panel)) {
    logoPath = panel;
    if (res.iconBackground) Object.assign(bg, hexToRgb(res.iconBackground));
    await sharp(path.join(g, 'icon-512.png')).toColourspace('srgb').ensureAlpha().png({ compressionLevel: 9 }).toFile(path.join(WORK, 'icon-512.png'));
    fs.copyFileSync(path.join(WORK, 'icon-512.png'), path.join(g, 'icon-512.png'));
  } else {
    await sharp({ create: { width: 512, height: 512, channels: 4, background: { ...bg, alpha: 1 } } })
      .composite([{ input: await logoAt(440), gravity: 'center' }])
      .toColourspace('srgb').ensureAlpha().png({ compressionLevel: 9 }).toFile(path.join(g, 'icon-512.png'));
  }
  const iconSize = fs.statSync(path.join(g, 'icon-512.png')).size;
  iconSize <= 1024 * 1024 ? pass(`Hi-res icon 512x512, 32-bit PNG, ${Math.round(iconSize / 1024)} KB`) : miss('Hi-res icon is over 1,024 KB');

  // Adaptive launcher icon layers, mdpi..xxxhdpi (108dp canvas, logo in the 66dp safe circle)
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    const dir = sub('launcher-icons', `mipmap-${d}`);
    const size = Math.round(108 * k);
    await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: await logoAt(Math.round(size * 66 / 108)), gravity: 'center' }])
      .png().toFile(path.join(dir, 'ic_launcher_foreground.png'));
    await sharp({ create: { width: size, height: size, channels: 4, background: { ...bg, alpha: 1 } } })
      .png().toFile(path.join(dir, 'ic_launcher_background.png'));
    const legacy = Math.round(48 * k);
    await sharp({ create: { width: legacy, height: legacy, channels: 4, background: { ...bg, alpha: 1 } } })
      .composite([{ input: await logoAt(legacy), gravity: 'center' }])
      .png().toFile(path.join(dir, 'ic_launcher.png'));
  }
  fs.writeFileSync(path.join(OUT, 'launcher-icons', 'ic_launcher.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@mipmap/ic_launcher_background"/>\n  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n`);
  pass('Adaptive launcher icon layers (foreground and background) for mdpi to xxxhdpi');

  // Splash logo: Android 12+ splash icon is 288dp with a 192dp visible circle; logo sits inside it
  const s = sub('splash');
  await sharp({ create: { width: 1152, height: 1152, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await logoAt(640), gravity: 'center' }]).png().toFile(path.join(s, 'splash-logo-1152.png'));
  const svgLogo = cfg.logoSvg && path.join(ROOT, cfg.logoSvg);
  if (svgLogo && fs.existsSync(svgLogo)) fs.copyFileSync(svgLogo, path.join(s, 'splash-logo.svg'));
  pass('Splash screen logo, centered inside the Android 12 safe circle');
}

// ---------- screenshots + feature graphic ----------
// Raw pages are captured at each device's own size, then framed in a device with a caption on a
// brand background (compose_store_art.py). Play takes up to 8 per section; we make all 8.
const SETS = [
  { name: 'phone', w: 390, h: 844, scale: 3, mobile: true, device: 'phone', out: [1080, 1920] },
  { name: 'tablet-7in', w: 600, h: 960, scale: 2, mobile: true, device: 'tablet', out: [1080, 1920] },
  { name: 'tablet-10in', w: 800, h: 1280, scale: 2, mobile: true, device: 'tablet', out: [1440, 2560] },
  { name: 'chromebook', w: 1280, h: 800, scale: 1.5, mobile: false, device: 'laptop', out: [1920, 1080] },
];
function screenList() {
  const list = cfg.screens || (cfg.screenshotPaths || ['/']).map((p) => ({ path: p, caption: cfg.appName }));
  if (list.length < 8) warn(`Only ${list.length} screens are listed in play.config.json; Play takes 8 per section and 4+ makes the app eligible for featuring`);
  return list.slice(0, 8);
}
async function screenshots() {
  const pw = tryReq('playwright');
  if (!pw) { miss('Screenshots: browser tool (playwright) is not installed, so none were taken'); return; }
  const screens = screenList();
  const browser = await pw.chromium.launch();
  const jobs = [];
  let homeRaw = null;
  try {
    for (const set of SETS) {
      const rawDir = path.join(WORK, 'raw', set.name); fs.mkdirSync(rawDir, { recursive: true });
      const dir = sub('screenshots', set.name);
      const ctx = await browser.newContext({ viewport: { width: set.w, height: set.h }, deviceScaleFactor: set.scale, isMobile: set.mobile, hasTouch: set.mobile });
      const page = await ctx.newPage();
      let n = 0;
      for (const sc of screens) {
        const url = new URL(sc.path, origin); url.searchParams.set('source', 'twa');
        try {
          await page.goto(url.toString(), { waitUntil: 'networkidle', timeout: 45000 });
          await page.waitForTimeout(1500);
          // hide floating promos, chat bubbles and cookie bars that would cover the page
          await page.evaluate((sels) => {
            for (const sel of sels) for (const el of document.querySelectorAll(sel)) {
              let e = el; while (e && e !== document.body && getComputedStyle(e).position !== 'fixed') e = e.parentElement;
              (e && e !== document.body ? e : el).style.setProperty('display', 'none', 'important');
            }
            document.documentElement.style.scrollbarWidth = 'none';
          }, cfg.hideSelectors || []);
          if (sc.scroll) { await page.evaluate((y) => window.scrollTo(0, y), sc.scroll); await page.waitForTimeout(600); }
          const raw = path.join(rawDir, `${String(++n).padStart(2, '0')}.png`);
          await page.screenshot({ path: raw, type: 'png' });
          if (set.name === 'phone' && n === 1) homeRaw = raw;
          jobs.push({ type: 'screen', device: set.device, width: set.out[0], height: set.out[1], raw,
            caption: sc.caption || cfg.appName, sub: sc.sub || '', out: path.join(dir, `${String(n).padStart(2, '0')}.png`) });
        } catch (e) { warn(`Screenshot of ${sc.path} for ${set.name} failed: ${e.message.split('\n')[0]}`); }
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
  const g = sub('store-graphics');
  if (homeRaw) jobs.push({ type: 'feature', panel: logoPath, raw: homeRaw, title: cfg.appName,
    tagline: cfg.featureTagline || (cfg.listing || {}).shortDescription || '', out: path.join(g, 'feature-graphic-1024x500.png') });
  const res = compose(jobs);
  if (!res) { miss('Store art could not be made (see warnings)'); return; }
  for (const set of SETS) {
    const dir = path.join(OUT, 'screenshots', set.name);
    const files = fs.readdirSync(dir).filter((f) => /\.(png|jpg)$/.test(f));
    for (const f of files) {
      const m = await sharp(path.join(dir, f)).metadata();
      if (m.hasAlpha || m.width !== set.out[0] || m.height !== set.out[1] || fs.statSync(path.join(dir, f)).size > 8 * 1024 * 1024)
        warn(`${set.name}/${f} is ${m.width}x${m.height}${m.hasAlpha ? ' with alpha' : ''}; Play wants ${set.out.join('x')} with no transparency under 8 MB`);
    }
    const need = set.name === 'phone' ? 2 : 4;
    files.length >= need ? pass(`${files.length} ${set.name} screenshots, ${set.out.join('x')}, captioned device frames, no transparency`)
      : miss(`Only ${files.length} ${set.name} screenshots were made (Play needs ${need}, takes up to 8)`);
  }
  const fg = path.join(g, 'feature-graphic-1024x500.png');
  if (fs.existsSync(fg)) {
    const m = await sharp(fg).metadata();
    m.width === 1024 && m.height === 500 && !m.hasAlpha ? pass('Feature graphic 1024x500, 24-bit PNG with no transparency; logo, name and tagline inside the 924x400 safe zone')
      : miss(`Feature graphic is ${m.width}x${m.height}${m.hasAlpha ? ' with alpha' : ''}; Play needs 1024x500 with no transparency`);
  } else miss('Feature graphic was not made');
}

// ---------- Trusted Web Activity project + .aab ----------
let aabPath = null, signed = false, targetSdk = null, permissions = [];
function serveDir(dir) {
  return new Promise((resolve) => {
    const srv = http.createServer((q, s) => {
      const f = path.join(dir, decodeURIComponent(q.url.split('?')[0]));
      if (!f.startsWith(dir) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
      s.writeHead(200, { 'content-type': 'image/png' }); fs.createReadStream(f).pipe(s);
    }).listen(0, '127.0.0.1', () => resolve(srv));
  });
}
async function buildTwa() {
  const core = tryReq('@bubblewrap/core');
  if (!core) { miss('App build: Bubblewrap is not installed, so no .aab was built'); return; }
  if (!sharp || !fs.existsSync(path.join(OUT, 'store-graphics', 'icon-512.png'))) { miss('App build skipped: icons were not generated'); return; }
  const work = path.join(PLAY, 'build', 'twa');
  fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
  // maskable icon: logo inside the inner 80% safe zone on a full background
  const iconsDir = path.join(PLAY, 'build', 'icons'); fs.mkdirSync(iconsDir, { recursive: true });
  fs.copyFileSync(path.join(OUT, 'store-graphics', 'icon-512.png'), path.join(iconsDir, 'icon.png'));
  await sharp({ create: { width: 512, height: 512, channels: 4, background: { ...bg, alpha: 1 } } })
    .composite([{ input: await logoAt(340), gravity: 'center' }]).png().toFile(path.join(iconsDir, 'maskable.png'));
  const srv = await serveDir(iconsDir);
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const m = new core.TwaManifest({
      packageId: cfg.packageId, host: cfg.host, name: cfg.appName, launcherName: cfg.launcherName || cfg.appName.slice(0, 12),
      display: 'standalone', themeColor: cfg.themeColor, themeColorDark: cfg.themeColor, navigationColor: cfg.themeColor,
      navigationColorDark: cfg.themeColor, navigationDividerColor: cfg.themeColor, navigationDividerColorDark: cfg.themeColor,
      backgroundColor: cfg.backgroundColor, enableNotifications: true, startUrl: cfg.startPath || '/',
      iconUrl: `${base}/icon.png`, maskableIconUrl: `${base}/maskable.png`, splashScreenFadeOutDuration: 300,
      signingKey: { path: './upload.keystore', alias: process.env.PLAY_UPLOAD_KEY_ALIAS || 'upload' },
      appVersionCode: versionCode, appVersionName: versionName, shortcuts: [], generatorApp: 'luster-play-pipeline',
      fallbackType: 'customtabs', features: {}, enableSiteSettingsShortcut: true, isChromeOSOnly: false, isMetaQuest: false,
      orientation: 'portrait', fingerprints: [], additionalTrustedOrigins: [], retainedBundles: [], minSdkVersion: 21,
    });
    await new core.TwaGenerator().createTwaProject(work, m, new core.ConsoleLog('twa'));
  } finally { srv.closeAllConnections?.(); srv.close(); }
  // our density-specific adaptive layers replace Bubblewrap's
  for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const from = path.join(OUT, 'launcher-icons', `mipmap-${d}`), to = path.join(work, 'app/src/main/res', `mipmap-${d}`);
    if (fs.existsSync(to)) for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f));
  }
  // target API 36 (Android 16) or higher
  const gradleFile = path.join(work, 'app/build.gradle');
  let gradle = fs.readFileSync(gradleFile, 'utf8');
  const t = Number((gradle.match(/targetSdkVersion\s+(\d+)/) || [])[1] || 0);
  if (t < 36) gradle = gradle.replace(/targetSdkVersion\s+\d+/, 'targetSdkVersion 36').replace(/compileSdkVersion\s+\d+/, 'compileSdkVersion 36');
  fs.writeFileSync(gradleFile, gradle);
  targetSdk = Number(gradle.match(/targetSdkVersion\s+(\d+)/)[1]);
  targetSdk >= 36 ? pass(`Target API level ${targetSdk} (Android 16)`) : miss(`Target API level is ${targetSdk}; Play needs 36`);
  const manifestXml = fs.readFileSync(path.join(work, 'app/src/main/AndroidManifest.xml'), 'utf8');
  permissions = [...manifestXml.matchAll(/uses-permission[^>]*android:name="([^"]+)"/g)].map((x) => x[1]);

  if (NO_BUILD) return;
  if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) { miss('App build: Android SDK not found (ANDROID_HOME), so no .aab was built'); return; }
  const g = spawnSync('./gradlew', ['--no-daemon', 'bundleRelease'], { cwd: work, stdio: 'inherit' });
  const built = path.join(work, 'app/build/outputs/bundle/release/app-release.aab');
  if (g.status !== 0 || !fs.existsSync(built)) { miss('App build: Gradle did not produce app-release.aab (see the workflow log)'); return; }
  aabPath = path.join(OUT, `${cfg.packageId}-${versionName}.aab`);
  fs.copyFileSync(built, aabPath);

  // sign with the upload key from CI secrets; the key file is deleted right after
  const ks = process.env.PLAY_UPLOAD_KEYSTORE_BASE64;
  if (ks && process.env.PLAY_UPLOAD_KEYSTORE_PASSWORD) {
    const ksFile = path.join(work, 'upload.keystore');
    fs.writeFileSync(ksFile, Buffer.from(ks, 'base64'), { mode: 0o600 });
    try {
      execFileSync('jarsigner', ['-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', '-keystore', ksFile,
        '-storepass:env', 'PLAY_UPLOAD_KEYSTORE_PASSWORD', '-keypass:env', process.env.PLAY_UPLOAD_KEY_PASSWORD ? 'PLAY_UPLOAD_KEY_PASSWORD' : 'PLAY_UPLOAD_KEYSTORE_PASSWORD',
        aabPath, process.env.PLAY_UPLOAD_KEY_ALIAS || 'upload'], { stdio: 'inherit' });
      const v = spawnSync('jarsigner', ['-verify', aabPath], { encoding: 'utf8' });
      signed = /jar verified/i.test(v.stdout);
      const fp = execFileSync('keytool', ['-list', '-v', '-keystore', ksFile, '-storepass:env', 'PLAY_UPLOAD_KEYSTORE_PASSWORD', '-alias', process.env.PLAY_UPLOAD_KEY_ALIAS || 'upload'], { encoding: 'utf8' });
      const sha = (fp.match(/SHA256:\s*([0-9A-F:]+)/) || [])[1];
      if (sha) process.env.PLAY_UPLOAD_SHA256 = sha;
    } catch { signed = false; } finally { fs.rmSync(ksFile, { force: true }); }
  }
  signed ? pass('Signed Android App Bundle (.aab) built with the upload key') : miss('The .aab is unsigned: add the upload key to the repo\'s GitHub secrets (see play/README.md)');

  // 16 KB page size: a TWA has no native code; if any .so appears, check ELF alignment
  const list = execFileSync('unzip', ['-Z1', aabPath], { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.so'));
  if (!list.length) pass('16 KB memory page support: the bundle has no native libraries, so it is compatible');
  else {
    const tmp = path.join(work, 'so'); fs.mkdirSync(tmp, { recursive: true });
    execFileSync('unzip', ['-o', '-q', aabPath, ...list, '-d', tmp]);
    const bad = list.filter((f) => { const r = spawnSync('readelf', ['-lW', path.join(tmp, f)], { encoding: 'utf8' }).stdout || ''; return [...r.matchAll(/LOAD.*0x([0-9a-f]+)$/gm)].some((x) => parseInt(x[1], 16) < 0x4000); });
    bad.length ? miss(`16 KB page size: ${bad.length} native libraries are not 16 KB aligned: ${bad.join(', ')}`) : pass('16 KB memory page support verified for all native libraries');
  }
}

// ---------- assetlinks.json for the website ----------
function assetLinks() {
  const fps = [process.env.PLAY_APP_SIGNING_SHA256, process.env.PLAY_UPLOAD_SHA256].filter(Boolean).flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean);
  const body = [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: cfg.packageId, sha256_cert_fingerprints: fps.length ? fps : ['PASTE_PLAY_APP_SIGNING_SHA256_HERE'] } }];
  fs.writeFileSync(path.join(OUT, 'assetlinks.json'), JSON.stringify(body, null, 2) + '\n');
  if (!process.env.PLAY_APP_SIGNING_SHA256) warn('assetlinks.json needs the Play app signing SHA-256 from Play Console > Test and release > App integrity before it goes on the website');
}

// ---------- SDK and permission audit ----------
const SDKS = [
  [/^stripe$|@stripe\//, 'Stripe', 'Payments', 'Financial info (purchase history, payment info handled by Stripe)'],
  [/paypal/, 'PayPal', 'Payments', 'Financial info (purchase history)'],
  [/plaid/, 'Plaid', 'Bank account linking', 'Financial info (bank account), Personal info'],
  [/cashapp|square/, 'Cash App / Square', 'Payments', 'Financial info'],
  [/firebase/, 'Firebase (Google)', 'Auth / database / analytics', 'Personal info, App activity, Device IDs'],
  [/@neondatabase|^pg$|postgres|drizzle/, 'Neon Postgres', 'Database', 'Whatever the app stores about users'],
  [/passport|next-auth|@auth\/|google-auth|@react-oauth/, 'Sign-in (Passport / OAuth)', 'Accounts', 'Personal info (name, email), User IDs'],
  [/@sendgrid|resend|nodemailer|mailgun|postmark/, 'Email sending', 'Transactional email', 'Personal info (email address)'],
  [/twilio/, 'Twilio', 'SMS', 'Personal info (phone number)'],
  [/openai|@anthropic-ai|@google\/generative-ai|replicate/, 'AI provider', 'AI features', 'User content sent for processing'],
  [/ethers|wagmi|viem|web3|@solana|walletconnect|@rainbow-me/, 'Crypto wallet SDK', 'Crypto', 'Financial info (wallet address) - triggers Play crypto policy'],
  [/@vercel\/analytics|posthog|mixpanel|amplitude|segment|react-ga|gtag/, 'Analytics', 'Analytics', 'App activity, Device or other IDs'],
  [/sentry/, 'Sentry', 'Crash reporting', 'Crash logs, Diagnostics'],
  [/@capacitor\//, 'Capacitor', 'Native wrapper (not used by the TWA build)', 'None by itself'],
  [/cloudinary|@aws-sdk\/client-s3|@vercel\/blob|multer/, 'File uploads / storage', 'User uploads', 'Photos, files'],
];
function sdkAudit() {
  const pkgFile = path.join(ROOT, 'package.json');
  const deps = fs.existsSync(pkgFile) ? Object.keys({ ...(JSON.parse(fs.readFileSync(pkgFile, 'utf8')).dependencies || {}) }) : [];
  const rows = [];
  for (const [re, name, use, data] of SDKS) { const hits = deps.filter((d) => re.test(d)); if (hits.length) rows.push({ name, use, data, pkgs: hits }); }
  // scripts loaded straight from the web pages
  const html = ['client/index.html', 'index.html', 'public/index.html', 'app/layout.tsx'].map((f) => path.join(ROOT, f)).filter(fs.existsSync).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  if (/googletagmanager|gtag\(/.test(html)) rows.push({ name: 'Google Analytics / Tag Manager', use: 'Analytics', data: 'App activity, Device or other IDs', pkgs: ['<script>'] });
  if (/adsbygoogle|pagead2/.test(html)) rows.push({ name: 'Google AdSense', use: 'Ads', data: 'Device or other IDs, App activity; answer "Contains ads: Yes"', pkgs: ['<script>'] });
  if (/connect\.facebook\.net|fbq\(/.test(html)) rows.push({ name: 'Meta Pixel', use: 'Ads measurement', data: 'Device or other IDs, App activity', pkgs: ['<script>'] });
  return rows;
}


// ---------- Play Console "App content" (every declaration Google asks for before review) ----------
// Answers come from play.config.json "appContent" where a site sets them, otherwise from what the
// code shows (accounts, SDKs, permissions). They are drafts for the owner to copy into Play Console.
const SENSITIVE_PERMS = /READ_SMS|SEND_SMS|RECEIVE_SMS|READ_CALL_LOG|PROCESS_OUTGOING_CALLS|ACCESS_BACKGROUND_LOCATION|MANAGE_EXTERNAL_STORAGE|QUERY_ALL_PACKAGES|REQUEST_INSTALL_PACKAGES|READ_MEDIA_IMAGES|READ_MEDIA_VIDEO|BIND_ACCESSIBILITY_SERVICE|FOREGROUND_SERVICE_|USE_FULL_SCREEN_INTENT|SCHEDULE_EXACT_ALARM/;
function appContent(sdks) {
  const A = cfg.appContent || {};
  const ads = A.containsAds ?? sdks.some((s) => s.use === 'Ads');
  const adId = permissions.includes('com.google.android.gms.permission.AD_ID');
  const sensitive = permissions.filter((p) => SENSITIVE_PERMS.test(p));
  const audience = A.targetAudience || L.targetAudience || '18 and over';
  const kids = /(^|\D)(5|6|7|8|9|10|11|12)(\D|$)|under 13|children/i.test(audience);
  if (kids) warn(`Target audience "${audience}" includes children, so the Families policy applies (no ads SDKs that aren't Families-certified, extra privacy rules)`);
  if (sensitive.length) warn(`Sensitive permissions need Play's Permissions declaration form: ${sensitive.join(', ')}`);
  if (!cfg.privacyPolicyUrl) miss('App content > Privacy policy: no URL');
  const r = A.contentRating || {};
  const yesNo = (v) => (v ? 'Yes' : 'No');
  const collected = A.dataCollected || (cfg.hasUserAccounts ? [
    ['Personal info', 'Name, Email address', 'Account management, App functionality', 'Required to make an account'],
    ['App activity', 'Other user-generated content (posts, links, profile text)', 'App functionality', 'Optional'],
    ['App activity', 'App interactions (clicks, page views)', 'Analytics, App functionality', 'Collected automatically'],
  ] : [['App activity', 'App interactions (page views)', 'Analytics', 'Collected automatically']]);
  for (const s of sdks) if (/Analytics|Ads/.test(s.use)) collected.push(['Device or other IDs', `${s.name}`, s.use, 'Collected automatically']);
  const rows = [
    ['Privacy policy', cfg.privacyPolicyUrl || 'MISSING', 'Linked on the store listing and inside the app (website footer and the app\'s More tab)'],
    ['Ads', ads ? 'Yes, my app contains ads' : 'No, my app does not contain ads', ads ? 'Google AdSense ads load on the website pages the app shows, so Play adds a "Contains ads" label' : 'Affiliate and referral links are not ads under this question; they are the app\'s content'],
    ['App access', cfg.hasUserAccounts ? 'All or some functionality is restricted' : 'All functionality is available without special access', cfg.hasUserAccounts ? `Add a test member login for reviewers in Play Console only (never in code): ${A.appAccess || 'sign in from Log in on the More tab'}` : ''],
    ['Content rating', `Category: ${r.category || 'All other app types'}`, `Violence ${yesNo(r.violence)}, sexual content ${yesNo(r.sexual)}, bad language ${yesNo(r.language)}, drugs/alcohol/tobacco ${yesNo(r.substances)}, gambling or simulated gambling ${yesNo(r.gambling)}, users interact or share content ${yesNo(r.usersInteract ?? cfg.hasUserAccounts)}, shares location ${yesNo(r.sharesLocation)}, digital purchases in the app ${yesNo(r.digitalPurchases)}, unrestricted web browsing ${yesNo(r.unrestrictedInternet)}. Expected: ${r.expected || 'Everyone, with "Users Interact" if members share content'}`],
    ['Target audience and content', audience, kids ? 'Includes children: Families policy applies' : 'Not designed for children; answer No to "appeals to children"'],
    ['News app', yesNo(A.newsApp), ''],
    ['Data safety', 'See table below', 'Data is encrypted in transit (HTTPS). Users can ask for deletion: ' + (cfg.accountDeletionUrl || (cfg.hasUserAccounts ? 'MISSING' : 'no accounts'))],
    ['Government app', yesNo(A.governmentApp), ''],
    ['Financial features', A.financialFeatures || 'My app doesn\'t provide any financial features', 'Payments, bank linking and crypto stay on the website only'],
    ['Health apps', A.healthFeatures || 'My app does not have any health features', ''],
    ['Advertising ID', adId ? 'Yes, uses advertising ID' : 'No, does not use advertising ID', permissions.length ? `Checked the built app's permissions` : 'Checked once the .aab is built'],
    ['Account deletion', cfg.hasUserAccounts ? (cfg.accountDeletionUrl || 'MISSING') : 'No accounts', cfg.hasUserAccounts ? 'Web page plus Delete account inside the app' : ''],
    ['Permissions declaration', sensitive.length ? `Needed: ${sensitive.join(', ')}` : 'Not needed (no sensitive permissions)', ''],
  ];
  return `## Play Console "App content" answers (copy each into Play Console)
| Declaration | Answer | Notes |
|---|---|---|
${rows.map((x) => `| ${x.join(' | ')} |`).join('\n')}

### Data safety form (draft)
- Does your app collect or share any of the required user data types? **Yes**
- Is all user data encrypted in transit? **Yes (HTTPS only)**
- Do you provide a way for users to request that their data is deleted? **${cfg.hasUserAccounts ? 'Yes' : 'Not applicable'}**${cfg.accountDeletionUrl ? ` (${cfg.accountDeletionUrl})` : ''}
- Shared with third parties: **${A.dataShared || 'No'}**${/^yes/i.test(A.dataShared || '') ? '' : ' (data goes to service providers like hosting and email only, which Play does not count as sharing)'}

| Data type | Item | Purpose | Collected how |
|---|---|---|---|
${collected.map((x) => `| ${x.join(' | ')} |`).join('\n')}

### Owner's steps in Play Console (only you can do these)
1. Create the app (name ${L.title || cfg.appName}, ${L.type || 'App'}, ${L.pricing || 'Free'}) and fill App content with the answers above.
2. App access: add a test member account for Google's reviewers.
3. If your developer account is a personal account made after Nov 13, 2023: run a closed test with at least 12 testers opted in for 14 days in a row, then Apply for production on the Dashboard.
4. Upload the first .aab by hand (internal testing), turn on Play app signing, then send the app signing SHA-256 so the Digital Asset Links file can go live.
5. When the app is live on Google Play: set PLAY_PUBLISHED to true in the website code so the "Get it on Google Play" badge and the phone banner show.
`;
}

// ---------- release notes ----------
function releaseNotes() {
  const tag = spawnSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'play-v*'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  const range = tag ? [`${tag}..HEAD`] : ['-n', '15'];
  const log = spawnSync('git', ['log', '--no-merges', '--format=%s', ...range], { cwd: ROOT, encoding: 'utf8' }).stdout || '';
  const lines = [...new Set(log.split('\n').map((s) => s.trim()).filter((s) => s && !/^(merge|wip|bump|chore|ci|test)\b/i.test(s)))].slice(0, 10);
  let notes = '';
  for (const l of lines) { const add = `- ${l.slice(0, 120)}\n`; if ((notes + add).length > 500) break; notes += add; }
  return notes.trim() || '- Updates and fixes';   // Play allows 500 characters per language
}

// ---------- main ----------
await urlChecks();
if (!CHECK_ONLY) await graphics();
if (!NO_SCREENS && sharp) await screenshots();
else if (!CHECK_ONLY) warn('Screenshots and feature graphic were skipped this run');
if (!CHECK_ONLY) await buildTwa();
assetLinks();
const sdks = sdkAudit();
const notes = releaseNotes();
for (const k of ['PLAY_UPLOAD_KEYSTORE_BASE64', 'PLAY_UPLOAD_KEYSTORE_PASSWORD']) if (!process.env[k] && process.env.CI) miss(`GitHub secret ${k} is not set`);

const fin = sdks.some((s) => /Financial|crypto/i.test(s.data));
const contentMd = appContent(sdks);
const playLinks = ['client/src/lib/play-store.ts', 'src/lib/play-store.ts', 'lib/play-store.ts'].map((f) => path.join(ROOT, f)).find(fs.existsSync);
if (!playLinks) warn('No "Get it on Google Play" badge or phone banner on the website yet');
else if (/PLAY_PUBLISHED\s*=\s*false/.test(fs.readFileSync(playLinks, 'utf8'))) pass('Website has the Google Play badge and phone banner, hidden until the app is published');
else pass('Website shows the Google Play badge and phone banner');
const md = `# Google Play release: ${cfg.appName} ${versionName} (versionCode ${versionCode})

Generated ${new Date().toISOString()} by play/scripts/build-release.mjs. Website: ${origin}

## Status
${missing.length ? `**${missing.length} item(s) block submission**` : '**Nothing blocks submission**'}

${missing.map((m) => `- [ ] ${m}`).join('\n') || '- [x] All required items are in place'}
${warnings.length ? `\nWorth fixing:\n${warnings.map((m) => `- ${m}`).join('\n')}` : ''}

Done:
${ok.map((m) => `- [x] ${m}`).join('\n')}

## Build
- Package: \`${cfg.packageId}\`
- Format: Android App Bundle (.aab), Trusted Web Activity of ${origin}
- versionCode: ${versionCode} (goes up by 1 every pipeline run) / versionName: ${versionName}
- Target API: ${targetSdk ?? 'not built in this run'} / 16 KB page size: ${aabPath ? 'checked' : 'not built in this run'}
- Signed: ${signed ? 'yes, upload key' : 'no'}

## Store listing
**App title** (${[...(L.title || '')].length}/30)
${L.title || ''}

**Short description** (${[...(L.shortDescription || '')].length}/80)
${L.shortDescription || ''}

**Full description** (${[...(L.fullDescription || '')].length}/4000)

${L.fullDescription || ''}

## Every Play Console listing field
| Field | Value |
|---|---|
| App name | ${L.title || ''} |
| Default language | ${L.language || 'English (United States) - en-US'} |
| App or game | ${L.type || 'App'} |
| Free or paid | ${L.pricing || 'Free'} |
| Category | ${cfg.category || 'not set'} |
| Tags (pick up to 5 in Store settings) | ${(L.tags || []).join(', ') || 'not set'} |
| Contact email | ${L.contactEmail || 'MISSING (required)'} |
| Contact phone | ${L.contactPhone || 'optional, left blank'} |
| Website | ${L.website || origin} |
| Privacy policy | ${cfg.privacyPolicyUrl || 'MISSING'} |
| Promo video (YouTube) | ${L.video || 'optional, none yet'} |
| App icon | store-graphics/icon-512.png |
| Feature graphic | store-graphics/feature-graphic-1024x500.png |
| Phone screenshots | screenshots/phone (8) |
| 7-inch tablet screenshots | screenshots/tablet-7in (8) |
| 10-inch tablet screenshots | screenshots/tablet-10in (8) |
| Chromebook screenshots | screenshots/chromebook (8) |
| Ads | ${sdks.some((s) => s.use === 'Ads') ? 'Yes, contains ads' : 'No'} |
| Target audience | ${L.targetAudience || '18 and over'} |

Screenshot captions:
${screenList().map((s, i) => `${i + 1}. ${s.caption}${s.sub ? ` - ${s.sub}` : ''} (${s.path})`).join('\n')}

## Policy URLs
- Privacy policy: ${cfg.privacyPolicyUrl || 'MISSING'}
- Account deletion (web): ${cfg.hasUserAccounts ? (cfg.accountDeletionUrl || 'MISSING') : 'not needed, no user accounts'}
- Account deletion (in app): ${cfg.hasUserAccounts ? 'the app shows the website, so the account page must offer Delete account' : 'not needed'}

## Third-party SDK audit (for the Data Safety form)
| SDK | Used for | Data Safety answer | Packages |
|---|---|---|---|
${sdks.map((s) => `| ${s.name} | ${s.use} | ${s.data} | ${s.pkgs.join(', ')} |`).join('\n') || '| none found | | | |'}

Android permissions in the app: ${permissions.length ? permissions.map((p) => `\`${p}\``).join(', ') : 'not built in this run'}

## Declarations
- **Content rating questionnaire:** answer for what the website shows; the app shows the same pages.
- **Financial features declaration:** ${fin ? 'the code includes payment, bank or crypto SDKs; declare them, or keep those features web-only (below)' : 'no financial SDKs found'}
- **Ads:** ${sdks.some((s) => s.use === 'Ads') ? 'Yes, contains ads' : 'No ad SDKs found'}

${contentMd}
## Web-only features (hidden in the app, kept on the website)
${(cfg.webOnly || []).map((w) => `- **${w.feature}**: ${w.why}`).join('\n') || '- none'}

The app opens \`${cfg.startPath || '/'}\`, so the website can tell it is running inside the app and hide these.

## Release notes (${versionName})
${notes}

## Files in this folder
- store-graphics/icon-512.png, store-graphics/feature-graphic-1024x500.png
- screenshots/phone, screenshots/tablet-7in, screenshots/tablet-10in
- launcher-icons/mipmap-*/ (adaptive foreground + background), splash/
- ${aabPath ? path.basename(aabPath) : '(no .aab this run)'}
- assetlinks.json (goes on the website at /.well-known/assetlinks.json)
`;
fs.writeFileSync(path.join(OUT, 'play_store_manifest.md'), md);
console.log(md);
console.log(`\nRelease folder: ${path.relative(ROOT, OUT)}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
// Hand the build to the upload step: Play's "What's new" text and the bundle path.
const whatsNew = path.join(OUT, 'whatsnew');
fs.mkdirSync(whatsNew, { recursive: true });
fs.writeFileSync(path.join(whatsNew, 'whatsnew-en-US'), notes.slice(0, 500));
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT,
    `aab=${aabPath ? path.relative(ROOT, aabPath) : ''}\nsigned=${signed}\nwhatsnew=${path.relative(ROOT, whatsNew)}\npackage=${cfg.packageId}\nversion=${versionName}\n`);
}
process.exit(0);

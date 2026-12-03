import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  accessSync, chmodSync, closeSync, constants, cpSync, existsSync, lstatSync, mkdirSync,
  mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync,
  renameSync, rmdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const product = '材料脱敏助手';
export const MACOS_BUNDLE_NAME = product + '.app';
export const MACOS_BUNDLE_ID = 'com.caseredactor.legal-desensitizer';
const root = fileURLToPath(new URL('../..', import.meta.url));
const app = 'Contents/Resources/app';
const iconPng = 'desktop/assets/app-icon.png';
const windowIcons = [iconPng, 'desktop/assets/app-icon.ico'];
const bundleIcon = 'Contents/Resources/AppIcon.icns';
const sips = '/usr/bin/sips';
const iconutil = '/usr/bin/iconutil';
const electron = 'Contents/Frameworks/Electron.app';
const manifestPath = 'Contents/Resources/macos-manifest.json';
const outerLauncher = 'Contents/MacOS/' + product;
const signatureDir = 'Contents/_CodeSignature';
const receipt = '.runtime/paddleocr-cpu/macos-runtime.json';
const modelRoot = '.runtime/paddleocr-cpu';
const lockPath = 'references/paddle/runtime-lock.json';
const notices = 'references/licenses/THIRD-PARTY-NOTICES.md';
const helpers = ['PathBroker', 'SidecarHost', 'MineruHost', 'SecretPrompt'];
const models = ['PP-OCRv6_small_det', 'PP-OCRv6_small_rec', 'PP-LCNet_x1_0_textline_ori'];
const arches = ['arm64', 'x86_64', 'universal'];
const archDefault = process.arch === 'arm64' ? 'arm64' : 'x86_64';

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

export function renderInfoPlist({ appVersion, arch, displayName = product, hasIcon = false, run9 = false }) {
  requireThat(typeof appVersion === 'string' && /^\d+(?:\.\d+){0,2}$/u.test(appVersion),
    'The macOS bundle version requires one to three numeric components');
  requireThat(arches.includes(arch), 'Unsupported macOS architecture');
  requireThat(/^\p{Script=Han}+$/u.test(displayName), 'Invalid bundle display name');
  const copyright = run9 ? '' : '  <key>NSHumanReadableCopyright</key><string>© 金桥百信（深圳）律师事务所 李金海</string>\n';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleName</key><string>${displayName}</string>
  <key>CFBundleDisplayName</key><string>${displayName}</string>
  <key>CFBundleIdentifier</key><string>${MACOS_BUNDLE_ID}</string>
  <key>CFBundleVersion</key><string>${appVersion}</string>
  <key>CFBundleShortVersionString</key><string>${appVersion}</string>
  <key>CFBundleExecutable</key><string>${displayName}</string>
${hasIcon ? '  <key>CFBundleIconFile</key><string>AppIcon</string>\n' : ''}  <key>LSMinimumSystemVersion</key><string>13.0</string>
${copyright}  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><false/></dict>
  <key>CaseRedactorArchitecture</key><string>${arch}</string>
</dict>
</plist>
`;
}

function write(rootDir, path, data, executable = false) {
  const name = join(rootDir, path);
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, data, { flag: 'wx' });
  if (executable) chmodSync(name, 0o755);
}

function jsonFile(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function selectInputs(input, electronSource) {
  const base = realpathSync.native(input);
  const entries = [{ source: realpathSync.native(electronSource), path: electron }];
  for (const path of [
    'out/main', 'out/preload', 'out/renderer', 'python-core', ...windowIcons,
    'references', 'node_modules/zod', 'package.json', '.runtime/python', modelRoot + '/models', receipt,
    ...helpers.map(name => 'out/native/macos/' + name), 'out/native/macos/Launcher', notices,
  ]) {
    const selected = join(base, path);
    const source = realpathSync.native(selected);
    // node_modules/zod is a pnpm package link. All other selected roots must
    // be their actual checkout paths, including intermediate directories.
    requireThat(path === 'node_modules/zod' || relative(selected, source) === '', 'Redirected build input: ' + path);
    if (path === 'node_modules/zod') {
      const manifest = join(source, 'package.json');
      requireThat(lstatSync(manifest).isFile() && jsonFile(manifest).name === 'zod', 'Invalid zod package input');
    }
    const destination = path === 'out/native/macos/Launcher' ? outerLauncher :
      app + '/' + (path === notices ? 'THIRD-PARTY-NOTICES.md' : path);
    entries.push({ source, path: destination });
  }
  return entries;
}

function populate(entries, destination) {
  for (const { source, path } of entries) {
    const target = join(destination, path);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(source, target, {
      recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false,
      filter: member => {
        if (path === app + '/python-core' && /(?:^|[/\\])__pycache__$|\.py[co]$/u.test(member)) return false;
        if (lstatSync(member).isSymbolicLink()) {
          const link = readlinkSync(member);
          requireThat(!isAbsolute(link) && inside(source, resolve(dirname(member), link))
            && inside(source, realpathSync.native(member)), 'External input symlink in ' + path);
        }
        return true;
      },
    });
  }
}

// A small input tree for exercising the same copy, layout, hashing, and publish
// steps on hosts without Mach-O binaries or the offline Python wheelhouse.
function fixture(input, appVersion, arch) {
  const pkg = { name: 'case-redactor-macos-fixture', productName: product, version: appVersion,
    type: 'module', main: './out/main/index.js' };
  write(input, 'package.json', JSON.stringify(pkg));
  for (const path of windowIcons) write(input, path, readFileSync(join(root, path)));
  for (const path of [
    'out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/mineru_worker.py',
    'node_modules/zod/index.js', notices,
  ]) write(input, path, 'Synthetic fixture\n');
  write(input, 'node_modules/zod/package.json', '{"name":"zod","main":"index.js"}\n');
  const shellStub = '#!/bin/sh\n# Synthetic macOS fixture\nexit 78\n';
  write(input, 'out/native/macos/Launcher', shellStub, true);
  for (const path of [
    'Electron.app/Contents/MacOS/Electron', '.runtime/python/bin/python3',
    ...helpers.map(name => 'out/native/macos/' + name),
  ]) write(input, path, shellStub, true);
  const lockedModels = models.map(name => {
    const path = 'models/' + name + '/inference.pdiparams';
    const data = Buffer.from('Synthetic model ' + name + '\n');
    write(input, modelRoot + '/' + path, data);
    return { name, files: [{ path, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }] };
  });
  const versions = { paddlepaddle: 'fixture', paddleocr: 'fixture', paddlex: 'fixture',
    modelRevision: createHash('sha256').update(JSON.stringify(lockedModels)).digest('hex') };
  write(input, lockPath, JSON.stringify({ ...versions, models: lockedModels }));
  write(input, receipt, JSON.stringify({ synthetic: true, arch, python: '3.12.0', ...versions }));
}

function inside(rootDir, path) {
  const rel = relative(rootDir, path);
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

// Thin 64-bit Mach-O or a fat table (32- or 64-bit offsets). Inspect the
// headers while hashing so universal builds also check Python extension
// modules and bundled frameworks, which can have different slices from python3.
function machSlices(header, fileSize) {
  if (header.length < 8) return null;
  const magic = header.readUInt32BE();
  const little = [0xcffaedfe, 0xbebafeca, 0xbfbafeca].includes(magic);
  const word = offset => little ? header.readUInt32LE(offset) : header.readUInt32BE(offset);
  if ([0xfeedfacf, 0xcffaedfe].includes(magic)) {
    if (header.length < 32 || !word(16) || word(20) < 8 || word(20) + 32 > fileSize) return null;
    return [word(4)];
  }
  if (![0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca].includes(magic)) return null;
  const count = word(4);
  const stride = [0xcafebabf, 0xbfbafeca].includes(magic) ? 32 : 20;
  if (!count || count > 64 || header.length < 8 + count * stride) return null;
  const slices = [];
  for (let offset = 8; offset < 8 + count * stride; offset += stride) {
    const wide = index => Number(little ? header.readBigUInt64LE(index) : header.readBigUInt64BE(index));
    const start = stride === 32 ? wide(offset + 8) : word(offset + 8);
    const size = stride === 32 ? wide(offset + 16) : word(offset + 12);
    // .class files also start with CAFEBABE. A FAT record must describe a
    // nonempty slice entirely contained in this file, past the table itself.
    if (start < 8 + count * stride || !size || start + size > fileSize) return null;
    slices.push(word(offset));
  }
  return slices;
}

// Only the outer signature and its principal executable change when the
// caller seals the outer bundle. Nested signatures remain measured resources.
function outerSigningPath(path) {
  return path === outerLauncher || path === signatureDir || path.startsWith(signatureDir + '/');
}

function inventory(bundle, schemaVersion) {
  const files = [];
  const mach = new Map();
  const buffer = Buffer.allocUnsafe(256 * 1024);
  function visit(dir, prefix) {
    for (const name of readdirSync(dir)) {
      const path = prefix ? prefix + '/' + name : name;
      const absolute = join(dir, name);
      const st = lstatSync(absolute);
      if (schemaVersion === 2) {
        if (path === signatureDir) requireThat(st.isDirectory(), 'Invalid outer signature directory');
        if (path === outerLauncher) requireThat(st.isFile(), 'Invalid outer launcher');
      }
      if (path === manifestPath) {
        requireThat(st.isFile(), 'Manifest must be a regular file');
      } else if (st.isDirectory()) {
        visit(absolute, path);
      } else if (st.isSymbolicLink()) {
        const target = readlinkSync(absolute);
        const resolved = realpathSync.native(absolute);
        requireThat(!isAbsolute(target) && inside(bundle, resolve(dir, target))
          && inside(bundle, resolved), 'External bundle symlink: ' + path);
        const targetPath = relative(bundle, resolved).split(sep).join('/');
        if (schemaVersion === 2 && !outerSigningPath(path)) {
          requireThat(!outerSigningPath(targetPath) && targetPath !== manifestPath,
            'Bundle symlink targets a manifest exclusion: ' + path);
        }
        files.push({ path, kind: 'symlink', target, bytes: Buffer.byteLength(target),
          sha256: createHash('sha256').update(target).digest('hex') });
      } else {
        requireThat(st.isFile(), 'Unsupported bundle member: ' + path);
        const fd = openSync(absolute, 'r');
        const hash = createHash('sha256');
        let bytes = 0;
        try {
          for (let n; (n = readSync(fd, buffer, 0, buffer.length, null)) > 0;) {
            const chunk = buffer.subarray(0, n);
            if (bytes === 0) {
              const slices = machSlices(chunk, st.size);
              if (slices) mach.set(path, slices);
            }
            hash.update(chunk);
            bytes += n;
          }
        } finally { closeSync(fd); }
        requireThat(bytes === st.size, 'File changed during verification: ' + path);
        files.push({ path, kind: 'file', bytes, sha256: hash.digest('hex') });
      }
    }
  }
  visit(bundle, '');
  files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  return { files, mach };
}

function checkLayout(bundle, inventoryResult, run9, schemaVersion) {
  const { files, mach } = inventoryResult;
  const byPath = new Map(files.map(file => [file.path, file]));
  const regular = path => {
    const absolute = realpathSync.native(join(bundle, path));
    const entry = byPath.get(relative(bundle, absolute).split(sep).join('/'));
    requireThat(entry?.kind === 'file' && entry.bytes > 0, 'Missing bundle input: ' + path);
    return entry;
  };
  const read = path => jsonFile(join(bundle, regular(path).path));
  const pkg = read(app + '/package.json');
  const settings = read(app + '/' + receipt);
  const { arch } = settings;
  const synthetic = settings.synthetic === true;
  const appVersion = pkg.version;
  const displayName = run9 ? basename(bundle, '.app') : product;
  if (!run9) requireThat(pkg.productName === displayName, 'Electron productName does not match the macOS bundle');
  const hasIcon = !run9 && byPath.has(bundleIcon);
  if (hasIcon) regular(bundleIcon);
  const expectedPlist = renderInfoPlist({ appVersion, arch, displayName, hasIcon, run9 });
  requireThat(readFileSync(join(bundle, regular('Contents/Info.plist').path), 'utf8') === expectedPlist,
    'Info.plist does not match the packaged version and architecture');
  requireThat(pkg.type === 'module' && ['out/main/index.js', './out/main/index.js'].includes(pkg.main),
    'Unexpected Electron main entry');
  for (const path of ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/mineru_worker.py',
    'THIRD-PARTY-NOTICES.md', 'node_modules/zod/package.json', 'node_modules/zod/index.js',
    ...(run9 ? [] : windowIcons),
  ]) regular(app + '/' + path);

  const architectureIds = { arm64: 0x0100000c, x86_64: 0x01000007 };
  const required = arch === 'universal' ? Object.values(architectureIds) : [architectureIds[arch]];
  const launcherPath = 'Contents/MacOS/' + displayName;
  const executables = [
    electron + '/Contents/MacOS/Electron', app + '/.runtime/python/bin/python3',
    ...helpers.map(name => app + '/out/native/macos/' + name),
  ];
  if (!synthetic) {
    regular(electron + '/Contents/Info.plist');
    regular(electron + '/Contents/Resources/default_app.asar');
    for (const module of ['paddle', 'paddleocr', 'paddlex', 'pypdfium2'])
      regular(app + '/.runtime/python/lib/python3.12/site-packages/' + module + '/__init__.py');
    executables.push(electron + '/Contents/Frameworks/Electron Framework.framework/Electron Framework');
    const helperDir = electron + '/Contents/Frameworks/';
    executables.push(helperDir + 'Electron Helper.app/Contents/MacOS/Electron Helper');
    for (const file of files) {
      if (file.path.startsWith(helperDir) && /\/Contents\/MacOS\/[^/]+$|\/Helpers\/chrome_crashpad_handler$/u.test(file.path))
        executables.push(file.path);
    }
    for (const [path, slices] of mach) {
      requireThat(required.every(cpu => slices.includes(cpu)), 'Mach-O architecture mismatch: ' + path);
    }
    for (const file of files) {
      if (file.kind === 'file' && /\.(?:so|dylib)(?:\.\d+)*$/u.test(file.path))
        requireThat(mach.has(file.path), 'Invalid native library: ' + file.path);
    }
  }
  for (const path of [launcherPath, ...executables]) {
    const entry = regular(path);
    if (process.platform !== 'win32') accessSync(join(bundle, entry.path), constants.X_OK);
    if (!synthetic && (schemaVersion === 2 || path !== launcherPath))
      requireThat(mach.has(entry.path), 'Expected a Mach-O executable: ' + path);
  }

  const lock = read(app + '/' + lockPath);
  requireThat(/^3\.12(?:\.\d+)?$/u.test(settings.python), 'Expected a Python 3.12 runtime');
  for (const key of ['paddlepaddle', 'paddleocr', 'paddlex', 'modelRevision']) {
    requireThat(typeof lock[key] === 'string' && settings[key] === lock[key], 'Paddle runtime lock mismatch: ' + key);
  }
  requireThat(lock.models?.length === models.length, 'Incomplete model lock');
  for (const name of models) {
    const model = lock.models.find(item => item.name === name);
    requireThat(model?.files?.length > 0, 'Missing locked model: ' + name);
    for (const { path, bytes, sha256 } of model.files) {
      requireThat(typeof path === 'string' && path.startsWith('models/' + name + '/')
        && !path.split('/').some(part => !part || part === '.' || part === '..') && !path.includes('\\'),
      'Invalid locked model path');
      const member = regular(app + '/' + modelRoot + '/' + path);
      requireThat(member.bytes === bytes && member.sha256 === sha256, 'Offline model hash mismatch: ' + path);
    }
  }
  const recorded = schemaVersion === 2 ? files.filter(file => !outerSigningPath(file.path)) : files;
  return { schemaVersion, bundleId: MACOS_BUNDLE_ID, appVersion, arch, synthetic,
    fileCount: recorded.length, totalBytes: recorded.reduce((n, file) => n + file.bytes, 0), files: recorded };
}

function measure(bundle, schemaVersion, run9 = false) {
  return checkLayout(bundle, inventory(bundle, schemaVersion), run9, schemaVersion);
}

function manifestText(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

function bundleRoot(appPath) {
  requireThat(lstatSync(appPath).isDirectory(), 'Expected an app bundle directory');
  const bundle = realpathSync.native(appPath);
  for (const path of ['Contents', 'Contents/Resources', 'Contents/MacOS']) {
    requireThat(lstatSync(join(bundle, path)).isDirectory(), 'Invalid bundle directory: ' + path);
  }
  return bundle;
}

function readManifest(path) {
  requireThat(lstatSync(path).isFile(), 'Manifest must be a regular file');
  return readFileSync(path, 'utf8');
}

export function verifyMacOSAppBundle(appPath, { run9 = false, requireCurrent = false } = {}) {
  const bundle = bundleRoot(appPath);
  const stored = readManifest(join(bundle, manifestPath));
  const { schemaVersion } = JSON.parse(stored);
  requireThat([1, 2].includes(schemaVersion) && (!run9 || schemaVersion === 1)
    && (!requireCurrent || schemaVersion === 2), 'Unexpected macOS manifest version');
  const expected = measure(bundle, schemaVersion, run9);
  requireThat(stored === manifestText(expected),
    'macOS manifest mismatch (bundle member, size, SHA-256, or metadata changed)');
  return expected;
}

export function writeMacOSManifest(appPath, { requireReal = false } = {}) {
  const bundle = bundleRoot(appPath);
  const path = join(bundle, manifestPath);
  if (lstatSync(path, { throwIfNoEntry: false })) {
    requireThat(JSON.parse(readManifest(path)).schemaVersion === 2, 'Historical macOS manifests are read-only');
  }
  const measured = measure(bundle, 2);
  requireThat(!requireReal || !measured.synthetic, 'Synthetic bundle cannot be packaged for installation');
  // Keep the temporary file outside the measured tree even for concurrent readers.
  const temporary = join(dirname(bundle), '.macos-manifest-' + randomUUID() + '.tmp');
  const fd = openSync(temporary, 'wx');
  try {
    try { writeFileSync(fd, manifestText(measured)); }
    finally { closeSync(fd); }
    renameSync(temporary, path);
  }
  finally { rmSync(temporary, { force: true }); }
  return measured;
}

function generateBundleIcon(bundle, staging) {
  const source = join(bundle, app, iconPng);
  const iconset = join(staging, 'AppIcon.iconset');
  mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = String(size * scale);
      const name = 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png';
      execFileSync(sips, ['-z', pixels, pixels, source, '--out', join(iconset, name)]);
    }
  }
  execFileSync(iconutil, ['-c', 'icns', '-o', join(bundle, bundleIcon), iconset]);
}

export function buildMacOSAppBundle({ rootDir = root, outDir = join(rootDir, 'build/macos'),
  arch = archDefault, synthetic = false } = {}) {
  requireThat(typeof synthetic === 'boolean' && arches.includes(arch), 'Invalid bundle options');
  requireThat(synthetic || process.platform === 'darwin', 'Real bundle assembly requires macOS');
  const source = resolve(rootDir);
  const pkgPath = join(source, 'package.json');
  const appVersion = synthetic && !existsSync(pkgPath) ? '0.0.0' : jsonFile(pkgPath).version;
  const hasIcon = !synthetic && existsSync(sips) && existsSync(iconutil);
  const plist = renderInfoPlist({ appVersion, arch, hasIcon });
  const electronSource = process.env.MACOS_ELECTRON_APP || join(source, 'node_modules/electron/dist/Electron.app');
  const inputs = synthetic ? undefined : selectInputs(source, electronSource);
  const requestedOutput = resolve(outDir);
  let ancestor = requestedOutput;
  while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor);
  const output = resolve(realpathSync.native(ancestor), relative(ancestor, requestedOutput));
  for (const entry of inputs ?? []) {
    requireThat(!inside(entry.source, output), 'Output directory is inside a copied input: ' + entry.path);
  }
  const destination = join(output, MACOS_BUNDLE_NAME);
  requireThat(!existsSync(destination), 'App already exists; choose a fresh --out-dir');
  mkdirSync(output, { recursive: true });
  const staging = mkdtempSync(join(output, '.macos-app-'));
  try {
    const bundle = join(staging, MACOS_BUNDLE_NAME);
    const input = synthetic ? join(staging, 'fixture') : source;
    if (synthetic) fixture(input, appVersion, arch);
    populate(inputs ?? selectInputs(input, join(input, 'Electron.app')), bundle);
    if (hasIcon) generateBundleIcon(bundle, staging);
    write(bundle, 'Contents/Info.plist', plist);
    const manifest = writeMacOSManifest(bundle, { requireReal: !synthetic });
    requireThat(manifest.synthetic === synthetic, 'Runtime and build modes disagree');
    // mkdir is exclusive even when another builder has just created an empty
    // destination. The finished Contents tree is published with one rename.
    mkdirSync(destination);
    try { renameSync(join(bundle, 'Contents'), join(destination, 'Contents')); }
    catch (error) {
      try { rmdirSync(destination); } catch { /* Preserve any independently added files. */ }
      throw error;
    }
    return destination;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({ options: {
    arch: { type: 'string' }, 'out-dir': { type: 'string' }, synthetic: { type: 'boolean' },
    verify: { type: 'string' }, 'verify-manifest': { type: 'string' }, 'write-manifest': { type: 'string' },
    'require-real': { type: 'boolean' },
  } });
  const operations = ['verify', 'verify-manifest', 'write-manifest'].filter(key => values[key] !== undefined);
  requireThat(operations.length <= 1, 'Choose one macOS manifest operation');
  if (operations.length) {
    const [operation] = operations;
    requireThat(values[operation] && !('out-dir' in values || 'arch' in values || 'synthetic' in values),
      'Manifest operations require an app path and no build options');
    const result = operation === 'write-manifest'
      ? writeMacOSManifest(values[operation], { requireReal: values['require-real'] })
      : verifyMacOSAppBundle(values[operation], { requireCurrent: operation === 'verify-manifest' });
    requireThat(!values['require-real'] || !result.synthetic, 'Synthetic bundle cannot be packaged for installation');
    console.log(JSON.stringify({ arch: result.arch, appVersion: result.appVersion, synthetic: result.synthetic,
      fileCount: result.fileCount, totalBytes: result.totalBytes }));
  } else {
    requireThat(!values['require-real'], '--require-real requires a manifest operation');
    console.log(buildMacOSAppBundle({ outDir: values['out-dir'], arch: values.arch, synthetic: values.synthetic }));
  }
}

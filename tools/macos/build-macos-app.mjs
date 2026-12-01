import { createHash } from 'node:crypto';
import {
  accessSync, chmodSync, closeSync, constants, cpSync, existsSync, lstatSync, mkdirSync,
  mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync,
  renameSync, rmdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const MACOS_BUNDLE_NAME = '法律文书脱敏助手.app';
export const MACOS_BUNDLE_ID = 'com.caseredactor.legal-desensitizer';
const product = '法律文书脱敏助手';
const root = fileURLToPath(new URL('../..', import.meta.url));
const app = 'Contents/Resources/app';
const electron = 'Contents/Frameworks/Electron.app';
const manifestPath = 'Contents/Resources/macos-manifest.json';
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

export function renderInfoPlist({ appVersion, arch }) {
  requireThat(typeof appVersion === 'string' && /^\d+(?:\.\d+){0,2}$/u.test(appVersion),
    'The macOS bundle version requires one to three numeric components');
  requireThat(arches.includes(arch), 'Unsupported macOS architecture');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleName</key><string>${product}</string>
  <key>CFBundleDisplayName</key><string>${product}</string>
  <key>CFBundleIdentifier</key><string>${MACOS_BUNDLE_ID}</string>
  <key>CFBundleVersion</key><string>${appVersion}</string>
  <key>CFBundleShortVersionString</key><string>${appVersion}</string>
  <key>CFBundleExecutable</key><string>${product}</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><false/></dict>
  <key>CaseRedactorArchitecture</key><string>${arch}</string>
</dict>
</plist>
`;
}

const launcher = `#!/bin/sh
set -eu
contents=$(CDPATH='' cd -P "$(/usr/bin/dirname "$0")/.." && pwd -P)
cd "$contents/Resources/app"
exec /usr/bin/env -i HOME="$HOME" USER="\${USER:-}" LOGNAME="\${LOGNAME:-}" \\
  PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG="\${LANG:-en_US.UTF-8}" TMPDIR="\${TMPDIR:-/tmp}" \\
  PYTHONNOUSERSITE=1 PYTHONDONTWRITEBYTECODE=1 CASE_REDACTOR_PORTABLE=1 \\
  "$contents/Frameworks/Electron.app/Contents/MacOS/Electron" "$contents/Resources/app"
`;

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
    'out/main', 'out/preload', 'out/renderer', 'python-core',
    'references', 'node_modules/zod', 'package.json', '.runtime/python', modelRoot + '/models', receipt,
    ...helpers.map(name => 'out/native/macos/' + name), notices,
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
    entries.push({ source, path: app + '/' + (path === notices ? 'THIRD-PARTY-NOTICES.md' : path) });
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
  const pkg = { name: 'case-redactor-macos-fixture', version: appVersion, type: 'module', main: './out/main/index.js' };
  write(input, 'package.json', JSON.stringify(pkg));
  for (const path of [
    'out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/mineru_worker.py',
    'node_modules/zod/index.js', notices,
  ]) write(input, path, 'Synthetic fixture\n');
  write(input, 'node_modules/zod/package.json', '{"name":"zod","main":"index.js"}\n');
  const shellStub = '#!/bin/sh\n# Synthetic macOS fixture\nexit 78\n';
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

function inventory(bundle) {
  const files = [];
  const mach = new Map();
  const buffer = Buffer.allocUnsafe(256 * 1024);
  function visit(dir, prefix) {
    for (const name of readdirSync(dir)) {
      const path = prefix ? prefix + '/' + name : name;
      const absolute = join(dir, name);
      const st = lstatSync(absolute);
      if (path === manifestPath) {
        requireThat(st.isFile(), 'Manifest must be a regular file');
      } else if (st.isDirectory()) {
        visit(absolute, path);
      } else if (st.isSymbolicLink()) {
        const target = readlinkSync(absolute);
        requireThat(!isAbsolute(target) && inside(bundle, resolve(dir, target))
          && inside(bundle, realpathSync.native(absolute)), 'External bundle symlink: ' + path);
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

function checkLayout(bundle, inventoryResult) {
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
  const expectedPlist = renderInfoPlist({ appVersion, arch });
  requireThat(readFileSync(join(bundle, regular('Contents/Info.plist').path), 'utf8') === expectedPlist,
    'Info.plist does not match the packaged version and architecture');
  requireThat(pkg.type === 'module' && ['out/main/index.js', './out/main/index.js'].includes(pkg.main),
    'Unexpected Electron main entry');
  for (const path of ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/mineru_worker.py',
    'THIRD-PARTY-NOTICES.md', 'node_modules/zod/package.json', 'node_modules/zod/index.js',
  ]) regular(app + '/' + path);

  const architectureIds = { arm64: 0x0100000c, x86_64: 0x01000007 };
  const required = arch === 'universal' ? Object.values(architectureIds) : [architectureIds[arch]];
  const launcherPath = 'Contents/MacOS/' + product;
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
    if (path !== launcherPath && !synthetic) requireThat(mach.has(entry.path), 'Expected a Mach-O executable: ' + path);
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
  return { schemaVersion: 1, bundleId: MACOS_BUNDLE_ID, appVersion, arch, synthetic,
    fileCount: files.length, totalBytes: files.reduce((n, file) => n + file.bytes, 0), files };
}

function measure(bundle) {
  return checkLayout(bundle, inventory(bundle));
}

function manifestText(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

export function verifyMacOSAppBundle(appPath) {
  requireThat(lstatSync(appPath).isDirectory(), 'Expected an app bundle directory');
  const bundle = realpathSync.native(appPath);
  const expected = measure(bundle);
  requireThat(readFileSync(join(bundle, manifestPath), 'utf8') === manifestText(expected),
    'macOS manifest mismatch (bundle member, size, SHA-256, or metadata changed)');
  return expected;
}

export function buildMacOSAppBundle({ rootDir = root, outDir = join(rootDir, 'build/macos'),
  arch = archDefault, synthetic = false } = {}) {
  requireThat(typeof synthetic === 'boolean' && arches.includes(arch), 'Invalid bundle options');
  requireThat(synthetic || process.platform === 'darwin', 'Real bundle assembly requires macOS');
  const source = resolve(rootDir);
  const pkgPath = join(source, 'package.json');
  const appVersion = synthetic && !existsSync(pkgPath) ? '0.0.0' : jsonFile(pkgPath).version;
  const plist = renderInfoPlist({ appVersion, arch });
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
    write(bundle, 'Contents/Info.plist', plist);
    write(bundle, 'Contents/MacOS/' + product, launcher, true);
    const manifest = measure(realpathSync.native(bundle));
    requireThat(manifest.synthetic === synthetic, 'Runtime and build modes disagree');
    write(bundle, manifestPath, manifestText(manifest));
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
    verify: { type: 'string' }, 'require-real': { type: 'boolean' },
  } });
  if (values.verify) {
    const result = verifyMacOSAppBundle(values.verify);
    requireThat(!values['require-real'] || !result.synthetic, 'Synthetic bundle cannot be packaged for installation');
    console.log(JSON.stringify({ arch: result.arch, appVersion: result.appVersion, synthetic: result.synthetic,
      fileCount: result.fileCount, totalBytes: result.totalBytes }));
  } else {
    requireThat(!values['require-real'], '--require-real requires --verify');
    console.log(buildMacOSAppBundle({ outDir: values['out-dir'], arch: values.arch, synthetic: values.synthetic }));
  }
}

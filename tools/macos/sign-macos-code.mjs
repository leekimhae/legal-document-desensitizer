import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, fstatSync, lstatSync, openSync, readdirSync, readlinkSync, readSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const codesign = '/usr/bin/codesign';
const builder = fileURLToPath(new URL('build-macos-app.mjs', import.meta.url));
const jitPlist = fileURLToPath(new URL('entitlements/electron-jit.plist', import.meta.url));
const electron = 'Contents/Frameworks/Electron.app';
const bundleSuffixes = new Set(['.app', '.framework', '.appex', '.xpc', '.plugin', '.bundle', '.service']);
const developerID = '=anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists'
  + ' and certificate leaf[field.1.2.840.113635.100.6.1.13] exists';

function requireThat(condition, message) {
  if (!condition) throw Error(message);
}

const thinMagics = new Map([[0xfeedface, false], [0xfeedfacf, false], [0xcefaedfe, true], [0xcffaedfe, true]]);
const fatMagics = new Map([[0xcafebabe, [false, 20]], [0xbebafeca, [true, 20]],
  [0xcafebabf, [false, 32]], [0xbfbafeca, [true, 32]]]);

// Inspect file types, not extensions or permissions. Wheels include extensionless tools,
// native modules without execute bits, and sometimes build-only objects/static libraries.
function isLoadableMachO(path, header) {
  const fd = openSync(path, 'r');
  try {
    function readHeader(offset) {
      return readSync(fd, header, 0, header.length, offset) >= 16 ? header.readUInt32BE(0) : undefined;
    }
    function loadable(magic) {
      if (!thinMagics.has(magic)) return false;
      const type = thinMagics.get(magic) ? header.readUInt32LE(12) : header.readUInt32BE(12);
      return [2, 6, 8].includes(type); // MH_EXECUTE, MH_DYLIB, MH_BUNDLE
    }
    const magic = readHeader(0);
    if (!fatMagics.has(magic)) return loadable(magic);
    const [little, stride] = fatMagics.get(magic);
    const u32 = little ? 'readUInt32LE' : 'readUInt32BE';
    const u64 = little ? 'readBigUInt64LE' : 'readBigUInt64BE';
    const count = header[u32](4);
    if (!count || count > 64) return false; // Java class files also start with CAFEBABE.
    const size = fstatSync(fd).size;
    const table = Buffer.alloc(count * stride);
    if (readSync(fd, table, 0, table.length, 8) !== table.length) return false;
    for (let record = 0; record < table.length; record += stride) {
      const offset = stride === 32 ? Number(table[u64](record + 8)) : table[u32](record + 8);
      const bytes = stride === 32 ? Number(table[u64](record + 16)) : table[u32](record + 12);
      if (offset < 8 + table.length || bytes < 16 || offset + bytes > size) return false;
      if (!loadable(readHeader(offset))) return false;
    }
    return true;
  } finally { closeSync(fd); }
}

function discover(app, run) {
  const objects = [];
  const binaries = new Set();
  const bundleMains = new Set();
  const header = Buffer.alloc(16);

  function addBundle(path, base, framework, version) {
    const info = join(base, framework ? 'Resources' : 'Contents', 'Info.plist');
    // Wheels can use .bundle directories for ordinary data with no executable.
    const optional = extname(path) === '.bundle';
    if (optional && !existsSync(info)) return;
    const { CFBundleExecutable: executable } = JSON.parse(run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', info]));
    const declaration = 'CFBundleExecutable in ' + info + ': ' + JSON.stringify(executable);
    const mainDir = framework ? base : join(base, 'Contents/MacOS');
    let main;
    if (executable === undefined && path !== app) {
      // Some nested Electron bundles omit the key. Accept only the conventional
      // path seen as a regular Mach-O during this traversal.
      main = join(mainDir, basename(path, extname(path)));
      if (optional && !binaries.has(main)) return;
    } else {
      requireThat(typeof executable === 'string' && executable && basename(executable) === executable
        && !executable.includes('\\') && !executable.includes('\0')
        && executable !== '.' && executable !== '..', 'Invalid ' + declaration);
      main = join(mainDir, executable);
      if (existsSync(main)) main = realpathSync.native(main);
    }
    requireThat(binaries.has(main), 'Bundle main executable is not a regular loadable Mach-O: ' + main + ' (' + declaration + ')');
    // Signing a bundle main directly can seal its bundle prematurely. codesign signs
    // the main together with Info.plist and CodeResources when given the container.
    bundleMains.add(main);
    objects.push({ path, version });
  }

  function visit(dir) {
    for (const member of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, member.name);
      if (member.isSymbolicLink()) {
        const location = relative(app, realpathSync.native(path));
        requireThat(!isAbsolute(readlinkSync(path)) && !isAbsolute(location)
          && location !== '..' && !location.startsWith('..' + sep), 'External bundle symlink: ' + path);
      } else if (member.isDirectory()) {
        visit(path);
      } else {
        requireThat(member.isFile(), 'Unsupported bundle member: ' + path);
        if (isLoadableMachO(path, header)) {
          binaries.add(path);
          objects.push({ path });
        }
      }
    }
    const suffix = extname(dir);
    if (!bundleSuffixes.has(suffix)) return;
    const framework = suffix === '.framework';
    const versions = join(dir, 'Versions');
    if (framework && existsSync(versions)) {
      requireThat(lstatSync(versions).isDirectory(), 'Invalid framework Versions directory: ' + dir);
      const realVersions = readdirSync(versions, { withFileTypes: true }).filter(v => v.isDirectory());
      requireThat(realVersions.length, 'Framework contains no versions: ' + dir);
      for (const version of realVersions) addBundle(dir, join(versions, version.name), true, version.name);
    } else {
      addBundle(dir, dir, framework);
    }
  }
  visit(app);
  return objects.filter(obj => !bundleMains.has(obj.path));
}

function needsJIT(app, target) {
  const path = relative(app, target).split(sep).join('/');
  return path === electron || (dirname(path).split(sep).join('/') === electron + '/Contents/Frameworks'
    && /^Electron Helper(?: \((?:GPU|Plugin|Renderer)\))?\.app$/u.test(basename(target)));
}

function execute(file, argv) {
  return execFileSync(file, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

export function signMacOSApp({ app, mode = 'adhoc', identity, keychain, verifyOnly = false }, run = execute) {
  requireThat(['adhoc', 'release'].includes(mode), 'Expected --mode adhoc|release');
  const release = mode === 'release';
  if (!verifyOnly) {
    if (release) requireThat(identity?.trim() && !identity.startsWith('-'), 'Release mode requires a signing identity');
    else requireThat(identity === undefined || identity === '-', 'Ad hoc identity must be -');
  }
  requireThat(app && extname(app) === '.app' && lstatSync(resolve(app)).isDirectory(), 'Expected --app <bundle.app>');
  app = realpathSync.native(app);
  // Check the existing inventory before replacing any signature.
  if (!verifyOnly) run(process.execPath, [builder, '--require-real', '--verify-manifest', app]);
  const targets = discover(app, run);
  requireThat(targets.at(-1)?.path === app, 'Missing outer app signing target');

  function sign({ path, version }) {
    const args = ['--force', '--sign', release ? identity : '-'];
    if (release) {
      args.push('--options', 'runtime', '--timestamp');
      if (keychain) args.push('--keychain', keychain);
      if (needsJIT(app, path)) args.push('--entitlements', jitPlist);
    } else {
      args.push('--timestamp=none');
    }
    if (version) args.push('--bundle-version', version);
    run(codesign, [...args, path]);
  }
  if (!verifyOnly) {
    for (const target of targets.slice(0, -1)) sign(target);
    run(process.execPath, [builder, '--require-real', '--write-manifest', app]);
    sign(targets.at(-1));
  }
  // --deep only discovers code in Apple's standard locations. Explicit checks also reach
  // the Swift hosts, Python interpreter, wheel extension modules and their private dylibs.
  for (const { path, version } of targets) {
    const args = ['--verify', '--strict', '--all-architectures'];
    if (path === app || path === join(app, electron)) args.push('--deep', '--verbose=4');
    if (release) args.push('-R', developerID);
    if (version) args.push('--bundle-version', version);
    run(codesign, [...args, path]);
  }
  run(process.execPath, [builder, '--require-real', '--verify-manifest', app]);
  return targets.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    requireThat(process.platform === 'darwin', 'App signing and verification require macOS');
    const { values } = parseArgs({ options: {
      app: { type: 'string' }, mode: { type: 'string' }, identity: { type: 'string' }, 'verify-only': { type: 'boolean' },
    } });
    const count = signMacOSApp({ ...values, keychain: process.env.MACOS_SIGNING_KEYCHAIN, verifyOnly: values['verify-only'] });
    console.log('Strict code signature and manifest verification passed for ' + count + ' code objects.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

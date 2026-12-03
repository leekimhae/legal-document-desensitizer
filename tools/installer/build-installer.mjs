import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, createReadStream, fstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, statSync,
} from 'node:fs';
import { mkdtemp, open, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { appInfo } from '../portable/build-portable.mjs';
import { ARCHIVE_DIR, LAUNCHER_EXE_NAME, PRODUCT_NAME, archiveFileFor } from '../portable/profile.mjs';
import { readCentralDirectory, readEntry } from '../portable/zip-read.mjs';
import { pinVolatilePeFields } from '../windows/pin-pe-volatile.mjs';

export const DEFAULT_SOURCE_ZIP = join(ARCHIVE_DIR, archiveFileFor('full', appInfo().version));
export const DEFAULT_OUT_DIR = 'releases/installer';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FOOTER_SIZE = 56;
const FOOTER_MAGIC = 'CRSETUP1';
const FOOTER_VERSION = 1;
const MAX_METADATA_BYTES = 1024 * 1024;
const REFERENCES = [
  'System.Windows.Forms.dll', 'System.Drawing.dll', 'System.IO.Compression.dll',
  'System.IO.Compression.FileSystem.dll', 'System.Web.Extensions.dll',
];

export function buildInstallerBinaries({ outDir, rootDir = PROJECT_ROOT } = {}) {
  if (process.platform !== 'win32') throw Error('The installer compiler requires Windows.');
  const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const target = resolve(rootDir, outDir ?? 'out/installer');
  mkdirSync(target, { recursive: true });
  const native = resolve(rootDir, 'desktop/native');
  const common = join(native, 'InstallerCommon.cs');
  const manifest = join(native, 'installer.manifest');
  const icon = resolve(rootDir, 'desktop/assets/app-icon.ico');
  function compile(sourceName, exeName) {
    const source = join(native, sourceName);
    const executable = join(target, exeName);
    execFileSync(compiler, [
      '/nologo', '/langversion:5', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
      ...REFERENCES.map(ref => '/r:' + ref), '/win32manifest:' + manifest, '/win32icon:' + icon,
      '/out:' + executable, common, source,
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    pinVolatilePeFields(executable, [common, source, manifest, icon]);
    return { path: executable, sha256: createHash('sha256').update(readFileSync(executable)).digest('hex') };
  }
  const setup = compile('WindowsInstaller.cs', 'SetupStub.exe');
  const uninstall = compile('WindowsUninstaller.cs', 'Uninstall.exe');
  return {
    setupStubPath: setup.path, uninstallerPath: uninstall.path,
    setupStubSha256: setup.sha256, uninstallerSha256: uninstall.sha256,
  };
}

function readAt(fd, position, length) {
  const result = Buffer.alloc(length);
  for (let offset = 0; offset < length;) {
    const count = readSync(fd, result, offset, length - offset, position + offset);
    if (!count) throw Error('Truncated installer.');
    offset += count;
  }
  return result;
}

export function readInstallerTrailer(exePath) {
  const fd = openSync(exePath, 'r');
  try {
    const footerStart = fstatSync(fd).size - FOOTER_SIZE;
    if (footerStart < 0) throw Error('Missing installer footer.');
    const footer = readAt(fd, footerStart, FOOTER_SIZE);
    const footerVersion = footer.readUInt32LE(52);
    if (footer.toString('latin1', 0, 8) !== FOOTER_MAGIC || footerVersion !== FOOTER_VERSION) {
      throw Error('Invalid CRSETUP1 footer or unsupported version.');
    }
    const fields = [8, 16, 24, 32, 40].map(offset => Number(footer.readBigInt64LE(offset)));
    const [uninstallerOffset, uninstallerLength, payloadOffset, payloadLength, metadataOffset] = fields;
    const metadataLength = footer.readUInt32LE(48);
    if (!fields.every(value => Number.isSafeInteger(value) && value > 0)
      || payloadOffset - uninstallerOffset !== uninstallerLength
      || metadataOffset - payloadOffset !== payloadLength
      || footerStart - metadataOffset !== metadataLength
      || metadataLength < 1 || metadataLength > MAX_METADATA_BYTES) {
      throw Error('Invalid installer section bounds.');
    }
    const metadata = JSON.parse(readAt(fd, metadataOffset, metadataLength).toString('utf8'));
    return {
      uninstallerOffset, uninstallerLength, payloadOffset, payloadLength,
      metadataOffset, metadataLength, footerVersion, metadata,
    };
  } finally {
    closeSync(fd);
  }
}

function portableMetadata(zipPath, appVersionOverride) {
  const entries = readCentralDirectory(zipPath);
  const manifests = entries.filter(entry => /^[^/\\]+\/便携清单\.json$/u.test(entry.name));
  if (manifests.length !== 1) throw Error('The ZIP must contain exactly one <archiveRoot>/便携清单.json.');
  const entry = manifests[0];
  if (Math.max(entry.bytes, entry.compressedBytes) > 16 * 1024 * 1024) throw Error('Portable manifest exceeds 16 MiB.');
  const member = readEntry(zipPath, entry.name);
  if (!member.crcAgrees || !member.sizeAgrees) throw Error('Damaged portable manifest.');
  const manifest = JSON.parse(member.data.toString('utf8'));
  const { archiveRoot, appVersion } = manifest;
  const names = new Set(entries.map(item => item.name));
  for (const required of [LAUNCHER_EXE_NAME, 'desktop/assets/app-icon.png', 'desktop/assets/app-icon.ico']) {
    if (!names.has(`${archiveRoot}/${required}`)) throw Error('Rebuild the portable ZIP: missing ' + required);
  }
  const declaredBytes = manifest.declaredBytes ?? entries.reduce((sum, item) => sum + item.bytes, 0);
  const declaredEntries = manifest.declaredEntries ?? entries.filter(item => !item.name.endsWith('/')).length;
  if (archiveRoot !== entry.name.split('/')[0] || !Number.isSafeInteger(declaredBytes) || declaredBytes <= 0
      || !Number.isSafeInteger(declaredEntries) || declaredEntries <= 0 || declaredEntries > 0x7fffffff) {
    throw Error('Invalid portable manifest root or file totals.');
  }
  const version = appVersionOverride ?? appVersion;
  if (typeof version !== 'string' || !version.trim()) throw Error('Missing application version.');
  return { archiveRoot, appVersion: version, unpackedBytes: declaredBytes, payloadEntries: declaredEntries };
}

function encodeFooter(uninstallerOffset, uninstallerLength, payloadLength, metadataLength) {
  const payloadOffset = uninstallerOffset + uninstallerLength;
  const fields = [uninstallerOffset, uninstallerLength, payloadOffset, payloadLength, payloadOffset + payloadLength];
  const footer = Buffer.alloc(FOOTER_SIZE);
  footer.write(FOOTER_MAGIC, 0, 'ascii');
  fields.forEach((value, index) => footer.writeBigInt64LE(BigInt(value), 8 + 8 * index));
  footer.writeUInt32LE(metadataLength, 48);
  footer.writeUInt32LE(FOOTER_VERSION, 52);
  return footer;
}

// Hash the same chunks that reach the output. Only the portable manifest is inflated while packaging.
async function writeImage(file, binaries, zipPath, portable) {
  const imageHash = createHash('sha256');
  let outBytes = 0;
  async function append(chunk) {
    await file.writeFile(chunk);
    imageHash.update(chunk);
    outBytes += chunk.length;
  }
  async function appendFile(path) {
    const start = outBytes;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
      hash.update(chunk);
      await append(chunk);
    }
    return { offset: start, length: outBytes - start, sha256: hash.digest('hex') };
  }
  const setup = await appendFile(binaries.setupStubPath);
  const uninstall = await appendFile(binaries.uninstallerPath);
  if (setup.sha256 !== binaries.setupStubSha256 || uninstall.sha256 !== binaries.uninstallerSha256) {
    throw Error('Compiled installer binaries changed during assembly.');
  }
  const payload = await appendFile(zipPath);
  const metadata = {
    schemaVersion: 1, productName: PRODUCT_NAME, publisher: '金桥百信（深圳）律师事务所 李金海', ...portable,
    payloadSha256: payload.sha256, payloadBytes: payload.length,
    uninstallerSha256: uninstall.sha256, uninstallerBytes: uninstall.length,
    defaultInstallSubdir: 'CaseRedactor',
    uninstallRegSubkey: 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\CaseRedactor',
  };
  const json = Buffer.from(JSON.stringify(metadata), 'utf8');
  await append(json);
  await append(encodeFooter(uninstall.offset, uninstall.length, payload.length, json.length));
  return { outBytes, outSha256: imageHash.digest('hex'), metadata };
}

export async function assembleInstaller({ zipPath, outPath, stubOutDir, rootDir = PROJECT_ROOT, appVersionOverride } = {}) {
  const zip = resolve(rootDir, zipPath ?? DEFAULT_SOURCE_ZIP);
  const initial = statSync(zip, { bigint: true });
  const portable = portableMetadata(zip, appVersionOverride);
  const versionName = portable.appVersion.replace(/[^0-9a-z.+_-]/giu, '_');
  const output = resolve(rootDir, outPath ?? join(DEFAULT_OUT_DIR, PRODUCT_NAME + '-' + versionName + '-Windows-x64-Setup.exe'));
  mkdirSync(dirname(output), { recursive: true });
  // Resolve the parent as it may be a junction to the directory containing the source archive.
  const destination = join(realpathSync.native(dirname(output)), basename(output)).toLowerCase();
  if (destination === realpathSync.native(zip).toLowerCase()) throw Error('Installer output would replace the source ZIP.');
  const scratch = stubOutDir === undefined ? await mkdtemp(join(tmpdir(), 'case-redactor-build-')) : null;
  const temp = join(dirname(output), '.installer-' + randomUUID() + '.tmp');
  try {
    const binaries = buildInstallerBinaries({ outDir: scratch ?? stubOutDir, rootDir });
    if ([binaries.setupStubPath, binaries.uninstallerPath].some(path => realpathSync.native(path).toLowerCase() === destination)) {
      throw Error('Installer output would replace a compiler output.');
    }
    const file = await open(temp, 'wx');
    let result;
    try {
      result = await writeImage(file, binaries, zip, portable);
    } finally {
      await file.close();
    }
    const current = statSync(zip, { bigint: true });
    if (['dev', 'ino', 'size', 'ctimeNs', 'mtimeNs'].some(field => initial[field] !== current[field])) {
      throw Error('The source ZIP changed during assembly.');
    }
    const trailer = readInstallerTrailer(temp);
    await rename(temp, output);
    return { outPath: output, ...result, trailer };
  } finally {
    await rm(temp, { force: true });
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { zip: { type: 'string' }, out: { type: 'string' } } });
  const { outPath, outBytes, outSha256, metadata } = await assembleInstaller({ zipPath: values.zip, outPath: values.out });
  console.log(JSON.stringify({ outPath, outBytes, outSha256, metadata }, null, 2));
}

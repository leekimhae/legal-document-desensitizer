// Fixed R4 carrier assembly. No product, OCR, budget or SourceManifest changes.
// --prepare reads sources and writes metadata only. A real ZIP requires two
// actual NoModel receipts, independent review and a separate Root approval.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, lstatSync, readdirSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { crc32, measureBuffer } from '../portable/zip-write.mjs';
import { readCentralDirectory, readEntry } from '../portable/zip-read.mjs';
import { writeStreamZip } from '../portable/stream-zip.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CHUNK = 65536, SMALL = 16 * 1024 * 1024;
const OUTER = 'WB08终测-20261112', PREFIX = `${OUTER}/软件/法律文书脱敏助手-便携版/`;
const GUEST_ROOT = 'C:/WB08独立验收-R4-20261113/';
const SOFTWARE_GUEST = 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112\\软件\\法律文书脱敏助手-便携版';
const FOUR = ['out/native/MineruHost.exe', 'references/mineru/ocr-policy.json', '使用说明.txt', '便携清单.json'];
const BASE_SHA = 'a4fe930a5a6374fb5a2f4f547302660b579814cd6aeb521a7d5bc0c41962578a';
const SOFTWARE_SHA = '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997';
const HOST_SHA = '4869a86fed6234e89ae17f010722ab517a6551ea54f713e687309567691e1789';
const COMPONENT_SHA = '7ff815b18515ec9895c8ab44335e318b3db8a5d1c8499386629ed8eabcc262d6';
const POLICY_SHA = '88ad3e0ff803fc115108a4aec9072d1485b1b3c898cf835dc6670e30096950c6';
export const FIXED = Object.freeze({
  task: 'WB08-R4-FULL-CANDIDATE-20261113',
  baseZip: join(REPO, 'releases/portable/WB08-完整复测-20261112.zip'),
  baseRoot: join(REPO, 'releases/终测软件/法律文书脱敏助手-便携版'),
  overlayRoot: join(REPO, 'artifacts/WB-08/native-pin-candidate-20261113/software-overlay'),
  component: join(REPO, 'artifacts/WB-08/native-pin-candidate-20261113/component-manifest.json'),
  evidence: join(REPO, 'artifacts/WB-08/r4-full-candidate-20261113'),
  output: join(REPO, 'releases/portable/WB08-完整复测-R4原生一致性修复-20261113.zip'),
});
const sha = data => createHash('sha256').update(data).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const parseJson = data => {
  try { return JSON.parse(data.toString('utf8').replace(/^\uFEFF/u, '')); }
  catch (error) { throw Error('MANIFEST_JSON_INVALID: ' + error.message); }
};
const pin = data => ({ bytes: data.length, sha256: sha(data) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function readSmall(path, expected, label = 'INPUT') {
  const stat = lstatSync(path);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.size <= SMALL, `${label}_BOUNDED_FILE`);
  const data = readFileSync(path);
  if (expected) assert.ok(data.length === expected.bytes && sha(data) === expected.sha256, `${label}_PIN_MISMATCH`);
  return data;
}
export function assertR4Names(names) {
  const seen = new Set();
  for (const name of names) {
    assert.ok(typeof name === 'string' && name && !/[\\<>:"|?*]/u.test(name)
      && ![...name].some(ch => ch.codePointAt(0) < 32 || ch.codePointAt(0) === 127), 'ENTRY_UNSAFE_PATH');
    for (const part of name.split('/')) assert.ok(part && part !== '.' && part !== '..' && part.length <= 255
      && !/[. ]$/u.test(part) && !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part), 'ENTRY_UNSAFE_PART');
    assert.ok((GUEST_ROOT + name).length <= 259, 'R4_FULL_WINDOWS_PATH');
    const key = name.normalize('NFC').toUpperCase(); assert.ok(!seen.has(key), 'ENTRY_DUPLICATE'); seen.add(key);
  }
  for (const key of seen) { const parts = key.split('/'); while (parts.length > 1) { parts.pop(); assert.ok(!seen.has(parts.join('/')), 'ENTRY_FILE_DIRECTORY_COLLISION'); } }
}
function assertTree(root, names) {
  const expected = new Set(names), directories = new Set(['']);
  for (const name of names) { const parts = name.split('/'); while (parts.length > 1) { parts.pop(); directories.add(parts.join('/')); } }
  function walk(path) {
    const stat = lstatSync(path); assert.ok(stat.isDirectory() && !stat.isSymbolicLink(), 'SOURCE_TREE_REPARSE');
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name), local = relative(root, full).replaceAll('\\', '/');
      if (entry.isDirectory()) { assert.ok(directories.has(local), 'SOURCE_TREE_EXTRA_DIRECTORY'); walk(full); }
      else { assert.ok(entry.isFile() && !entry.isSymbolicLink() && expected.delete(local), 'SOURCE_TREE_EXTRA_OR_REPARSE'); }
    }
  }
  walk(root); assert.equal(expected.size, 0, 'SOURCE_TREE_MISSING');
}
const snapshot = s => ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].map(key => String(s[key])).join(':');
async function measureSource(source, expected, label) {
  const initialPath = lstatSync(source, { bigint: true });
  assert.ok(initialPath.isFile() && !initialPath.isSymbolicLink(), 'SOURCE_REGULAR_FILE_REQUIRED');
  const handle = await open(source, 'r');
  try {
    const initial = await handle.stat({ bigint: true }); assert.equal(snapshot(initial), snapshot(initialPath), 'SOURCE_OPEN_DRIFT');
    const hash = createHash('sha256'); let bytes = 0, crc = 0;
    for await (const chunk of handle.createReadStream({ start: 0, highWaterMark: CHUNK, autoClose: false })) {
      bytes += chunk.length; assert.ok(bytes <= expected.bytes, `${label}_SOURCE_BYTES`); hash.update(chunk); crc = crc32(chunk, crc);
    }
    const actual = { bytes, crc, sha256: hash.digest('hex') };
    assert.ok(bytes === expected.bytes && actual.sha256 === expected.sha256
      && (expected.crc === undefined || crc === expected.crc), `${label}_SOURCE_PIN`);
    assert.equal(snapshot(await handle.stat({ bigint: true })), snapshot(initial), 'SOURCE_CHANGED_DURING_READ');
    assert.equal(snapshot(lstatSync(source, { bigint: true })), snapshot(initial), 'SOURCE_PATH_CHANGED');
    return actual;
  } finally { await handle.close(); }
}
/** Internal entry-map primitive, also exercised with tiny synthetic manifests. */
export async function prepareMappedSoftware({ originalRows, beforeManifest, afterManifest, component,
  baseRoot, overlayRoot, expectedCount = 30448, expectedBytes = 3848758592, onProgress = () => {} }) {
  const before = parseJson(beforeManifest), after = parseJson(afterManifest);
  assert.equal(before.schemaVersion, 1, 'BEFORE_MANIFEST_SCHEMA'); assert.equal(after.schemaVersion, 1, 'AFTER_MANIFEST_SCHEMA');
  assert.equal(after.selfDigestExcluded, FOUR[3], 'AFTER_MANIFEST_SELF');
  assert.ok(Array.isArray(originalRows) && originalRows.length === expectedCount
    && after.declaredEntries === expectedCount && after.entries.length + 1 === expectedCount
    && after.declaredBytes === expectedBytes, 'SOFTWARE_MANIFEST_COUNT_OR_BYTES');
  assertR4Names(originalRows.map(row => PREFIX + row.path));
  assert.ok(same(component.entries.map(row => row.path), FOUR), 'FOUR_COMPONENT_PATHS');
  const changes = new Map(component.entries.map(row => [row.path, row]));
  const oldRows = new Map(originalRows.map(row => [row.path, row]));
  const oldExpected = [...before.entries, { path: FOUR[3], role: 'generated', ...pin(beforeManifest) }];
  assert.equal(oldExpected.length, originalRows.length, 'BEFORE_MANIFEST_SET');
  for (const entry of oldExpected) {
    const row = oldRows.get(entry.path);
    assert.ok(row && row.role === entry.role && row.bytes === entry.bytes && row.sha256 === entry.sha256
      && Number.isInteger(row.crc) && row.crc >= 0 && row.crc <= 0xffffffff, 'ORIGINAL_RECORD_MANIFEST_PIN');
  }
  const next = [...after.entries, { path: FOUR[3], role: 'generated', ...pin(afterManifest) }];
  assertR4Names(next.map(row => PREFIX + row.path));
  assert.ok(same([...oldRows.keys()].sort(), next.map(row => row.path).sort()), 'AFTER_MANIFEST_PATH_SET');
  assertTree(baseRoot, [...oldRows.keys()]); assertTree(overlayRoot, FOUR);
  const rows = [];
  for (const [index, entry] of next.entries()) {
    const old = oldRows.get(entry.path), change = changes.get(entry.path);
    if (change) {
      assert.ok(same(pinFromRow(old), change.before) && same(pinFromRow(entry), change.after), 'COMPONENT_BEFORE_AFTER_PIN');
      assert.equal(entry.role, old.role, 'COMPONENT_ROLE_DRIFT');
    } else assert.ok(same(entry, { path: old.path, role: old.role, ...pinFromRow(old) }), 'UNCHANGED_MANIFEST_ROW');
    const source = join(change ? overlayRoot : baseRoot, entry.path);
    const actual = await measureSource(source, change ? entry : old, entry.path);
    rows.push({ path: entry.path, role: entry.role, source, ...actual }); onProgress({ entries: index + 1, total: next.length });
  }
  assert.equal(rows.reduce((total, row) => total + row.bytes, 0), expectedBytes, 'SOFTWARE_TOTAL_BYTES');
  return { rows, changedPaths: FOUR, files: rows.length, bytes: expectedBytes };
}
function pinFromRow(row) { return { bytes: row.bytes, sha256: row.sha256 }; }
function psQuote(value) { return "'" + value.replaceAll("'", "''") + "'"; }

// This verifier uses .NET's independent streaming decompressor. The final ZIP
// name is created exclusively by the writer, never renamed/relinked. Its read
// handle denies write/delete until the readback receipt is flushed and closed.
export async function verifyWrittenZip({ zipPath, entries, evidenceDirectory }) {
  assert.ok(!existsSync(evidenceDirectory), 'NEW_EVIDENCE_DIRECTORY_REQUIRED'); mkdirSync(evidenceDirectory);
  const listPath = join(evidenceDirectory, 'entries.json'), scriptPath = join(evidenceDirectory, 'readback.ps1');
  const list = json(entries.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })));
  writeFileSync(listPath, list, { flag: 'wx' });
  const receiptPath = join(evidenceDirectory, 'readback.json');
  const script = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Digest($s){$s.Position=0;$h=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
$entryManifestStream=[IO.FileStream]::new(${psQuote(listPath)},[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
$zip=$null;$archive=$null;$report=$null;$exitCode=1
try{
 if((Digest $entryManifestStream) -cne '${sha(list)}'){throw 'ENTRY_MANIFEST_PIN'}
 $entryManifestStream.Position=0;$reader=[IO.StreamReader]::new($entryManifestStream,[Text.Encoding]::UTF8,$true,4096,$true)
 try{$rows=$reader.ReadToEnd()|ConvertFrom-Json}finally{$reader.Dispose()}
 $expected=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
 foreach($row in $rows){$expected.Add($row.name,$row)}
 $zip=[IO.FileStream]::new(${psQuote(zipPath)},[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 $archive=[IO.Compression.ZipArchive]::new($zip,[IO.Compression.ZipArchiveMode]::Read,$true)
 if($archive.Entries.Count -ne $rows.Count){throw 'READBACK_MEMBER_COUNT'}
 $total=[long]0;$count=0
 foreach($entry in $archive.Entries){
  if(-not $expected.ContainsKey($entry.FullName)){throw 'READBACK_EXTRA_OR_DUPLICATE'}
  $row=$expected[$entry.FullName];if($entry.Length -ne $row.bytes){throw 'READBACK_LENGTH'}
  $s=$entry.Open();$h=[Security.Cryptography.SHA256]::Create()
  try{$digest=([BitConverter]::ToString($h.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose();$s.Dispose()}
  if($digest -cne $row.sha256){throw ('READBACK_MEMBER_SHA '+$entry.FullName)}
  [void]$expected.Remove($entry.FullName);$total+=$entry.Length;$count++
 }
 if($expected.Count){throw 'READBACK_MISSING'}
 $archive.Dispose();$archive=$null;$digest=Digest $zip
 $report=[ordered]@{schemaVersion=1;status='R4_FULL_CARRIER_READBACK_PASS_NOT_ACCEPTANCE';path=${psQuote(zipPath)};bytes=$zip.Length;sha256=$digest;members=$count;uncompressedBytes=$total;entryManifestSha256='${sha(list)}';independentReader='.NET ZipArchive streaming SHA256';functionalAcceptance=$false;formalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
 $output=[IO.FileStream]::new(${psQuote(receiptPath)},[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 $writer=[IO.StreamWriter]::new($output,[Text.UTF8Encoding]::new($false))
 try{$text=$report|ConvertTo-Json -Depth 8;$writer.Write($text);$writer.Flush();$output.Flush($true)}finally{$writer.Dispose()}
 Write-Output ($report|ConvertTo-Json -Depth 8 -Compress);$exitCode=0
}finally{if($archive){$archive.Dispose()};if($zip){$zip.Dispose()};$entryManifestStream.Dispose()}
exit $exitCode
`;
  writeFileSync(scriptPath, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(script)]), { flag: 'wx' });
  const bootstrap = `$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseFile(${psQuote(scriptPath)},[ref]$t,[ref]$e);if($e.Count){throw 'READBACK_PARSER'};& $a.GetScriptBlock()`;
  try {
    execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(bootstrap, 'utf16le').toString('base64')],
      { windowsHide: true, encoding: 'utf8', maxBuffer: 1048576, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) { throw Error(`READBACK_FAILED: ${error.stderr ?? error.message}`); }
  const receipt = parseJson(readSmall(receiptPath));
  assert.equal(receipt.status, 'R4_FULL_CARRIER_READBACK_PASS_NOT_ACCEPTANCE'); return receipt;
}

function loadOriginalOuter() {
  const raw = readSmall(join(REPO, 'artifacts/WB-08/final-closeout-20261112/bundle-entry-manifest.json'),
    { bytes: 8056791, sha256: 'cc14b08a35ab8e0efc041e285040c063541c7f1479806b7d42b08ae564f180fd' }, 'A4_ENTRY_MANIFEST');
  const all = parseJson(raw); assert.equal(all.length, 30475, 'A4_FULL_COUNT');
  const outer = all.filter(row => !row.name.startsWith(PREFIX)); assert.equal(outer.length, 27, 'A4_OUTER_COUNT');
  const directory = new Map(readCentralDirectory(FIXED.baseZip).map(row => [row.name, row]));
  assert.equal(directory.size, 30475, 'A4_ZIP_COUNT');
  const result = new Map();
  for (const row of outer) {
    const entry = directory.get(row.name); assert.ok(entry && entry.bytes === row.bytes && entry.bytes < 1024 * 1024 && entry.compressedBytes < 1024 * 1024, 'OUTER_SMALL_ENTRY');
    const { data } = readEntry(FIXED.baseZip, row.name);
    assert.ok(data.length === row.bytes && sha(data) === row.sha256, 'A4_OUTER_PAYLOAD_PIN');
    assert.ok(row.name.startsWith(OUTER + '/'), 'A4_OUTER_ROOT'); result.set(row.name.slice(OUTER.length + 1), data);
  }
  return result;
}
function componentBytes() { return readSmall(FIXED.component, { bytes: 4242, sha256: COMPONENT_SHA }, 'COMPONENT'); }
export async function prepareR4Candidate() {
  assert.ok(!existsSync(FIXED.evidence), 'NEW_PREPARATION_DIRECTORY_REQUIRED');
  mkdirSync(FIXED.evidence);
  try {
    const originalRows = parseJson(readSmall(join(REPO, 'releases/终测软件/prepared-software-records.json'),
      { bytes: 7551782, sha256: '96490f88de4aff5d5c14617f223f615f0fb8d30bf95c49419485d9200304b625' }, 'A4_SOFTWARE_RECORDS'));
    const beforeManifest = readSmall(join(FIXED.baseRoot, FOUR[3]), { bytes: 7230805, sha256: '893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4' });
    const afterManifest = readSmall(join(FIXED.overlayRoot, FOUR[3]), { bytes: 7230805, sha256: SOFTWARE_SHA });
    const rawComponent = componentBytes(), component = parseJson(rawComponent);
    const measured = await prepareMappedSoftware({ originalRows, beforeManifest, afterManifest, component,
      baseRoot: FIXED.baseRoot, overlayRoot: FIXED.overlayRoot,
      onProgress: ({ entries, total }) => { if (entries % 1000 === 0 || entries === total) process.stdout.write(`sources ${entries}/${total}\n`); } });
    const helper = await import('./r4-candidate-metadata.mjs');
    const metadata = helper.prepareR4Outer({ originalOuter: loadOriginalOuter(), sourceEvidence: { componentManifest: rawComponent } });
    const software = measured.rows.map(row => ({ path: row.path, role: row.role, bytes: row.bytes, crc: row.crc, sha256: row.sha256 }));
    const entries = software.map(row => ({ name: PREFIX + row.path, ...row }));
    const outerRows = [];
    for (const [path, data] of metadata.outer) {
      const target = join(FIXED.evidence, 'outer', path); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, data, { flag: 'wx' });
      const measure = measureBuffer(data, 'store'), row = { path, ...pin(data), crc: measure.crc };
      outerRows.push(row); entries.push({ name: OUTER + '/' + path, bytes: row.bytes, crc: row.crc, sha256: row.sha256 });
    }
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    assert.equal(entries.length, 30475, 'R4_FULL_ENTRY_COUNT'); assertR4Names(entries.map(row => row.name));
    const record = { schemaVersion: 1, task: FIXED.task, status: 'PREPARED_METADATA_NOT_BUILT_OR_ACCEPTED',
      originalCarrierSha256: BASE_SHA, baseZipWholeShaRehashed: false, originalOuterMembersIndividuallyPinned: 27,
      softwareManifestSha256: SOFTWARE_SHA, softwareFiles: measured.files, softwareBytes: measured.bytes,
      softwareChangedPaths: FOUR, outerChangedPaths: metadata.changedPaths, provenance: metadata.provenance,
      actualNoModelRequiredBeforeBuild: true, independentReviewRequiredBeforeBuild: true,
      sourceManifestSchemaChanged: false, modelBudgetChanged: false, actualZipBuilt: false,
      functionalAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false };
    writeFileSync(join(FIXED.evidence, 'software-records.json'), json(software), { flag: 'wx' });
    writeFileSync(join(FIXED.evidence, 'outer-records.json'), json(outerRows), { flag: 'wx' });
    writeFileSync(join(FIXED.evidence, 'entry-manifest.json'), json(entries), { flag: 'wx' });
    writeFileSync(join(FIXED.evidence, 'preparation.json'), json(record), { flag: 'wx' });
    return record;
  } catch (error) {
    writeFileSync(join(FIXED.evidence, 'preparation-failure.json'), json({ status: 'FAILED_RETAIN_ALL', message: error.message }), { flag: 'wx' }); throw error;
  }
}

export function validateBuildGate({ approval, deployment, native, review, pins }) {
  assert.equal(approval?.schemaVersion, 1, 'APPROVAL_SCHEMA'); assert.equal(approval.task, FIXED.task, 'APPROVAL_TASK');
  assert.equal(approval.approvedForFullCarrierBuild, true, 'ROOT_BUILD_APPROVAL_REQUIRED');
  assert.equal(approval.sourceManifestSchemaChanged, false, 'SOURCE_MANIFEST_SCHEMA_MUST_NOT_CHANGE');
  assert.equal(approval.modelBudgetChanged, false, 'MODEL_BUDGET_MUST_NOT_CHANGE');
  for (const [key, value] of Object.entries(pins)) assert.equal(approval[key], value, 'APPROVAL_PIN_' + key);
  assert.equal(deployment?.status, 'DEPLOYED_NOMODEL_PACKAGECHECK_PASS', 'ACTUAL_DEPLOYMENT_PASS_REQUIRED');
  assert.equal(deployment.softwareRoot, SOFTWARE_GUEST, 'DEPLOYED_ROOT');
  assert.equal(deployment.componentManifestSha256, COMPONENT_SHA, 'DEPLOYED_COMPONENT');
  assert.equal(deployment.sourceZipSha256, BASE_SHA, 'DEPLOYED_BASE_ZIP');
  assert.equal(deployment.extractedFiles, 30475, 'DEPLOYED_ARCHIVE_COUNT'); assert.equal(deployment.overlayFiles, 4, 'DEPLOYED_OVERLAY_COUNT');
  assert.ok(deployment.mainProcess?.naturalExit && deployment.mainProcess.captureComplete && deployment.mainProcess.exitCode === 0
    && deployment.packageCheck?.passed === true && deployment.packageCheck.report.counts.verifiedEntries === 30447, 'ACTUAL_PACKAGECHECK_REQUIRED');
  assert.equal(deployment.softwareTotals?.files, 30448, 'DEPLOYED_FILES'); assert.equal(deployment.softwareTotals?.bytes, 3848758592, 'DEPLOYED_BYTES');
  assert.equal(deployment.nativeLifecycleInvoked, false, 'DEPLOYMENT_MUST_BE_NOMODEL'); assert.equal(deployment.ocrInvoked, false, 'DEPLOYMENT_OCR_FORBIDDEN');
  assert.equal(deployment.mainProcess.stderrBytes, 0, 'SELFCHECK_STDERR_MUST_BE_EMPTY');
  assertOrdinaryToken(deployment.identity, 'sid');
  assert.ok(Array.isArray(deployment.ownerReadback) && deployment.ownerReadback.length === 15
    && deployment.ownerReadback.every(row => row.ownerSid === 'S-1-5-21-2495684262-3924623351-999977332-1001'), 'DEPLOYED_OWNER_READBACK');
  assert.equal(native?.status, 'PASS_NATIVE_ISOLATION_PREFLIGHT_ONLY', 'ACTUAL_NATIVE_NOMODEL_PASS_REQUIRED');
  assert.equal(native.candidateScope, 'r4-component', 'ACTUAL_NATIVE_SCOPE'); assert.equal(native.noModelOnly, true, 'ACTUAL_NOMODEL_ONLY');
  assert.equal(native.completeCandidate, false, 'NATIVE_COMPONENT_ONLY'); assert.equal(native.cleanup, true, 'ACTUAL_NATIVE_CLEANUP_REQUIRED');
  assert.equal(native.candidate?.installRoot, SOFTWARE_GUEST, 'NATIVE_ROOT'); assert.equal(native.candidate?.softwareManifestSha256, SOFTWARE_SHA, 'NATIVE_MANIFEST');
  assert.equal(native.candidatePinAudit?.hostSha256, HOST_SHA, 'NATIVE_HOST_PIN'); assert.equal(native.candidatePinAudit?.policySha256, POLICY_SHA, 'NATIVE_POLICY_PIN');
  assertOrdinaryToken(native.token, 'targetUserSid');
  assert.ok(native.outcome?.passed && native.outcome.cleanupConfirmed && native.outcome.naturalHostExit
    && native.outcome.hostExitCode === 0 && native.outcome.forcedTermination === false, 'ACTUAL_NATIVE_LIFECYCLE_REQUIRED');
  assert.equal(review?.schemaVersion, 1, 'REVIEW_SCHEMA'); assert.equal(review.task, FIXED.task, 'REVIEW_TASK');
  assert.equal(review.reviewed, true, 'INDEPENDENT_REVIEW_REQUIRED'); assert.equal(review.blockingFindings, 0, 'REVIEW_BLOCKERS');
  for (const key of ['assemblerSha256', 'metadataModuleSha256', 'entryManifestSha256', 'outerRecordsSha256', 'softwareRecordsSha256', 'preparationSha256']) assert.equal(review[key], pins[key], 'REVIEW_PIN_' + key);
  return true;
}
function assertOrdinaryToken(token, sidKey) {
  assert.ok(token && token.identity === 'DESKTOP-NTBK127\\小李' && token.userProfile === 'C:\\Users\\小李'
    && token[sidKey] === 'S-1-5-21-2495684262-3924623351-999977332-1001'
    && token.sessionId === 1 && token.userInteractive === true && token.tokenElevation === false
    && token.isInRoleAdministrator === false && token.tokenIntegrityRid === 8192, 'ORDINARY_TOKEN_REQUIRED');
}

export async function buildReviewedR4Candidate() {
  // Fixed filenames only. Check approval and actual receipts before source work,
  // metadata writes or creation of the full output ZIP.
  const names = ['root-approved-build.json', 'actual-deployment.json', 'actual-native-nomodel.json', 'independent-review.json'];
  assert.ok(names.every(name => existsSync(join(FIXED.evidence, name))), 'ACTUAL_NOMODEL_AND_INDEPENDENT_REVIEW_REQUIRED');
  const raw = names.map(name => readSmall(join(FIXED.evidence, name)));
  const [approval, deployment, native, review] = raw.map(parseJson);
  const rawEntries = readSmall(join(FIXED.evidence, 'entry-manifest.json'));
  const rawOuter = readSmall(join(FIXED.evidence, 'outer-records.json'));
  const rawSoftware = readSmall(join(FIXED.evidence, 'software-records.json'));
  const rawPreparation = readSmall(join(FIXED.evidence, 'preparation.json'));
  const pins = { assemblerSha256: sha(readSmall(fileURLToPath(import.meta.url))), metadataModuleSha256: sha(readSmall(join(REPO, 'tools/wb08/r4-candidate-metadata.mjs'))),
    entryManifestSha256: sha(rawEntries), outerRecordsSha256: sha(rawOuter), softwareRecordsSha256: sha(rawSoftware), preparationSha256: sha(rawPreparation),
    deploymentReceiptSha256: sha(raw[1]), nativeReceiptSha256: sha(raw[2]), independentReviewSha256: sha(raw[3]) };
  validateBuildGate({ approval, deployment, native, review, pins });
  assert.ok(!existsSync(FIXED.output) && !existsSync(FIXED.output + '.sha256.txt'), 'NEW_OUTPUT_REQUIRED');
  const component = componentBytes(), software = parseJson(rawSoftware), outerRows = parseJson(rawOuter), preparation = parseJson(rawPreparation);
  assert.equal(preparation.status, 'PREPARED_METADATA_NOT_BUILT_OR_ACCEPTED', 'PREPARATION_STATUS');
  assert.equal(software.length, 30448, 'PREPARED_SOFTWARE_COUNT'); assert.equal(outerRows.length, 27, 'PREPARED_OUTER_COUNT');
  const entries = software.map(row => {
    assert.ok(same(Object.keys(row).sort(), ['bytes', 'crc', 'path', 'role', 'sha256']), 'PREPARED_SOFTWARE_SCHEMA');
    return { name: PREFIX + row.path, source: join(FOUR.includes(row.path) ? FIXED.overlayRoot : FIXED.baseRoot, row.path), bytes: row.bytes, crc: row.crc, sha256: row.sha256 };
  });
  for (const row of outerRows) entries.push({ name: OUTER + '/' + row.path, source: join(FIXED.evidence, 'outer', row.path), bytes: row.bytes, crc: row.crc, sha256: row.sha256 });
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  assertR4Names(entries.map(row => row.name));
  const contentRecord = row => ({ name: row.name, bytes: row.bytes, crc: row.crc, sha256: row.sha256 });
  assert.ok(same(entries.map(contentRecord), parseJson(rawEntries).map(contentRecord)), 'PREPARED_ENTRY_MAP_DRIFT');
  const helper = await import('./r4-candidate-metadata.mjs');
  const preparedOuter = helper.prepareR4Outer({ originalOuter: loadOriginalOuter(), sourceEvidence: { componentManifest: component } });
  for (const row of outerRows) assert.ok(same(pin(preparedOuter.outer.get(row.path)), pinFromRow(row)), 'PREPARED_OUTER_DRIFT');
  // Exclusive final name; failed files remain. No path-based publication rename
  // or unlink. Only independent locked-stream readback creates a success receipt.
  await writeStreamZip({ output: FIXED.output, entries });
  const receipt = await verifyWrittenZip({ zipPath: FIXED.output, entries, evidenceDirectory: join(FIXED.evidence, 'full-readback') });
  const supplement = helper.prepareR4VmSupplement({ candidateZipSha256: receipt.sha256, preparedOuter });
  const supplementRoot = join(FIXED.evidence, 'vm-supplement'); assert.ok(!existsSync(supplementRoot), 'NEW_SUPPLEMENT_REQUIRED'); mkdirSync(supplementRoot);
  const supplementEntries = [];
  for (const [path, data] of supplement) {
    const target = join(supplementRoot, 'files', path); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, data, { flag: 'wx' });
    supplementEntries.push({ name: 'WB08-VM补充工具-R4-20261113/' + path, data, ...measureBuffer(data, 'store') });
  }
  const supplementZip = join(supplementRoot, 'WB08-VM补充工具-R4-20261113.zip');
  await writeStreamZip({ output: supplementZip, entries: supplementEntries });
  writeFileSync(FIXED.output + '.sha256.txt', Buffer.from(receipt.sha256 + '  ' + FIXED.output.split(/[\\/]/u).at(-1) + '\n'), { flag: 'wx' });
  const result = { ...receipt, task: FIXED.task, vmSupplement: { path: supplementZip, ...pin(readSmall(supplementZip)) },
    noModelReceiptSha256: pins.nativeReceiptSha256, independentReviewSha256: pins.independentReviewSha256,
    sourceManifestSchemaChanged: false, modelBudgetChanged: false, actualBusinessAcceptance: false };
  writeFileSync(join(FIXED.evidence, 'full-carrier-receipt.json'), json(result), { flag: 'wx' }); return result;
}
export function runCli(args = process.argv.slice(2)) {
  if (!args.length) throw Error('ACTUAL_NOMODEL_AND_INDEPENDENT_REVIEW_REQUIRED');
  assert.ok(args.length === 1 && ['--prepare', '--build-reviewed'].includes(args[0]), 'FIXED_R4_COMMAND_REQUIRED');
  return args[0] === '--prepare' ? prepareR4Candidate() : buildReviewedR4Candidate();
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { const result = await runCli(); process.stdout.write(JSON.stringify(result, null, 2) + '\n'); }
  catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
}

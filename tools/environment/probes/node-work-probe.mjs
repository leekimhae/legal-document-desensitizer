// The Node side of the T09.2 offline probe: the real path broker and the real
// atomic write, inside a child whose sockets are refused.
//
// The subject is not a stub.  `PathBroker.exe` is the checked-in native binary
// the application itself uses, the workspace layout is the shipped one, and the
// file that is written and hashed is a real file on disk.  If any of those had
// ever reached for the network - a licence check, a telemetry call, a model
// lookup - it would now fail with ENETUNREACH and be counted.
//
// Usage: node --require <net_guard.cjs> node-work-probe.mjs <work-dir> <out-file>

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import net from 'node:net';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const [work, out] = process.argv.slice(2);
if (!work || !out) {
  process.stderr.write('usage: node-work-probe.mjs <work-dir> <out-file>\n');
  process.exit(2);
}

const guard = globalThis.__netGuard;
const attempts = () => (guard ? guard.attempts.length : -1);

// `pathToFileURL`, not a joined path: a bare `C:\...` specifier is not a valid
// ESM URL scheme, and the loader rejects it - which would have looked like the
// probe measuring nothing rather than like a harness defect.
const load = (relativePath) => import(pathToFileURL(join(root, relativePath)).href);
const { plainDirectory } = await load('desktop/electron/workspace/layout.ts');
const { atomicWrite } = await load('desktop/electron/workspace/atomic-file.ts');
const { NativePathBroker } = await load('desktop/electron/paths/native-broker.ts');

const document = { mode: 'offline-node' };
const broker = new NativePathBroker();
try {
  await mkdir(work, { recursive: true });
  const workspace = await plainDirectory(join(work, '案件工作区'), true);
  for (const name of ['00_任务配置', '01_原始材料', '02_解析中间产物', '03_实体与映射', '04_审计与恢复', '05_发布暂存']) {
    await plainDirectory(join(workspace, name), true);
  }
  const target = join(workspace, '00_任务配置', '任务配置.json');
  const first = JSON.stringify({ caseId: 'T092SYNTHETIC', enabled: ['phone', 'id_card'] });
  await atomicWrite(target, first, 'create');
  const info = await broker.inspect(target);
  const digest = await broker.hash(target, { identity: info.identity, maxBytes: 1024 });
  document.hashMatchesFilesystemHash =
    digest === createHash('sha256').update(first, 'utf8').digest('hex');
  document.identityRoundTripped = /^[0-9a-f]{8}:[0-9a-f]{16}$/.test(info.identity);
  const readBack = (await broker.read(target, { identity: info.identity, maxBytes: 1024 })).toString('utf8');
  const second = JSON.stringify({ caseId: 'T092SYNTHETIC', enabled: ['phone'] });
  await atomicWrite(target, second, 'replace');
  document.atomicCreateAndReplace =
    readBack === first && (await readFile(target, 'utf8')) === second;
  document.workspaceUnderWorkDirectory = relative(work, workspace).replaceAll('\\', '/') === '案件工作区';
} catch (error) {
  document.workError = String(error && error.code ? error.code : error).slice(0, 120);
}
await broker.close();

document.connectionAttemptsDuringWork = attempts();
let denied = false;
try {
  // The control: trip the guard on purpose.  Without it, "zero attempts" is
  // indistinguishable from a guard that was never loaded.
  net.connect({ host: '1.1.1.1', port: 80 });
} catch { denied = true; }
const afterControl = attempts();
document.connectionAttemptsAfterControl = afterControl;
// Kept apart on purpose: "refused" is a fact about the network, and only
// "the guard counted it" can tell a live guard from an absent one.
document.controlAttemptWasRefused = denied;
document.guardCountedTheControlAttempt = afterControl - document.connectionAttemptsDuringWork === 1;
document.guardLoaded = Boolean(guard);
document.guardSeams = guard ? guard.reading().seams : [];
document.guardPatches = guard ? guard.reading().patches.length : 0;
document.workCompleted = Boolean(document.atomicCreateAndReplace && document.hashMatchesFilesystemHash
  && document.identityRoundTripped && !document.workError);

// A second, independent record of the same count: the guard writes one on exit
// and this one is the probe's own.  They disagree if either was bypassed.
await writeFile(out, JSON.stringify(document, null, 2) + '\n', 'utf8');
process.stdout.write('READING ' + JSON.stringify(document) + '\n');

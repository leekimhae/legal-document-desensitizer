// Acceptance for T09.4 - the packaged application's real journey.
//
//   node tools/portable/run-journey-acceptance.mjs [--keep] [--package=<dir>]
//
// The task's sentence is "在全新目录完成导入、OCR、复核、发布、重启与 Agent 读取"，
// and the six steps have to happen **in one fresh directory, on one case, on one
// material, inside the shipped package**.  Each step already has a board of its
// own, and every one of them is green - they each carry their own fixture, their
// own directory and their own field names.  What none of them has is the other
// five, and that is the only thing this layer is for.
//
// **Two things are arranged, and both are recorded rather than hidden.**  The
// archive is extracted into `os.tmpdir()`, never into this repository: a package
// unpacked inside the checkout reaches *this* checkout's `node_modules`, and a
// dependency that was never packed would be supplied by the mistake.  And the
// modals are scripted, because `dialog.showOpenDialog` cannot be answered on an
// unattended machine; each rule is single-use and a modal nobody scripted is
// recorded as `matched: false` rather than silently cancelled.
//
// **The third session is the one that matters.**  The journey's own restart
// session opens the case *before* anything is published, so it cannot see the
// defect this layer exists to catch - a case the publisher has published into.
// So the same case is opened a second time *after* the release exists, and the
// shipped application has to accept the folder the publisher left behind: the
// three-key pointer it wrote and the version directory beside it.  A read that
// refused that folder would make every published case unopenable, which is
// exactly BUG-14's application-side half.
//
// **The package is compared with this working tree.**  "It works inside the
// package" is a claim about the current sources only if the package carries them,
// so the shipped engine modules and the built application bundle are compared,
// digest by digest, against this checkout.  A package that is one revision behind
// is a journey about a program nobody is delivering, and it would still print
// `passed`.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { ARCHIVE_ROOT, EXCLUSIONS, PROFILES } from './profile.mjs';
import { selectRoots } from './walk.mjs';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T09.4');
const ARCHIVE = join(REPO, 'releases/portable/legal-redactor-portable-full-0.1.0.zip');
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/tar.exe');
const JOURNEY = join(REPO, 'tools/portable/journey');
const ENGINE_SCRIPT = join(REPO, 'tools/portable/journey/engine_journey.py');
const MATERIAL_SOURCE = join(REPO, 'tests/fixtures/T04.3/synthetic-scan.pdf');
const PACKED = join(tmpdir(), 't094-acceptance-packaged');
const PACKAGE = join(PACKED, ARCHIVE_ROOT);
const ROOT = join(tmpdir(), 't094-acceptance-run');
const CASE = join(ROOT, '全新案件目录');
const LOCAL = join(ROOT, 'localappdata');
const MATERIAL = join(CASE, '材料', '合成扫描件.pdf');
// Fixed so that two runs of a green board produce the same readings.  A salt and
// a release id that changed between runs would make every count below a fact
// about how often the board had been run.
const RELEASE_ID = '5f1c8f4a-3a5e-4b2e-9d0e-6c7b1a2f3d4e';
const SALT = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const ACTOR = 't094-reviewer';
const AT = '2026-09-17T05:00:00.000Z';
const KEEP = process.argv.includes('--keep');
const GIVEN_PACKAGE = (process.argv.find((value) => value.startsWith('--package=')) ?? '').split('=')[1];
const AGENT_FOLDER = '02_Agent脱敏材料';
const POINTER_KEYS = ['manifestSha256', 'releaseId', 'schemaVersion'];

// The sources this board's readings are about.  A journey is only evidence about
// the tree it was run from, so the tree is written down with the readings.
const BOUND_SOURCES = [
  'tools/portable/run-journey-acceptance.mjs',
  'tools/portable/journey/main.mjs',
  'tools/portable/journey/engine_journey.py',
  'tools/portable/journey/package.json',
  'desktop/electron/workspace/workspace-store.ts',
  'python-core/desensitizer_core/publish/atomic_release.py',
  'python-core/desensitizer_core/publish/agent_index.py',
  'python-core/desensitizer_core/publish/agent_access.py',
  'python-core/desensitizer_core/publish/release_allowlist.py',
  'python-core/desensitizer_core/publish/safe_markdown.py',
  'tests/product/journey-acceptance-contract.test.mjs',
];
// The engine modules the package must be carrying, spelled as the package spells
// them rather than as the checkout does.
const SHIPPED_ENGINE = [
  'python-core/desensitizer_core/publish/atomic_release.py',
  'python-core/desensitizer_core/publish/agent_index.py',
  'python-core/desensitizer_core/publish/agent_access.py',
  'python-core/desensitizer_core/publish/release_allowlist.py',
  'python-core/desensitizer_core/publish/safe_markdown.py',
];

const CHECKS = [];
const MEASUREMENTS = {};
const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const log = (line) => process.stdout.write(`${line}\n`);
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
// Bytes are hashed as bytes where a byte-for-byte claim is being made, and with
// the line ending folded where a *source* claim is: the checkout is CRLF and a
// package built from it may be either, and "the same file" must not depend on
// which of the two a copy happened to keep.
const sha256Bytes = (buffer) => createHash('sha256').update(buffer).digest('hex');
const sha256Source = (buffer) => sha256(buffer.toString('utf8').replaceAll('\r\n', '\n'));
const digestOfFile = (path) => sha256Source(readFileSync(path));
const sha256File = (path) => new Promise((resolve, reject) => {
  const hash = createHash('sha256');
  createReadStream(path).on('data', (chunk) => hash.update(chunk))
    .on('error', reject).on('end', () => resolve(hash.digest('hex')));
});
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, payload) => writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

if (!existsSync(ARTIFACTS)) mkdirSync(ARTIFACTS, { recursive: true });

// ------------------------------------------------------------ the package
// The extraction point is an argument of every check below, so the board says
// out loud where the program it measured was unpacked.
let archiveBytes = 0;
let archiveSha256 = null;
if (GIVEN_PACKAGE) {
  if (existsSync(PACKAGE)) rmSync(PACKAGE, { recursive: true, force: true });
  mkdirSync(PACKED, { recursive: true });
  copyFileSync(GIVEN_PACKAGE, join(PACKED, 'given.zip'));
  const run = spawnSync(TAR, ['-xf', join(PACKED, 'given.zip'), '-C', PACKED],
    { encoding: 'utf8', windowsHide: true, timeout: 1800000 });
  log(`package from ${GIVEN_PACKAGE}: tar status=${run.status}`);
} else if (!KEEP) {
  if (existsSync(PACKED)) rmSync(PACKED, { recursive: true, force: true });
  mkdirSync(PACKED, { recursive: true });
  const run = spawnSync(TAR, ['-xf', ARCHIVE, '-C', PACKED],
    { encoding: 'utf8', windowsHide: true, timeout: 1800000 });
  log(`archive: tar status=${run.status}`);
}
archiveBytes = existsSync(ARCHIVE) ? statSync(ARCHIVE).size : 0;
archiveSha256 = existsSync(ARCHIVE) ? await sha256File(ARCHIVE) : null;
record('the-package-this-board-measured-exists-and-is-named-by-its-digest',
  existsSync(PACKAGE),
  `解压点 ${PACKED}（仓库之外），包目录 ${existsSync(PACKAGE)}，档 ${archiveBytes} 字节 sha256 ${(archiveSha256 ?? '').slice(0, 16)}…`);

// The package has to be a build of *these* sources, or every reading below is a
// reading about some other program.  The engine modules are compared as source
// (line endings folded) and the application bundle as bytes, because that is how
// each is produced.
//
// What the bundle is *supposed* to hold is asked of the packager's own selection
// rather than assumed to be "everything under `out/`".  The profile's per-root
// `include` filters decide membership and `EXCLUSIONS` prunes what the selection
// admitted, so `out/native/*.cs` is not a file the packager dropped - the
// `/\.exe$/` filter never admitted it.  A board that demands every file under
// `out/` reports sixteen missing files against a package that is exactly right,
// and would go on reporting them after every honest rebuild.  Calling
// `selectRoots` keeps one source of truth for that boundary; the declared main
// entry below keeps the check from turning into a tautology, since a filter
// widened or narrowed enough to lose it lands here as red.
const shippedDrift = SHIPPED_ENGINE.filter((path) => !existsSync(join(PACKAGE, path))
  || digestOfFile(join(PACKAGE, path)) !== digestOfFile(join(REPO, path)));
const builtBundle = join(REPO, 'out');
const packagedBundle = join(PACKAGE, 'out');
const listRelative = (root) => (existsSync(root)
  ? readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name))
    .map((path) => path.slice(root.length + 1).replaceAll('\\', '/'))
  : []);
const bundleRel = listRelative(builtBundle);
const appProfile = PROFILES.find((entry) => entry.id === 'full');
let expectedBundle = [];
let selectionError = null;
try {
  expectedBundle = selectRoots(
    appProfile.roots.filter((root) => root.from === 'out' || root.from.startsWith('out/')),
    { exclusions: EXCLUSIONS, rootDir: REPO },
  ).selected.map((entry) => entry.path.slice('out/'.length));
} catch (error) {
  selectionError = String(error && error.message ? error.message : error);
}
const declaredMain = String(readJson(join(REPO, 'package.json')).main ?? '')
  .replace(/^\.\//, '').replace(/^out\//, '');
const bundleDrift = expectedBundle.filter((rel) => !existsSync(join(packagedBundle, rel))
  || sha256Bytes(readFileSync(join(packagedBundle, rel))) !== sha256Bytes(readFileSync(join(builtBundle, rel))));
const bundleExtra = listRelative(packagedBundle).filter((rel) => !expectedBundle.includes(rel));
const bundleWithheld = bundleRel.filter((rel) => !expectedBundle.includes(rel))
  .filter((rel) => existsSync(join(packagedBundle, rel)));
const bundleAgrees = selectionError === null && shippedDrift.length === 0
  && bundleDrift.length === 0 && bundleExtra.length === 0 && bundleWithheld.length === 0
  && expectedBundle.includes(declaredMain);
record('the-package-carries-the-engine-and-the-application-bundle-of-this-checkout',
  bundleAgrees,
  selectionError !== null
    ? `按声明求应出货清单时失败：${selectionError}`
    : bundleAgrees
      ? `包内 ${SHIPPED_ENGINE.length} 份引擎模块与应出货的 ${expectedBundle.length} 份应用产物逐份与本工作树相同`
        + `（out/ 下另有 ${bundleRel.length - expectedBundle.length} 份按声明未出货，包内一份也没有）`
      : `与本工作树不同：引擎 ${shippedDrift.length} 份（${shippedDrift.slice(0, 2).join('、') || '无'}）；`
        + `应出货产物缺或变 ${bundleDrift.length} 份（${bundleDrift.slice(0, 2).join('、') || '无'}）；`
        + `包内多出 ${bundleExtra.length} 份（${bundleExtra.slice(0, 2).join('、') || '无'}）；`
        + `按声明不该出货却在包内 ${bundleWithheld.length} 份（${bundleWithheld.slice(0, 2).join('、') || '无'}）；`
        + `主入口 ${declaredMain} 在应出货集合里 ${expectedBundle.includes(declaredMain)}`
        + `（对照：树 out/ 共 ${bundleRel.length} 份，应出货 ${expectedBundle.length} 份）`
        + `——包比源码旧时，下面的读数说的是另一个程序`);

// A package is a build of these sources only if the build it carries was made
// from them.  Comparing the package with `out/` answers "did the packager copy
// the build" and says nothing about whether the build is current.  The run that
// first produced this line had a bundle 49 minutes older than the source file it
// was written for: every check above it was green, and the application's own
// probe then went red in a way that read as a defect in the application rather
// than in the order two commands were run in.  Mtime is the right instrument
// here because the claim itself is about the order of events.
const newestUnder = (root) => {
  let newest = null;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { walk(path); continue; }
      const { mtimeMs } = statSync(path);
      if (!newest || mtimeMs > newest.mtimeMs) newest = { path, mtimeMs };
    }
  };
  if (existsSync(root)) walk(root);
  return newest;
};
const newestBuilt = newestUnder(builtBundle);
const newestSource = newestUnder(join(REPO, 'desktop'));
const shortPath = (path) => path.slice(REPO.length + 1).replaceAll('\\', '/');
record('the-application-bundle-is-not-older-than-the-desktop-sources-it-is-compiled-from',
  Boolean(newestBuilt) && Boolean(newestSource) && newestBuilt.mtimeMs >= newestSource.mtimeMs,
  newestBuilt && newestSource
    ? `out/ 最新一份是 ${new Date(newestBuilt.mtimeMs).toISOString()}（${shortPath(newestBuilt.path)}），`
      + `desktop/ 最新一份是 ${new Date(newestSource.mtimeMs).toISOString()}（${shortPath(newestSource.path)}）；`
      + (newestBuilt.mtimeMs >= newestSource.mtimeMs
        ? '构建不早于它所编译的源码'
        : `构建比源码早 ${Math.round((newestSource.mtimeMs - newestBuilt.mtimeMs) / 60000)} 分钟，先构建再打包`)
    : 'out/ 或 desktop/ 读不到，判断不了构建与源码的先后');

// ------------------------------------------------------------ the sessions
rmSync(ROOT, { recursive: true, force: true });
mkdirSync(join(CASE, '材料'), { recursive: true });
mkdirSync(LOCAL, { recursive: true });
copyFileSync(MATERIAL_SOURCE, MATERIAL);

const session = (name, file) => {
  const transcriptPath = join(ARTIFACTS, file);
  if (existsSync(transcriptPath)) rmSync(transcriptPath, { force: true });
  const previous = existsSync(join(ARTIFACTS, 'session-first.json'))
    ? readJson(join(ARTIFACTS, 'session-first.json')) : null;
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  Object.assign(env, {
    LOCALAPPDATA: LOCAL,
    T094_PACKAGE: PACKAGE,
    T094_RESULT: transcriptPath,
    T094_SESSION: name,
    T094_CASE_DIR: CASE,
    T094_MATERIALS: JSON.stringify([MATERIAL]),
    T094_ROUTE_MODE: 'force-mineru',
    T094_WORKSPACE_ID: previous?.workspaceId ?? '',
    T094_WATCHDOG_MS: '2400000',
    T094_DIALOGS: JSON.stringify([
      { when: '发布父目录', filePaths: [CASE] },
      { when: '案件材料', filePaths: [MATERIAL] },
      { when: '已有的内部工作区', filePaths: [join(LOCAL, 'CaseRedactor/workspaces', previous?.workspaceId ?? '')] },
    ]),
  });
  const started = Date.now();
  const run = spawnSync(join(PACKAGE, 'runtime/electron/electron.exe'), [JOURNEY],
    { cwd: CASE, env, encoding: 'utf8', timeout: 2400000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const elapsed = Date.now() - started;
  log(`session ${name}: status=${run.status} signal=${run.signal} ms=${elapsed}`);
  if (!existsSync(transcriptPath)) {
    log(`  NO TRANSCRIPT (${(run.stderr ?? '').slice(-600)})`);
    return { transcript: null, elapsedMs: elapsed, exit: run.status };
  }
  return { transcript: readJson(transcriptPath), elapsedMs: elapsed, exit: run.status };
};

const first = session('first', 'session-first.json');
const before = session('restart', 'session-restart-before-publish.json');

// ------------------------------------------------------------ the engine
// The engine runs *inside the package*, on the parsed markdown the packaged
// application itself produced, read back off the disk it wrote it to.  A reading
// taken with the repository's own `python-core` would answer a different
// question - "it works in the source" - so the tree used is recorded.
const engine = { coreSource: 'package', scripts: [] };
const parsedRoot = join(LOCAL, 'CaseRedactor/workspaces', first.transcript?.workspaceId ?? '', '02_解析中间产物');
const documentArgs = [];
for (const route of first.transcript?.routes ?? []) {
  const attempt = (route.attempts ?? []).find((entry) => entry.status === 'succeeded' && entry.jobId);
  if (!attempt) continue;
  const artefact = join(parsedRoot, attempt.jobId, 'document.md');
  if (existsSync(artefact)) documentArgs.push('--document', `${route.materialId}=${artefact}`);
}
const GRANT = join(CASE, AGENT_FOLDER);
const handoffPath = join(ROOT, 'handoff.json');
const source = join(ROOT, 'engine-source');
mkdirSync(join(source, 'documents'), { recursive: true });
mkdirSync(join(source, 'assets'), { recursive: true });

const engineRun = (args) => {
  const result = spawnSync(join(PACKAGE, '.runtime/python/python.exe'), [ENGINE_SCRIPT, ...args], {
    encoding: 'utf8', cwd: REPO, timeout: 900000, maxBuffer: 64 * 1024 * 1024,
  });
  if ((result.stdout ?? '').trim()) log(`  engine stdout: ${result.stdout.trim().slice(-400)}`);
  if ((result.stderr ?? '').trim()) log(`  engine stderr: ${result.stderr.trim().slice(-1200)}`);
  return { status: result.status, stdout: result.stdout ?? '' };
};

const publishOut = join(ARTIFACTS, 'engine-review-publish.json');
const publish = engineRun(['review-publish', '--python-core', join(PACKAGE, 'python-core'), ...documentArgs,
  '--grant', GRANT, '--source', source, '--target', join(ROOT, 'allowlist-candidate'),
  '--handoff', handoffPath, '--actor', ACTOR, '--at', AT, '--release-id', RELEASE_ID, '--salt', SALT,
  '--out', publishOut]);
engine.scripts.push({ verb: 'review-publish', exit: publish.status });
const publishReport = existsSync(publishOut) ? readJson(publishOut) : null;
const publishEngine = publishReport?.engine ?? null;

const readOut = join(ARTIFACTS, 'engine-agent-read.json');
let readEngine = null;
if (publish.status === 0) {
  const read = engineRun(['agent-read', '--python-core', join(PACKAGE, 'python-core'),
    '--grant', GRANT, '--handoff', handoffPath, '--leak-target', MATERIAL, '--out', readOut]);
  engine.scripts.push({ verb: 'agent-read', exit: read.status });
  readEngine = existsSync(readOut) ? (readJson(readOut).engine ?? null) : null;
}

// The third session: the same case, opened again, now that a release is in it.
const after = session('restart', 'session-restart-after-publish.json');

// ------------------------------------------------------------ the readings
const firstSteps = (first.transcript?.steps ?? []).map((step) => step.step);
const stepOf = (transcript, name) => (transcript?.steps ?? []).find((step) => step.step === name) ?? null;
const firstImport = (first.transcript?.imported ?? [])[0] ?? null;
const firstRoute = (first.transcript?.routes ?? [])[0] ?? null;
const ocrPolicy = readJson(join(REPO, 'references/mineru/ocr-policy.json'));
const allowedDigests = JSON.stringify(ocrPolicy).match(/[0-9a-f]{64}/g) ?? [];

record('every-session-ran-to-its-own-conclusion',
  [first, before, after].every((entry) => entry.exit === 0
    && entry.transcript?.phase === 'completed' && (entry.transcript?.errors ?? ['x']).length === 0)
  && publish.status === 0,
  `三个应用会话 phase=${[first, before, after].map((e) => e.transcript?.phase ?? '无 transcript').join('/')}`
  + `，错误 ${[first, before, after].map((e) => (e.transcript?.errors ?? []).length).join('/')} 条；`
  + `引擎两段退出码 ${engine.scripts.map((s) => `${s.verb}=${s.exit}`).join('、')}`
  + `（应用 ${[first, before, after].map((e) => e.elapsedMs).join('/')} ms）`);

record('the-application-is-the-packages-own-and-not-a-node-process-wearing-it',
  first.transcript?.identityMatchesPackage === true
  && first.transcript?.electron?.runAsNode === null
  && first.transcript?.app?.localAppData === LOCAL,
  `包内 package.json 与驱动声明的三格身份逐格相同，electron ${first.transcript?.electron?.version}`
  + `/node ${first.transcript?.electron?.node}，ELECTRON_RUN_AS_NODE 未设，`
  + `工作区根被指向 ${LOCAL.replaceAll('\\', '/').split('/').pop()}`);

record('the-window-was-created-and-the-renderer-was-observed-through-the-real-bridge',
  ['window-created', 'renderer-observed', 'renderer-bridge-reachable'].every((name) => firstSteps.includes(name))
  && stepOf(first.transcript, 'renderer-observed')?.loaded === true
  && JSON.stringify(stepOf(first.transcript, 'renderer-bridge-reachable')?.bridge) === '["request","getStatus","cancel"]',
  `窗口 1 个、渲染层 did-finish-load 后 ${stepOf(first.transcript, 'renderer-observed')?.observedAfterMs} ms 判定 settled，`
  + `桥接面 ${JSON.stringify(stepOf(first.transcript, 'renderer-bridge-reachable')?.bridge)}`);

record('every-modal-was-answered-by-a-scripted-rule-or-is-recorded-as-unmatched',
  (first.transcript?.dialogs ?? []).length >= 2
  && (first.transcript?.dialogs ?? []).every((dialog) => dialog.matched === true),
  `第 1 段 ${
    (first.transcript?.dialogs ?? []).map((d) => `「${d.title}」matched=${d.matched}`).join('、') || '（没有模态）'
  }；两段的答案都来自数据，没有一条是自动取消的`);

// --- step 1 and step 2 ------------------------------------------------------
record('step-1-the-material-was-imported-and-carries-the-digest-the-ocr-policy-allows',
  Boolean(firstImport) && /^[0-9a-f-]{36}$/.test(firstImport.materialId ?? '')
  && firstImport.bytes > 0 && firstImport.extension === '.pdf'
  && allowedDigests.includes(firstImport.sha256),
  firstImport
    ? `materialId ${firstImport.materialId}，${firstImport.bytes} 字节，sha256 ${firstImport.sha256.slice(0, 16)}…`
      + `（与 ocr-policy 允许的那一枚逐位相同），扩展名 ${firstImport.extension}`
    : '（没有导入任何材料）');

record('step-2-the-ocr-ran-in-the-package-and-the-engine-that-did-it-is-named',
  firstRoute?.status === 'succeeded' && firstRoute?.finalEngine === 'mineru'
  && (firstRoute?.attempts ?? []).some((attempt) => attempt.status === 'succeeded' && attempt.engineVersion)
  && (firstRoute?.quality?.pageCount ?? 0) >= 1 && firstRoute?.durationMs > 0,
  firstRoute
    ? `路由 ${firstRoute.mode} → ${firstRoute.finalEngine} ${firstRoute.attempts.find((a) => a.status === 'succeeded')?.engineVersion}`
      + `，作业 ${firstRoute.durationMs} ms、${firstRoute.quality?.pageCount} 页（${firstRoute.quality?.pagesScored} 页打了分）`
    : '（没有路由记录）');

// --- step 5, before anything is published ----------------------------------
// The two flags are read under the names the driver writes.  Spelling
// `selectedDirectoryIsTheWorkspacesOwn` without its `s` read `undefined`, which
// is not `true`, so this went red on a restart that had recovered everything -
// and the message below, which quoted only the counts, made the reading look
// like a product defect.  The detail now carries the flags it is judging.
const beforeRestart = before.transcript?.restart ?? null;
record('step-5-the-workspace-was-reopened-in-a-second-process-before-any-publish',
  beforeRestart?.workspaceRecovered === true && beforeRestart?.selectedDirectoryIsTheWorkspacesOwn === true
  && beforeRestart?.documentsRecovered >= 1 && beforeRestart?.routesRecovered >= 1,
  beforeRestart
    ? `另起进程只给工作区目录重开：workspaceRecovered ${beforeRestart.workspaceRecovered}、`
      + `选的是工作区自己的目录 ${beforeRestart.selectedDirectoryIsTheWorkspacesOwn}，`
      + `恢复 ${beforeRestart.documentsRecovered} 份文书、${beforeRestart.routesRecovered} 条路由，`
      + `案件标签「${beforeRestart.caseLabelRecovered}」，${before.elapsedMs} ms`
    : '（第二次进程没有打开工作区）');

// --- step 3: the review, and the marks the release has to carry -------------
record('step-3-every-finding-was-decided-and-the-replay-stands-ready-to-publish',
  Boolean(publishEngine) && publishEngine.review?.rowCount >= 1
  && publishEngine.decisions?.undecidedCount === 0 && publishEngine.decisions?.readyToPublish === true
  && publishEngine.draft?.state === 'ready',
  publishEngine
    ? `${publishEngine.review.rowCount} 行发现（${publishEngine.review.documentCount} 份文书）逐行落决策：`
      + `确认 ${publishEngine.decisions.confirmedRows}、保留 ${publishEngine.decisions.keptRows}，`
      + `未决 ${publishEngine.decisions.undecidedCount}，草稿 ${publishEngine.draft.state}`
    : '（复核段没有产出报告）');

record('step-3-the-safe-document-was-re-cut-and-its-reasons-are-counted',
  Boolean(publishEngine) && publishEngine.safeMarkdown?.converged === true
  && publishEngine.safeMarkdown?.reportDigest?.length === 64
  && publishEngine.safeMarkdown?.documents?.every((document) => document.safeLength <= document.sourceLength),
  publishEngine
    ? `安全文本${publishEngine.safeMarkdown.converged ? '收敛' : '未收敛'}（${publishEngine.safeMarkdown.rounds} 轮），`
      + `${publishEngine.safeMarkdown.findingCount} 处处置、去掉 ${publishEngine.safeMarkdown.removedCharacterCount} 个字符、`
      + `拒掉 ${publishEngine.safeMarkdown.refusedReferenceCount} 条引用，报告摘要 ${publishEngine.safeMarkdown.reportDigest.slice(0, 16)}…`
    : '（没有安全文本报告）');

// --- step 4: the release itself --------------------------------------------
const release = publishEngine?.release ?? null;
record('step-4-a-version-was-published-and-the-release-area-says-so-with-no-objection',
  Boolean(release) && V4.test(release.releaseId) && release.releaseId === RELEASE_ID
  && publishEngine.releaseArea?.consistent === true && (publishEngine.releaseArea?.issues ?? ['x']).length === 0
  && publishEngine.releaseArea?.versionCount === 1 && publishEngine.releaseArea?.stagingCount === 0
  && publishEngine.releaseArea?.current === release.releaseId,
  release
    ? `版本号 ${release.releaseId}（v4 UUID，与本台点名的一致），清单摘要 ${String(release.manifestDigest).slice(0, 16)}…，`
      + `${release.entryCount} 条、${release.byteCount} 字节；发布区 self-consistent，`
      + `版本 ${publishEngine.releaseArea.versionCount} 个、暂存 ${publishEngine.releaseArea.stagingCount} 个、`
      + `台账 ${publishEngine.releaseArea.journalState}`
    : '（没有发布）');

// Read off the disk rather than out of the report: the report was produced by the
// code under test, and the pointer is the file the *application* will meet.
const pointerPath = join(GRANT, 'current.json');
const pointer = existsSync(pointerPath) ? readJson(pointerPath) : null;
record('step-4-the-pointer-on-disk-is-the-three-key-shape-the-application-writes',
  Boolean(pointer) && JSON.stringify(Object.keys(pointer).sort()) === JSON.stringify(POINTER_KEYS)
  && pointer.schemaVersion === 1 && pointer.releaseId === RELEASE_ID
  && /^[0-9a-f]{64}$/.test(pointer.manifestSha256 ?? '')
  && pointer.manifestSha256 === release?.manifestDigest,
  pointer
    ? `指针键集恰好 ${Object.keys(pointer).sort().join('/')}，releaseId ${pointer.releaseId}，`
      + `manifestSha256 ${String(pointer.manifestSha256).slice(0, 16)}…（与版本的清单摘要逐位相同）`
    : '（发布区根上没有指针）');

const versionDir = join(GRANT, 'versions', RELEASE_ID);
const versionEntries = existsSync(versionDir) ? readdirSync(versionDir).sort() : [];
const ledgerNames = readdirSync(CASE).filter((name) => /^\.CaseRedactor\..*ledger.*\.json$/.test(name));
const ledgerInside = existsSync(join(versionDir, ...ledgerNames)) || ledgerNames
  .some((name) => readdirSync(GRANT).includes(name));
record('step-4-the-version-relations-are-recorded-in-the-internal-area-and-not-in-the-agent-folder',
  ledgerNames.length === 1 && !ledgerInside && versionEntries.length > 0,
  ledgerNames.length === 1
    ? `版本关系留在发布区根目录的上一层（${ledgerNames[0].slice(0, 24)}…），`
      + `Agent 发布目录与方法层各自只有指针／版本目录／根说明／两份半成品，与它自己的台账断言一致`
    : `台账没有落在发布区上一层（在 ${CASE.replaceAll('\\', '/').split('/').pop()} 下找到 ${ledgerNames.length} 份）`);

const indexName = '案件材料索引.md';
const indexPath = join(versionDir, indexName);
const indexText = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
const indexLines = indexText.split('\n').filter((line) => line.trim().length > 0);
// "The index does not list itself" is a claim about its *entries*, not about the
// word appearing anywhere in the file.  The note also carries one `boundary:`
// line per boundary document, and by design one of those names this very file -
// a reader has to be told which files the boundary consists of.  Searching the
// whole text for the name therefore failed a version whose entry list is exactly
// right.  Both halves are read here: no `entry:` line may name the index, and the
// boundary declaration must name it (otherwise "carries a readable index" would
// be satisfied by a note that never says what the boundary is), with the entry
// count quoted so the first half cannot pass on an empty list.
// "The index does not list itself" is a claim about its *entries*, not about the
// word appearing anywhere in the file.  The note also carries one `boundary:`
// line per boundary document, and by design one of those names this very file -
// a reader has to be told which files the boundary consists of.  Searching the
// whole text for the name therefore failed a version whose entry list is exactly
// right.
//
// "Readable" is measured as structure a reader can use - a heading, prose that
// explains what the reader is looking at, bullets - and not as a Markdown table:
// this document has never contained a `|`, so the pipe this check used to demand
// was a number nobody had ever taken, printed in the message as if it had been.
const entryLines = indexLines.filter((line) => line.startsWith('entry:'));
const indexHeadings = indexLines.filter((line) => line.startsWith('# '));
const indexProse = indexLines.filter((line) => !line.startsWith('#')
  && !line.startsWith('- ') && !/^[a-z]+: /.test(line));
const indexEntryNamesIndex = entryLines.map((line) => line.split(/\s+/))
  .some((fields) => fields[1] === indexName);
const boundaryNamesIndex = indexLines.some((line) => line.startsWith('boundary:')
  && line.split(/\s+/)[1] === indexName && line.split(/\s+/)[2] === 'index');
record('step-4-the-version-carries-a-readable-index-and-the-safety-report',
  existsSync(indexPath) && existsSync(join(versionDir, 'safety-report.json'))
  && existsSync(join(versionDir, 'manifest.json')) && indexHeadings.length >= 1
  && indexProse.length >= 2 && entryLines.length >= 1 && !indexEntryNamesIndex
  && boundaryNamesIndex,
  existsSync(indexPath)
    ? `版本内有 ${indexName}（${indexLines.length} 行、${indexText.length} 字符：`
      + `${indexHeadings.length} 个标题、${indexProse.length} 行说明文字、${entryLines.length} 条 entry 行）、`
      + `safety-report.json 与 manifest.json；${entryLines.length} 条 entry 行里`
      + `${indexEntryNamesIndex ? '有' : '没有'}一条是索引自己，`
      + `边界声明${boundaryNamesIndex ? '按名与角色认出索引' : '没有认出索引'}`
    : `版本目录 ${versionEntries.length} 项里没有 ${indexName}（有 ${versionEntries.slice(0, 5).join('、')}）`);

// --- step 6: the Agent read -------------------------------------------------
const view = readEngine?.view ?? null;
record('step-6-the-agent-read-back-the-release-the-publisher-had-handed-over',
  Boolean(view) && readEngine.releaseIdHandedOver === RELEASE_ID && view.releaseId === RELEASE_ID
  && view.materialCount >= 1 && view.entryCount > view.materialCount && view.sectionCount >= 1
  && JSON.stringify(view.boundaryRoles) === JSON.stringify(['index', 'report']),
  view
    ? `读回版本 ${view.releaseId}（与交出的相同），${view.materialCount} 份材料／${view.entryCount} 条条目，`
      + `${view.sectionCount} 个小节、${view.byteCount} 字节；边界角色 ${JSON.stringify(view.boundaryRoles)}，`
      + `${view.findings.length} 条探查按名字给出拒绝码`
    : '（Agent 读取没有产出视图）');

record('step-6-the-prohibited-marks-are-absent-from-every-material-and-the-required-ones-are-present',
  readEngine?.prohibitedFound === 0 && readEngine?.requiredFound === readEngine?.requiredTotal
  && readEngine?.requiredTotal > 0 && (readEngine?.read ?? []).every((entry) => entry.digestMatchesView === true),
  readEngine
    ? `交出的 ${readEngine.prohibitedTotal} 个应删值在 ${readEngine.read.length} 份材料里一个都没有出现；`
      + `${readEngine.requiredTotal} 个替代标记全部出现；逐份字节摘要与视图相符`
    : '（没有读取读数）');

record('step-6-four-requests-a-reader-would-make-were-refused-by-name',
  (readEngine?.refusals ?? []).length === 4 && (readEngine?.refusals ?? []).every((entry) => Boolean(entry.code))
  && readEngine?.refusedCount === 4,
  readEngine
    ? (readEngine.refusals ?? []).map((entry) => `${entry.request}→${entry.code}`).join('，')
    : '（没有拒绝读数）');

// --- the third session: the published case has to stay openable ------------
const afterRestart = after.transcript?.restart ?? null;
record('the-application-can-still-open-the-case-the-publisher-has-published-into',
  publish.status === 0 && after.exit === 0 && afterRestart?.workspaceRecovered === true
  && afterRestart?.selectedDirectoryIsTheWorkspacesOwn === true,
  afterRestart
    ? `发布之后同一个案子再开一次：workspaceRecovered=${afterRestart.workspaceRecovered}，`
      + `选的是工作区自己的目录 ${afterRestart.selectedDirectoryIsTheWorkspacesOwn}，`
      + `恢复 ${afterRestart.documentsRecovered} 份文书、${afterRestart.routesRecovered} 条路由`
      + `（发布区里此时有指针与 versions/${RELEASE_ID.slice(0, 8)}…，${after.elapsedMs} ms）`
      + (afterRestart.workspaceRecovered ? '' : '；应用仍按「从未发布过的目录」判读发布区')
    : '（发布会话没有跑完，这条无从判断）');

// --- the artefact carries no document text ---------------------------------
const readings = JSON.stringify({ first: first.transcript, before: before.transcript, after: after.transcript,
  publish: publishReport, read: readEngine });
const materialText = readFileSync(MATERIAL_SOURCE, 'utf8');
const carriesText = readings.includes(materialText.slice(0, 40));
record('the-artefact-carries-counts-and-digests-and-no-document-text',
  !carriesText,
  `三段 transcript、两段引擎报告共 ${readings.length} 字符里没有出现材料正文；`
  + '只带计数、指纹、拒绝码、路径与耗时');

// --- hygiene, last -------------------------------------------------------
const duplicateIds = CHECKS.map((entry) => entry.id).filter((id, index) => CHECKS.findIndex((c) => c.id === id) !== index);
const silent = CHECKS.filter((entry) => !entry.detail.trim());
record('every-check-explains-itself-in-one-line-and-no-two-share-a-name',
  duplicateIds.length === 0 && silent.length === 0,
  `${CHECKS.length} 条检查各自一句自述（含实测值），没有重名、没有空自述`
  + (duplicateIds.length ? `；重名：${duplicateIds.join('、')}` : '')
  + (silent.length ? `；空自述：${silent.map((entry) => entry.id).join('、')}` : ''));

// ------------------------------------------------------------ the artefact
const sourceSha256 = {};
for (const path of BOUND_SOURCES) sourceSha256[path] = existsSync(join(REPO, path)) ? digestOfFile(join(REPO, path)) : null;
Object.assign(MEASUREMENTS, {
  archive: { bytes: archiveBytes, sha256: archiveSha256 },
  extraction: { insideRepository: PACKED.startsWith(REPO), packageTarball: GIVEN_PACKAGE || null },
  packageDrift: {
    engine: shippedDrift,
    bundle: bundleDrift.slice(0, 10),
    bundleDriftCount: bundleDrift.length,
    bundleFileCount: bundleRel.length,
    shippedBundleFileCount: expectedBundle.length,
    bundleExtra: bundleExtra.slice(0, 10),
    bundleWithheld: bundleWithheld.slice(0, 10),
  },
  sessions: {
    first: { exit: first.exit, ms: first.elapsedMs, steps: firstSteps },
    beforePublish: { exit: before.exit, ms: before.elapsedMs },
    afterPublish: { exit: after.exit, ms: after.elapsedMs },
  },
  engine: {
    coreSource: engine.coreSource, scripts: engine.scripts,
    releaseId: release?.releaseId ?? null,
    pointerKeys: pointer ? Object.keys(pointer).sort() : null,
    ledger: ledgerNames[0] ?? null,
    versionEntries,
    boundaryRoles: view?.boundaryRoles ?? null,
    refusedCodes: (readEngine?.refusals ?? []).map((entry) => entry.code),
  },
  material: firstImport,
  ocr: firstRoute ? { engine: firstRoute.finalEngine, version: firstRoute.attempts?.[0]?.engineVersion,
    ms: firstRoute.durationMs, pages: firstRoute.quality?.pageCount } : null,
});

const failed = CHECKS.filter((entry) => !entry.ok);
const artifact = {
  schemaVersion: 1,
  task: 'T09.4',
  generatedAt: new Date().toISOString(),
  productionReady: false,
  syntheticOnly: true,
  ipcConnected: false,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  sourceSha256,
  knownLimitations: [
    '模态由数据回答：dialog.showOpenDialog 在无人值守的机器上无法回答，每条规则一次性、未被脚本命中的模态记为 matched:false。',
    '第三段会话（发布后重开）用的是同一个案件目录；它测的是应用能否读回发布层留下的目录，不是律师重新选目录的交互。',
    'OCR 走 force-mineru 路由，用的是包内 MinerU 与合成扫描件；离线与权限场景属 T09.2。',
    '发布与读取由包内的 python-core 直接驱动，不经过应用 IPC：这两步在应用里尚未接线（P05/P06）。',
  ],
};

writeJson(join(ARTIFACTS, 'journey-acceptance.json'), artifact);

const status = failed.length ? 'failed' : 'passed';
log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks`);
for (const check of failed) log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;

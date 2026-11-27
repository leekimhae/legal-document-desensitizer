// T09.3 portable ZIP: what goes into the archive, what stays out, and what the
// delivery document is allowed to claim about either.
//
// The task book asks for three things in one row - "应用与固定运行时封装，解压
// 即可启动，文档说明体积和硬件需求" - and this file is the declaration half of
// all three.  Every list below is a claim that something else measures:
//
//   * PROFILES says which files on this machine are *packaged*; the packager
//     walks those roots and the acceptance re-walks them, so "the archive is
//     complete" is a comparison and not a sentence.
//   * EXCLUSIONS says what is deliberately left out. EXPECTED_BITING_EXCLUSIONS
//     names the rules that the normal source tree must exercise, and both
//     directions of that set are checked. Optional residues remain covered by
//     targeted selection tests.
//   * REQUIREMENTS says what the package needs from a machine.  A hardware
//     requirement is the easiest sentence in software to write and the hardest
//     to falsify, so every entry has to name where its number came from, and an
//     entry that has never been validated as a floor has to say so.
//
// The profiles exist because of a risk this project registered at P00: the
// MinerU model and runtime are large, so the answer is a light/full strategy
// rather than one number.  `core` is built and measured here; `full` is measured
// from whatever is on the disk and is never built by this board.

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const TASK = 'T09.3';
export const SCHEMA_VERSION = 1;

/**
 * The one machine type this package is built for, as the PE header spells it.
 * Declared here rather than next to its reader because `REQUIREMENTS` cites it.
 */
export const MACHINE = '0x8664';
export const MACHINE_NAME = 'AMD64';

/** The task book row this board answers, in the book's own words. */
export const TASK_BOOK = 'docs/产品设计与分阶段任务书.md';

/** The archive sits in a release directory that is never committed. */
export const ARCHIVE_DIR = 'releases/portable';
export const ARCHIVE_STEM = 'legal-redactor-portable';

/**
 * One enclosing directory inside the archive, so that "解压" produces a single
 * folder rather than scattering a few hundred files into whatever directory the
 * lawyer happened to select.
 */
export const ARCHIVE_ROOT = 'CaseRedactor-Paddle';

export const PRODUCT_NAME = '法律文书脱敏助手';

/** Generated files, all written by the packager at the archive root. */
export const MANIFEST_NAME = '便携清单.json';
export const README_NAME = '使用说明.txt';
export const NOTICE_NAME = 'THIRD-PARTY-NOTICES.md';
export const LAUNCHER_EXE_NAME = '法律文书脱敏助手.exe';
export const LAUNCHER_NAME = 'start-portable.cmd';
export const SELFCHECK_NAME = '自检.cmd';
export const APP_MANIFEST_NAME = 'package.json';
/** Where the launcher lands inside the archive, and its source in this repo. */
export const LAUNCHER_IN_ARCHIVE = 'tools/portable-start.mjs';
export const LAUNCHER_SOURCE = 'tools/portable/portable-start.mjs';
/** The application's own entry point, as Electron reads it from package.json. */
export const APP_ENTRY = 'out/main/index.js';

/** Closed set of roles.  A size breakdown by role is a reading, not a guess. */
export const ROLES = [
  'app',
  'native',
  'engine',
  'runtime',
  'dependency',
  'basis',
  'license',
  'launcher',
  'generated',
];

/**
 * The packages the application's *own build output* imports by name.
 *
 * `out/` is not self-contained.  electron-vite leaves the packages it finds in
 * `dependencies` as bare specifiers, so `out/main/index.js` and the chunk beside
 * it contain `import "zod"` and `from "zod"` rather than inlined code.  The first
 * version of this archive shipped `out/` without them, and the packaged
 * application did not start at all: with an unresolved import in the main process
 * Electron raises a native "A JavaScript error occurred in the main process"
 * dialog and waits for a click, so the symptom is a *hang with no output* rather
 * than a crash - which is how a launch check that only looks for an error message
 * would have called it a pass.
 *
 * Three different things measure this list, because it is the one part of the
 * package that a reader cannot see from the directory listing:
 *
 *   * the packager refuses to build when the specifiers its own *selected* output
 *     imports are not exactly this set;
 *   * the acceptance re-derives the set from the archive's copies of `out/**` and
 *     requires every one of them to resolve inside the archive, entry included;
 *   * the launch smoke only passes if the application really imports them.
 *
 * `node_modules/<name>` is a pnpm symlink into `node_modules/.pnpm/`.  Walking it
 * follows the link, so what ships is the real package rather than a link into a
 * store the reader does not have.
 */
export const APP_RUNTIME_DEPENDENCIES = ['zod'];

/**
 * Entry names that a *declared* dependency legitimately contributes, and which the
 * `workspace-residue` rule must therefore not catch.
 *
 * The residue rule exists because an archive assembled from a working tree can
 * pick up a whole `node_modules/` that nobody meant to ship.  That is still
 * forbidden; what is allowed is exactly the enumerated closure above, and the
 * acceptance reports how many entries it let through so the allowance is a
 * reading rather than a hole in the rule.
 */
export const ALLOWED_ENTRY_PREFIXES = APP_RUNTIME_DEPENDENCIES
  .map((name) => `node_modules/${name}/`);

/**
 * The application and the runtimes that are fixed *for it*.
 *
 * `out/` is the electron-vite build of `desktop/`; `installationRoot()` in the
 * main process resolves to the directory that contains `out/`, which is why the
 * layout below keeps `out/`, `python-core/` and `.runtime/` at the archive root -
 * these paths are read by the product, not invented here.
 *
 * The engine root carries no `include` filter on purpose.  A `.pyc` cache inside
 * `desensitizer_core` would then be admitted by the selection and removed by the
 * `python-cache` exclusion, which is what makes that exclusion load-bearing: with
 * the rule deleted, an interpreter cache the interpreter itself regenerates would
 * ship.  An `include` that already dropped caches would make the rule a comment.
 */
const APP_ROOTS = [
  { role: 'app', from: 'out/main', to: 'out/main', include: /\.js$/ },
  { role: 'app', from: 'out/preload', to: 'out/preload', include: /\.js$/ },
  { role: 'app', from: 'out/renderer', to: 'out/renderer', include: /\.(js|css|html)$/ },
  { role: 'native', from: 'out/native', to: 'out/native', include: /\.exe$/ },
  { role: 'engine', from: 'python-core/desensitizer_core', to: 'python-core/desensitizer_core' },
  // The embedded interpreter: 3.12.10, win-amd64, 35 files.  `SidecarHost.cs`
  // launches `<install>/.runtime/python/python.exe`, so the destination keeps that
  // exact spelling.
  { role: 'runtime', from: '.runtime/python', to: '.runtime/python' },
  // Electron's own distribution, carried so the machine's Node or Electron is
  // never consulted.  It is the largest part of the archive by bytes and one of
  // the smallest by file count.
  { role: 'runtime', from: 'node_modules/electron/dist', to: 'runtime/electron' },
  // Integrity inputs the product reads before it imports anything.  These are the
  // two locks the native host verifies the runtime trees against; without them the
  // host refuses to prepare a job, so they are payload and not documentation.
  {
    role: 'basis',
    from: 'references/runtime/python-3.12.10-embed-amd64.files.json',
    to: 'references/runtime/python-3.12.10-embed-amd64.files.json',
  },
  {
    role: 'basis',
    from: 'references/markitdown/runtime-lock.json',
    to: 'references/markitdown/runtime-lock.json',
  },
  // The application's external dependencies, dereferenced out of pnpm's store by
  // walking the symlink rather than by copying the link.
  ...APP_RUNTIME_DEPENDENCIES.map((name) => ({
    role: 'dependency',
    from: `node_modules/${name}`,
    to: `node_modules/${name}`,
  })),
  { role: 'license', from: 'references/licenses', to: 'references/licenses' },
  { role: 'license', from: 'references/licenses/THIRD-PARTY-NOTICES.md', to: NOTICE_NAME },
  { role: 'launcher', from: 'out/native/PortableLauncher.exe', to: LAUNCHER_EXE_NAME },
];

/**
 * What the `full` profile adds: the MarkItDown dependency tree (the import
 * channel's parser dependencies) and the offline PaddleOCR CPU runtime/models.
 */
const FULL_ONLY_ROOTS = [
  { role: 'runtime', from: '.runtime/markitdown-0.1.7', to: '.runtime/markitdown-0.1.7' },
  { role: 'runtime', from: '.runtime/paddleocr-cpu', to: '.runtime/paddleocr-cpu' },
  { role: 'basis', from: 'references/paddle', to: 'references/paddle' },
  { role: 'license', from: 'references/markitdown/NOTICE.md', to: 'references/markitdown/NOTICE.md' },
  { role: 'license', from: 'references/markitdown/sbom.cdx.json', to: 'references/markitdown/sbom.cdx.json' },
  { role: 'license', from: 'references/markitdown/licenses', to: 'references/markitdown/licenses' },
];

export const PROFILES = [
  {
    id: 'core',
    label: '精简档',
    summary: '应用与它自己的运行时；起得来、扫得动，不含解析器依赖树与 OCR 运行时',
    built: true,
    roots: APP_ROOTS,
    // Named here so the document cannot silently become a promise that the light
    // archive carries the longer channels.
    without: [
      { path: '.runtime/markitdown-0.1.7', why: 'MarkItDown 依赖树（导入通道的解析依赖）' },
      { path: '.runtime/paddleocr-cpu', why: 'PaddleOCR CPU 运行时与离线模型（OCR 通道）' },
    ],
  },
  {
    id: 'full',
    label: '完整档',
    summary: '精简档加解析器依赖树与 PaddleOCR CPU 运行时及离线模型，用于完整用户旅程',
    built: false,
    roots: [...APP_ROOTS, ...FULL_ONLY_ROOTS],
    without: [],
  },
];

/**
 * Exclusion rules, applied after the per-root `include` selection.
 *
 * The last five exist because a release archive is assembled from a working
 * tree, and a working tree contains things that were true only while somebody
 * was working in it.
 */
export const EXCLUSIONS = [
  {
    id: 'legacy-ocr-backend',
    pattern: /(^|\/)(mineru_adapter|mineru_scored)\.py$/,
    why: '历史后端源码保留在仓库用于追溯；离线产品仅加载 PaddleOCR',
  },
  {
    id: 'python-cache',
    pattern: /(^|\/)__pycache__(\/|$)|\.py[co]$/,
    why: '解释器缓存随解释器版本变化，不是发布内容',
  },
  {
    id: 'diagnostics',
    pattern: /(^|\/)(MineruDiagnostic\.exe|diagnose-prepare\.mjs)$|\.diagnostic\.cs$/,
    why: '诊断构建产物：产品源码在任何运行路径上都不引用它们',
  },
  {
    id: 'acceptance-entrypoints',
    pattern: /(^|\/)([A-Za-z0-9-]+-)?acceptance(-[A-Za-z0-9]+)?\.(js|cjs|mjs|html)$/,
    why: '验收入口：只有验收台会加载它们，发布包里属于测试构件',
  },
  {
    id: 'build-log',
    pattern: /\.log$/,
    why: '运行期日志：Electron 分发里那份 debug.log 是构建机上留下的',
  },
  { id: 'os-junk', pattern: /(^|\/)(Thumbs\.db|desktop\.ini|\.DS_Store)$/, why: '操作系统残留' },
  { id: 'editor-backup', pattern: /\.(bak|orig|rej|tmp|temp|swp)$/, why: '编辑器与合并残留' },
  { id: 'vcs', pattern: /(^|\/)\.git($|\/)/, why: '仓库元数据' },
  { id: 'source-map', pattern: /\.map$/, why: '源码映射：运行不需要，且会把源码带进发布包' },
  {
    id: 'dependency-types',
    pattern: /\.(ts|mts|cts)$/,
    why: 'TypeScript 源码与 .d.ts 声明：只有编译器会读，这个包不带编译器',
  },
];

/**
 * The exclusion rules that are supposed to match something on this disk.
 *
 * Measured in both directions: a rule that bites but is not declared means
 * somebody added a rule without saying what it was for; a rule declared here
 * that no longer bites means this list is out of date or the tree changed.
 * `build-log` stays an exclusion but is not expected to bite: Electron may leave
 * `debug.log` after a diagnostic run, while a clean dependency install has none.
 */
export const EXPECTED_BITING_EXCLUSIONS = [
  'legacy-ocr-backend',
  'python-cache',
  'acceptance-entrypoints',
  'dependency-types',
];

/**
 * Residue that must never appear in the archive, expressed as names rather than
 * as rules - these are the things a reader would look for first, and they are
 * checked against the archive itself rather than against the tree it came from.
 */
export const FORBIDDEN_ENTRY_PATTERNS = [
  {
    id: 'legacy-ocr-payload',
    pattern: /(^|\/)\.runtime\/(mineru[^/]*(\/|$)|paddleocr-cpu\/(?:packages|python\/Lib\/site-packages)\/(torch(vision|audio|gen)?|functorch|mineru(_vl_utils)?)([./-]|$))/i,
  },
  { id: 'python-cache', pattern: /(^|\/)__pycache__(\/|$)|\.py[co]$/ },
  { id: 'test-corpus', pattern: /(^|\/)(tests?|fixtures?|__fixtures__)(\/|$)/i },
  { id: 'secret-ish', pattern: /(^|\/)(\.env|\.npmrc|\.netrc|id_rsa|.*\.pem|.*\.pfx|.*\.key)$/i },
  // `node_modules` is still forbidden wholesale - the allowance is the declared
  // dependency closure only, and the acceptance subtracts it by name rather than
  // by weakening this pattern.
  { id: 'workspace-residue', pattern: /(^|\/)(node_modules|\.pnpm-store|\.runtime\/tmp|\.t0[0-9]\.|artifacts)(\/|$)/ },
  { id: 'os-junk', pattern: /(^|\/)(Thumbs\.db|desktop\.ini|\.DS_Store)$/ },
];

const PADDLE_RUNTIME_PREFIX = '.runtime/paddleocr-cpu/';
const PADDLE_WHEEL_PREFIX = `${PADDLE_RUNTIME_PREFIX}python/Lib/site-packages/`;
const MARKITDOWN_RUNTIME_PREFIX = '.runtime/markitdown-0.1.7/';
const VERIFIED_RUNTIME_ALLOWANCES = new WeakMap();

/**
 * Wheel resources can look like project tests or secrets. An exception is valid
 * only for a complete full-profile runtime measured against the reviewed lock's
 * exact bytes. Callers supply archive-measured entry digests, not just names.
 */
function createLockedRuntimeAllowance(runtimePrefix, resourcePrefix, engine,
  {profileId, lockBytes, expectedLockSha256, entries}) {
  if (profileId !== 'full') return new Set();
  const fail = () => { throw Error(`PORTABLE_${engine}_RUNTIME_INVENTORY`); };
  if (!Buffer.isBuffer(lockBytes) || lockBytes.length > 16 * 1024**2
      || !/^[a-f0-9]{64}$/.test(expectedLockSha256)
      || createHash('sha256').update(lockBytes).digest('hex') !== expectedLockSha256) fail();
  let lock;
  try { lock = JSON.parse(lockBytes.toString('utf8')); } catch { fail(); }
  if (lock?.schemaVersion !== 1 || !Array.isArray(lock.files) || !lock.files.length
      || lock.files.length > 200000 || !Array.isArray(entries)) fail();
  const index = (records, prefix = '') => {
    const result = new Map(), folded = new Set();
    for (const record of records) {
      if (!record || typeof record.path !== 'string' || !record.path
          || record.path.split('/').some(part => !part || part === '.' || part === '..'
            || [...part].some(character => character.charCodeAt(0) < 32)
            || /[\\:<>"|?*]/.test(part) || /[ .]$/.test(part))
          || !Number.isSafeInteger(record.bytes) || record.bytes < 0
          || !/^[a-f0-9]{64}$/.test(record.sha256)) fail();
      const path = prefix + record.path;
      if (folded.has(path.toLowerCase())) fail();
      folded.add(path.toLowerCase()); result.set(path, record);
    }
    return result;
  };
  const expected = index(lock.files, runtimePrefix);
  const actual = index(entries.filter(record => record?.path?.startsWith(runtimePrefix)));
  if (actual.size !== expected.size) fail();
  for (const [path, record] of expected) {
    const measured = actual.get(path);
    if (!measured || measured.bytes !== record.bytes || measured.sha256 !== record.sha256) fail();
  }
  const files = new Set([...expected.keys()].filter(path => path.startsWith(resourcePrefix)));
  const allowance = Object.freeze({size: files.size});
  VERIFIED_RUNTIME_ALLOWANCES.set(allowance, files);
  return allowance;
}

export function createPaddleRuntimeAllowance(input) {
  return createLockedRuntimeAllowance(PADDLE_RUNTIME_PREFIX, PADDLE_WHEEL_PREFIX, 'PADDLE', input);
}

export function createMarkitdownRuntimeAllowance(input) {
  return createLockedRuntimeAllowance(MARKITDOWN_RUNTIME_PREFIX, MARKITDOWN_RUNTIME_PREFIX, 'MARKITDOWN', input);
}

/** Only reviewed wheel test/certificate resources receive the narrow waiver. */
export function forbiddenEntryHits(name, ...pinnedRuntimeAllowances) {
  const rootPrefix = `${ARCHIVE_ROOT}/`;
  const path = name.startsWith(rootPrefix) ? name.slice(rootPrefix.length) : name;
  const pinnedWheel = pinnedRuntimeAllowances.some(allowance => VERIFIED_RUNTIME_ALLOWANCES.get(allowance)?.has(path));
  return FORBIDDEN_ENTRY_PATTERNS.filter(rule => rule.pattern.test(path)
    && !(pinnedWheel && (rule.id === 'test-corpus' || rule.id === 'secret-ish'))).map(rule => rule.id);
}

/**
 * Hardware requirements.  `kind` separates two different sentences:
 *
 *   minimum  - "below this it will not work".  Every one of these names where its
 *              number came from, and every measurable one is satisfied by the
 *              machine that produced the evidence.
 *   advisory - "this is what we measured on".  It carries no floor, and it says
 *              so, because an advisory that reads like a floor is a guarantee
 *              nobody made.
 *
 * `probe` names the reading that answers the entry, so the acceptance cannot
 * satisfy a requirement with a sentence alone.  There is deliberately no short
 * `label`: a second human-readable field would be a second place for a number to
 * live, and the document renders `statement` itself.
 *
 * `source` is what a reader can open to check the requirement.  Where the
 * repository states a *family* and the board needs a *number* to compare
 * against, the number is not smuggled into the citation: `source` quotes the
 * line that exists, and `floorSource: 'board-policy'` says the number is this
 * board's operationalisation of it.  A citation that quietly covers a number
 * nobody wrote is the failure mode this field pair exists to prevent.
 */
export const REQUIREMENTS = [
  {
    id: 'os',
    kind: 'minimum',
    statement: '操作系统：Windows 10 / 11（64 位）',
    // The task book declares a *family* - "Windows 10/11" - and nothing finer.
    // The build number below is this board's operationalisation of that family
    // (1809, the first build still serviced for this product's target audience),
    // and it is labelled as such rather than passed off as a citation: the
    // citation covers the family, `floorSource` says where the number came from.
    source: { kind: 'repo-line', file: TASK_BOOK, contains: '目标平台：Windows 10/11' },
    floorSource: 'board-policy',
    probe: 'os-version',
    declaredAtLeast: '10.0.17763',
    floorValidated: true,
  },
  {
    id: 'arch',
    kind: 'minimum',
    statement: '处理器：x86-64（AMD64）',
    // Not a citation: read out of the PE headers of the executables *inside the
    // package*, so the claim is about what shipped rather than about intent.
    source: { kind: 'package-measurement', probe: 'pe-machine', expected: MACHINE_NAME },
    probe: 'pe-machine',
    floorValidated: true,
  },
  {
    id: 'disk',
    kind: 'minimum',
    // The hole is filled from the archive's own measurement, so the sentence in
    // the document cannot drift away from the bytes that shipped.
    statement: '磁盘：解压后至少占 <unpacked-bytes> 字节，另需空间放材料副本与工作室',
    source: { kind: 'package-measurement', probe: 'unpacked-bytes' },
    probe: 'unpacked-bytes',
    floorValidated: true,
  },
  {
    id: 'memory',
    kind: 'advisory',
    // No number in the document, on purpose: the machine that built the package
    // is not the reader's machine, and a builder's memory size printed under
    // "需求" is precisely the advisory-that-reads-like-a-floor this file warns
    // about.  The reading exists; it lives in the acceptance artifact.
    statement: '内存：本机实测通过；未在低配机器上校验下限',
    source: { kind: 'machine-measurement', probe: 'machine-memory' },
    probe: 'machine-memory',
    floorValidated: false,
  },
  {
    id: 'cpu',
    kind: 'advisory',
    statement: '处理器核数：本机实测通过；未在少核机器上校验下限',
    source: { kind: 'machine-measurement', probe: 'machine-cores' },
    probe: 'machine-cores',
    floorValidated: false,
  },
];

/**
 * Facts the in-archive `使用说明.txt` has to state, re-derived by the acceptance
 * from the archive rather than read off the document.
 *
 * The document is written by the packager, so a hand edit is the only way its
 * numbers can stop being the archive's numbers - which is exactly what the
 * `facts` block exists to make visible.
 */
export const INSTRUCTION_FACT_KEYS = [
  'profile',
  'archive-root',
  'entries',
  'unpacked-bytes',
  'electron-version',
  'python-version',
  'app-version',
];

export const FACTS_BEGIN = '===== 本包实测（自动生成，请勿手改）=====';
export const FACTS_END = '===== 本包实测结束 =====';

/**
 * The seams at which the package either works or does not, each one named by the
 * thing that reads it rather than by the directory it happens to sit in.
 *
 * Two entries were removed from the first draft of this list, both because the
 * archive was right and the list was wrong:
 *
 *   * `python-core/desensitizer_core/__init__.py` does not exist.  The engine is
 *     a namespace package, so the first version of this list named a marker file
 *     that no interpreter ever looks for.  The modules that *are* imported are
 *     named instead, and the launcher's self-check proves they resolve by running
 *     a real job against them.
 *   * `out/native/SidecarHost.exe` was missing while `mineru_worker.py` was
 *     absent altogether.  Both are named by `SidecarHost.cs`, which combines
 *     `<install>/python-core/desensitizer_core/sidecar_worker.py`, so a package
 *     without them starts a window and then cannot open a document.
 */
export const REQUIRED_ENTRIES = [
  APP_MANIFEST_NAME,
  MANIFEST_NAME,
  README_NAME,
  NOTICE_NAME,
  LAUNCHER_EXE_NAME,
  LAUNCHER_NAME,
  SELFCHECK_NAME,
  LAUNCHER_IN_ARCHIVE,
  APP_ENTRY,
  'runtime/electron/electron.exe',
  '.runtime/python/python.exe',
  // The application's external dependency, at the two paths that decide whether
  // `import "zod"` resolves at all: the manifest Node reads to find the package,
  // and the ESM entry its `exports` map lands on.  Written as literals rather than
  // composed from `APP_RUNTIME_DEPENDENCIES`, so that adding a dependency without
  // naming its seams is a red check instead of a list that quietly grows.
  'node_modules/zod/package.json',
  'node_modules/zod/index.js',
  'out/native/SidecarHost.exe',
  'python-core/desensitizer_core/sidecar_worker.py',
  'python-core/desensitizer_core/stdio_runtime.py',
  'python-core/desensitizer_core/sensitive/__init__.py',
  'python-core/desensitizer_core/sensitive/scan.py',
  'python-core/desensitizer_core/sensitive/categories.py',
  'references/runtime/python-3.12.10-embed-amd64.files.json',
  'references/markitdown/runtime-lock.json',
];

/**
 * The entries no profile root selects, because the packager produces them.
 *
 * `composed: true` means there is no file on this disk to compare against - the
 * bytes are written here - and `fromTotals` says whether those bytes depend on
 * the two totals, which is why two of them can only be filled in by the fixed
 * point.  `composed: false` means the entry is a byte-for-byte copy of a file in
 * this repository that lives outside every packaged root, so it *is* comparable
 * against the disk and is compared.
 *
 * The list is load-bearing in both directions.  The packager builds its generated
 * entries *from* it - an entry cannot exist without a declaration - and the
 * acceptance excludes exactly these paths when it checks the manifest against the
 * tree, so a declaration cannot exist without an entry either.
 */
export const NON_ROOT_ENTRIES = [
  {
    path: APP_MANIFEST_NAME,
    role: 'generated',
    composed: true,
    fromTotals: false,
    why: 'Electron 读取的极简清单：main／version／type 三个字段，其余字段描述的是本仓库而不是这个包',
  },
  {
    path: LAUNCHER_NAME,
    role: 'generated',
    composed: true,
    fromTotals: false,
    why: '双击入口：用包内 Electron 以 Node 模式执行包内启动脚本，不查本机 PATH',
  },
  {
    path: SELFCHECK_NAME,
    role: 'generated',
    composed: true,
    fromTotals: false,
    why: '自检入口：同一条命令加 --self-check',
  },
  {
    path: README_NAME,
    role: 'generated',
    composed: true,
    fromTotals: true,
    why: '使用说明：体积与硬件需求，整包字节数是它必须写对的那个洞',
  },
  {
    path: MANIFEST_NAME,
    role: 'generated',
    composed: true,
    fromTotals: true,
    why: '便携清单：逐条目字节数与摘要，以及整包合计',
  },
  {
    path: LAUNCHER_IN_ARCHIVE,
    role: 'launcher',
    composed: false,
    source: LAUNCHER_SOURCE,
    why: '启动脚本本体：从仓库复制，字节必须与仓库一致',
  },
];

/**
 * The document's fact rows, in one place.
 *
 * The names are the contract between three files that are otherwise free to drift
 * apart: `INSTRUCTION_FACT_KEYS` is the list the acceptance reads back, and this
 * function is the only thing that writes it.  The first version looked up a
 * camel-case `unpackedBytes` while declaring a hyphenated `unpacked-bytes`, and
 * the row shipped empty - a document claiming a hole filled with nothing.  So the
 * bag is built, not spelled: `validatePlan` requires its keys to be exactly
 * `INSTRUCTION_FACT_KEYS`, in both directions.
 */
export function factBag({ profile, entries, unpackedBytes, electron, python, appVersion }) {
  return {
    profile,
    'archive-root': ARCHIVE_ROOT,
    entries: String(entries),
    'unpacked-bytes': String(unpackedBytes),
    'electron-version': electron,
    'python-version': python,
    'app-version': appVersion,
  };
}

/**
 * The complete import list of the in-archive launcher.
 *
 * Declared rather than left implicit because "解压即可启动" is a claim about what
 * the launcher needs, and its dependency set is the cheapest part of that claim
 * to falsify: the acceptance parses the launcher's own `import` lines and
 * requires the set to be exactly this one.  That makes a new dependency a red
 * check rather than a silent addition to what ships.
 *
 * It is a static reading, and the limitation list says so: it establishes what
 * the launcher imports, not what it does at run time.
 */
export const LAUNCHER_MODULES = [
  'node:child_process', 'node:crypto', 'node:fs', 'node:path', 'node:url',
];

/** Specifiers a launcher that must not open a socket is forbidden to import. */
export const FORBIDDEN_LAUNCHER_MODULES = [
  'node:net', 'node:http', 'node:https', 'node:dns', 'node:tls', 'node:dgram',
];

/**
 * Compression policy: a family is stored only when deflating it was *measured*
 * to save under 5%.
 *
 * Measured on this machine at level 9, family by family:
 *
 *   .pak  58 files  65.1 MB - resources.pak 992/1000, chrome_100_percent.pak
 *          966/1000, locales/*.pak                        -> store
 *   .zip   1 file    3.8 MB - python312.zip 987/1000      -> store
 *
 * Everything else is deflated, and the two decisions a reader would guess wrong
 * are the largest ones.  `electron.exe` is 234.0 MB and deflates to 104.0 MB
 * (443/1000); 14 `.dll` total 56.4 MB -> 23.1 MB (409/1000); `icudtl.dat`
 * 10.9 MB -> 4.8 MB (443/1000); the 20.5 MB `LICENSES.chromium.html` -> 2.1 MB
 * (103/1000).  Treating the executables as "already compressed" because they
 * look like binaries would have produced a 389 MB archive instead of a 201 MB
 * one - so "looks like a binary" is exactly the rule this list is not.
 *
 * Two families are deliberately absent, and both absences are load-bearing.
 * `.asar` would look like a member of this list; `resources/default_app.asar` is
 * 111,073 bytes and deflates to 781/1000, a 21.9% saving, which fails the same 5%
 * test its neighbours pass.  `.png` is absent because nothing in this package is
 * a PNG: a compression rule for a family that never occurs is a comment, and the
 * acceptance refuses a `STORE_EXTENSIONS` entry that no shipped file exercises.
 */
export const STORE_EXTENSIONS = ['.pak', '.zip'];

/** Every family above, as the acceptance reads them back out of the archive. */
export const STORE_FAMILY_MEASUREMENTS = {
  '.pak': { files: 58, bytes: 65067783, note: 'resources.pak 992/1000, chrome_100_percent.pak 966/1000' },
  '.zip': { files: 1, bytes: 3835482, note: 'python312.zip 987/1000' },
};

export function profileById(id) {
  const profile = PROFILES.find((entry) => entry.id === id);
  if (!profile) throw Error(`unknown profile: ${id}`);
  return profile;
}

export function isStored(relativePath) {
  const lower = relativePath.toLowerCase();
  return STORE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/** Archive entry name for a package-relative path. */
export function archiveNameFor(relativePath) {
  return `${ARCHIVE_ROOT}/${relativePath}`;
}

/** The task book's own words for this row, and the three deliverables it names. */
export function taskBookRow(source) {
  const text = source ?? readFileSync(new URL(`../../${TASK_BOOK}`, import.meta.url), 'utf8');
  const row = text.split(/\r?\n/).find((line) => new RegExp(`^\\|\\s*${TASK.replace('.', '\\.')}\\s*\\|`).test(line));
  if (!row) throw Error('TASK_BOOK_ROW_MISSING');
  const columns = row.split('|');
  const cell = (columns[3] ?? '').trim();
  const head = cell.slice(cell.indexOf('：') + 1);
  return { row: row.trim(), cell, deliverables: head.split('，').map((part) => part.trim()).filter(Boolean) };
}

/** What this board declares it delivers, in the same three parts. */
export const DELIVERABLES = ['应用与固定运行时封装', '解压即可启动', '文档说明体积和硬件需求'];

/** Archive file name for a profile. */
export function archiveFileFor(profileId, version) {
  return `${ARCHIVE_STEM}-${profileId}-${version}.zip`;
}

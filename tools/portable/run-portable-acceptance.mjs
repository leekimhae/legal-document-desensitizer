// T09.3 acceptance: the portable ZIP.
//
// The task book's row asks for three things at once - "应用与固定运行时封装，解压
// 即可启动，文档说明体积和硬件需求" - and each of the three is the kind of
// sentence that is easy to write and hard to falsify:
//
//   * "封装" is satisfied by a directory listing.  So the question here is not
//     whether the files are present but whether the archive is a *pure function*
//     of the tree it names: the same inputs must produce the same bytes, and the
//     payload must reproduce every digest the archive states about itself.
//   * "解压即可启动" is satisfied by an README.  So the launcher is actually run,
//     by the runtime that travelled with the package, from a directory produced
//     by unzipping a Windows user's own extractor - and the application itself is
//     started, from that directory, with the machine's own Node and Python
//     deliberately unreachable.
//   * "文档说明体积和硬件需求" is satisfied by prose.  So every number and every
//     requirement in `使用说明.txt` is re-derived here from the archive and from
//     the shipped executables' own headers, and the requirement that has never
//     been validated as a floor is required to say so.
//
// Two things this file refuses to do.  It does not type `status`: the value is
// aggregated from `checks`.  And it does not accept "no output" as "no failure":
// the launcher has to reach its own conclusion line, because a child that dies
// before printing is indistinguishable from a child that found nothing wrong -
// the trap that made a category rename look like a clean run in T09.1.
//
// Usage:
//   node tools/portable/run-portable-acceptance.mjs --plan   # read-only
//   node tools/portable/run-portable-acceptance.mjs          # builds and measures

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { cpus, release as osRelease, tmpdir, totalmem, version as osVersion } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { dependencyClosureIn, javascriptUnder, relativeClosureIn, specifiersAcross } from './deps.mjs';
import { appInfo, buildPortable, composeArchive } from './build-portable.mjs';
import * as P from './profile.mjs';
import { readCentralDirectory, readEntry, peImage } from './zip-read.mjs';
import { selectRoots } from './walk.mjs';
import { windowsPowerShellEnvironment } from './windows-powershell.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TASK_BOOK = P.TASK_BOOK;
const ARTIFACT_DIR = join(ROOT, 'artifacts/T09.3');
const ARTIFACT = join(ARTIFACT_DIR, 'portable-acceptance.json');
/**
 * Where the archive is unpacked for the launch checks: the operating system's own
 * temporary directory, deliberately *not* inside this repository.
 *
 * A package unpacked inside the repository can still resolve the application's
 * external dependencies, because Node walks up from `out/main/index.js` until it
 * finds a `node_modules` and the repository has one.  The first version of this
 * board extracted into `.runtime/`, which meant an archive carrying no
 * dependencies at all would have started, reached the ready marker, and been
 * recorded as satisfying 「解压即可启动」 while a real user's extraction would have
 * shown an error dialog.  `the-unpacked-package-cannot-reach-this-repositorys-dependencies`
 * is what keeps this root out there.
 */
const SCRATCH_ROOT = join(tmpdir(), 't093-portable');
const BUILT_PROFILE = P.PROFILES.find((profile) => profile.built).id;
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/tar.exe');
const POWERSHELL = 'powershell.exe';
/** The smoke hook the main process already has: it loads a window, says so and
 *  quits.  Reusing it means "解压即可启动" is measured through the product's own
 *  start-up path rather than through a mode invented for this board. */
const SMOKE_MARKER = '{"event":"t01.1-ready","mode":"production"}';
/** Two retries: enough that an intermittent Chromium GPU abort in the build
 *  sandbox cannot decide this reading, few enough that a package which truly
 *  cannot start still fails inside the board's lifetime. */
const SMOKE_ATTEMPTS = 3;

/**
 * The readings a `REQUIREMENTS` entry can be answered by.  Declared as data so
 * that `validatePlan` can refuse a requirement whose probe nobody implemented,
 * instead of that requirement quietly becoming unmeasured.
 */
const PROBES = {
  'os-version': '本机 os.release()／os.version()，与任务书声明的 Windows 下限逐位比较',
  'pe-machine': '压缩包载荷里每个 .exe 的 PE 头：机器类型、可选头魔术与位数',
  'unpacked-bytes': '压缩包内每个条目的解压字节之和，与清单声明值比较',
  'machine-memory': '本机 os.totalmem()',
  'machine-cores': '本机 os.cpus().length',
};

const checks = [];
const redactions = [];

const check = (id, passed, detail) => { checks.push({ id, passed: Boolean(passed), detail }); };

/** Line-ending normalised, the digest rule the rest of this project binds with. */
const sha256Normalised = (path) => createHash('sha256')
  .update(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), 'utf8').digest('hex');

/** Byte-exact digest, for payloads: a zip carries bytes, not lines. */
const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const ABSOLUTE = /[A-Za-z]:[\\/][^\s"']*|\\\\[^\s"']+/;

/** Replace any absolute path with a placeholder, and remember that we did. */
function guarded(key, value) {
  if (typeof value === 'string') {
    if (ABSOLUTE.test(value)) { redactions.push(key); return '<redacted: absolute path>'; }
    return value;
  }
  if (Array.isArray(value)) return value.map((entry, index) => guarded(`${key}[${index}]`, entry));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, guarded(`${key}.${name}`, entry)]));
  }
  return value;
}

const failureCode = (error) => (error && typeof error === 'object' && 'code' in error
  ? String(error.code) : String(error));

function runChild(program, args, options = {}) {
  return spawnSync(program, args, { encoding: 'utf8', windowsHide: true, ...options,
    ...(program === POWERSHELL ? { env: windowsPowerShellEnvironment(options.env ?? process.env) } : {}) });
}

/**
 * Remove a directory this board owns, through the operating system's own
 * provider rather than through Node's `fs`.
 *
 * Two reasons, and the second is not cosmetic.  A release tree is thousands of
 * files, and this sandbox's bulk-deletion guard terminates a node process that
 * unlinks that many paths in one go - which would look exactly like a harness
 * crash and be reported as a product failure.  PowerShell is not behind that
 * guard, and it is also what a Windows user would use.
 */
function removeOwnedDirectory(path, suffix) {
  const normalized = resolve(path).split(sep).join('/');
  if (!normalized.endsWith(suffix)) throw Error(`refusing to remove ${normalized}`);
  if (!existsSync(path)) return true;
  const result = runChild(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command',
    `Remove-Item -LiteralPath '${path}' -Recurse -Force`], { stdio: 'ignore', timeout: 300000 });
  return result.status === 0 && !existsSync(path);
}

/**
 * Every `node_modules` a module resolved from `start` could reach by walking up.
 *
 * This is the shadowing rule of Node's resolver, written down: an import that the
 * package does not carry is satisfied by the first `node_modules` above it.  The
 * paths are reported relative to this repository, and anything above the
 * repository is collapsed to one label, so the reading is the same sentence on
 * every machine and the artifact stays free of absolute paths.
 */
function reachableNodeModules(start) {
  const found = [];
  let current = resolve(start);
  for (;;) {
    const candidate = join(current, 'node_modules');
    if (existsSync(candidate)) {
      const rel = relative(ROOT, candidate).split(sep).join('/');
      found.push(rel.startsWith('..') ? '<仓库之外的某个上级目录>/node_modules' : rel);
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return found;
}

/** Walk a tree the way a user would check it: every file, every byte. */
async function measureTree(root) {
  let files = 0;
  let bytes = 0;
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) pending.push(path);
      else if (entry.isFile()) { files += 1; bytes += statSync(path).size; }
    }
  }
  return { files, bytes };
}

/** The three-component version comparison the OS floor needs. */
function atLeast(actual, floor) {
  const left = String(actual).split('.').map(Number);
  const right = String(floor).split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

/**
 * A key path lookup that answers "absent" instead of throwing.
 *
 * The launcher's report is written by a different file, in a different process,
 * inside the archive.  If it ever answers with a different shape, this board has
 * to say *which key is missing*: a TypeError thrown here would be reported as a
 * product failure while telling the reader nothing about what the product did.
 * A crash is not a measurement.
 */
const dig = (object, path) => path.split('.')
  .reduce((current, key) => (current == null ? undefined : current[key]), object);

/** The facts block the packager writes, read back out of the archive. */
function readFactsBlock(text) {
  const lines = text.split(/\r?\n/);
  const begin = lines.indexOf(P.FACTS_BEGIN);
  const end = lines.indexOf(P.FACTS_END);
  if (begin === -1 || end === -1 || end < begin) throw Error('使用说明.txt 没有事实行区块');
  const facts = {};
  for (const line of lines.slice(begin + 1, end)) {
    const at = line.indexOf('=');
    if (at === -1) continue;
    facts[line.slice(0, at)] = line.slice(at + 1);
  }
  return { facts, body: lines.slice(0, begin).join('\n') };
}

// ---------------------------------------------------------------------------
// plan
// ---------------------------------------------------------------------------

function plan() {
  const fromTaskBook = P.taskBookRow();
  const profileById = Object.fromEntries(P.PROFILES.map((profile) => [profile.id, profile]));
  return {
    taskCellFromTaskBook: fromTaskBook.cell,
    deliverablesFromTaskBook: fromTaskBook.deliverables,
    deliverablesDeclared: P.DELIVERABLES,
    builtProfileIds: P.PROFILES.filter((profile) => profile.built).map((profile) => profile.id),
    measuredProfileIds: Object.keys(profileById),
    profileRoots: Object.fromEntries(P.PROFILES.map((profile) => [profile.id,
      profile.roots.map((root) => ({ from: root.from, to: root.to, role: root.role }))])),
    profileWithout: Object.fromEntries(P.PROFILES.map((profile) => [profile.id,
      profile.without.map((item) => item.path)])),
    exclusionRuleIds: P.EXCLUSIONS.map((rule) => rule.id),
    expectedBitingExclusionIds: P.EXPECTED_BITING_EXCLUSIONS,
    forbiddenPatternIds: P.FORBIDDEN_ENTRY_PATTERNS.map((pattern) => pattern.id),
    requiredEntryPaths: P.REQUIRED_ENTRIES,
    appRuntimeDependencies: P.APP_RUNTIME_DEPENDENCIES,
    allowedEntryPrefixes: P.ALLOWED_ENTRY_PREFIXES,
    nonRootEntryPaths: Object.fromEntries(P.NON_ROOT_ENTRIES
      .map((entry) => [entry.path, { composed: entry.composed, fromTotals: Boolean(entry.fromTotals) }])),
    storeExtensions: P.STORE_EXTENSIONS,
    requirementIds: P.REQUIREMENTS.map((requirement) => requirement.id),
    requirementProbes: Object.fromEntries(P.REQUIREMENTS
      .map((requirement) => [requirement.id, requirement.probe])),
    requirementKinds: Object.fromEntries(P.REQUIREMENTS
      .map((requirement) => [requirement.id, requirement.kind])),
    requirementFloorValidated: Object.fromEntries(P.REQUIREMENTS
      .map((requirement) => [requirement.id, requirement.floorValidated])),
    instructionFactKeys: P.INSTRUCTION_FACT_KEYS,
    probeIds: [...new Set(P.REQUIREMENTS.map((requirement) => requirement.probe))],
    requirementFloorSources: Object.fromEntries(P.REQUIREMENTS
      .map((requirement) => [requirement.id, requirement.floorSource ?? 'stated-in-the-requirement'])),
    requirementCitations: Object.fromEntries(P.REQUIREMENTS
      .filter((requirement) => requirement.source.kind === 'repo-line')
      .map((requirement) => [requirement.id,
        { file: requirement.source.file, contains: requirement.source.contains }])),
    launcherModules: P.LAUNCHER_MODULES,
    forbiddenLauncherModules: P.FORBIDDEN_LAUNCHER_MODULES,
    extractionTools: ['tar.exe', 'PowerShell Expand-Archive'],
    launchSmokeHook: 'T011_SMOKE=1',
  };
}

function validatePlan(planData) {
  const problems = [];
  const duplicates = (values) => values.filter((value, index, all) => all.indexOf(value) !== index);
  if (JSON.stringify(planData.deliverablesFromTaskBook) !== JSON.stringify(P.DELIVERABLES)) {
    problems.push(`任务书 T09.3 行点名的是 ${JSON.stringify(planData.deliverablesFromTaskBook)}`
      + `（原句「${planData.taskCellFromTaskBook}」），本板块声明的是 ${JSON.stringify(P.DELIVERABLES)}`);
  }
  const duplicatedRules = duplicates(P.EXCLUSIONS.map((rule) => rule.id));
  if (duplicatedRules.length) problems.push(`排除规则 id 重复：${[...new Set(duplicatedRules)].join('、')}`);
  const duplicatedPatterns = duplicates(P.FORBIDDEN_ENTRY_PATTERNS.map((pattern) => pattern.id));
  if (duplicatedPatterns.length) problems.push(`禁忌模式 id 重复：${[...new Set(duplicatedPatterns)].join('、')}`);
  const duplicatedRequirements = duplicates(P.REQUIREMENTS.map((requirement) => requirement.id));
  if (duplicatedRequirements.length) {
    problems.push(`需求 id 重复：${[...new Set(duplicatedRequirements)].join('、')}`);
  }
  const orphanBiting = P.EXPECTED_BITING_EXCLUSIONS
    .filter((id) => !P.EXCLUSIONS.some((rule) => rule.id === id));
  if (orphanBiting.length) problems.push(`声明会咬东西的排除规则不存在：${orphanBiting.join('、')}`);
  const unimplemented = P.REQUIREMENTS
    .filter((requirement) => !(requirement.probe in PROBES))
    .map((requirement) => `${requirement.id}->${requirement.probe}`);
  if (unimplemented.length) problems.push(`需求指向了未实现的读数：${unimplemented.join('、')}`);
  const measuredWithoutFamily = P.STORE_EXTENSIONS
    .filter((extension) => !(extension in P.STORE_FAMILY_MEASUREMENTS));
  if (measuredWithoutFamily.length) {
    problems.push(`存储策略里的扩展名没有实测记录：${measuredWithoutFamily.join('、')}`);
  }
  const rootsWithoutTarget = P.PROFILES
    .flatMap((profile) => profile.roots.filter((root) => !root.to).map((root) => `${profile.id}:${root.from}`));
  if (rootsWithoutTarget.length) problems.push(`档位根目录没有落点：${rootsWithoutTarget.join('、')}`);
  if (P.PROFILES.filter((profile) => profile.built).length !== 1) {
    problems.push('本板块声明构建的档位不是恰好一个，体积读数将无法归属');
  }
  const unknownRoles = P.PROFILES
    .flatMap((profile) => profile.roots.filter((root) => !P.ROLES.includes(root.role))
      .map((root) => `${profile.id}:${root.from}->${root.role}`));
  if (unknownRoles.length) problems.push(`根目录用了未声明的角色：${unknownRoles.join('、')}`);
  if (P.REQUIRED_ENTRIES.some((entry) => !entry || entry.includes('\\'))) {
    problems.push('必含条目里有空项或反斜杠写法，压缩包内一律用正斜杠');
  }
  // The fact rows are written by iterating `INSTRUCTION_FACT_KEYS` and filled from
  // a bag built by `factBag`.  Those two are different files' business, so the only
  // thing keeping them together is this comparison: a key in the list with no bag
  // value ships as an empty row, and a bag key outside the list never ships at all.
  const bagKeys = Object.keys(P.factBag({
    profile: 'x', entries: 0, unpackedBytes: 0, electron: 'x', python: 'x', appVersion: 'x',
  })).sort();
  if (bagKeys.join('|') !== [...P.INSTRUCTION_FACT_KEYS].sort().join('|')) {
    problems.push(`事实行的键与取值的键不是同一集合：声明 ${JSON.stringify([...P.INSTRUCTION_FACT_KEYS].sort())}`
      + `，取值方给出 ${JSON.stringify(bagKeys)}`);
  }
  const composedDeclared = P.NON_ROOT_ENTRIES.filter((entry) => entry.composed);
  const withWhy = composedDeclared.filter((entry) => !entry.why).map((entry) => entry.path);
  if (withWhy.length) problems.push(`有生成的条目没有说明它是干什么的：${withWhy.join('、')}`);
  const withoutTotals = P.NON_ROOT_ENTRIES.filter((entry) => !entry.composed)
    .filter((entry) => !entry.source).map((entry) => entry.path);
  if (withoutTotals.length) {
    problems.push(`有非生成的条目没有说明它从哪个仓库文件复制：${withoutTotals.join('、')}`);
  }
  const nonRootPaths = P.NON_ROOT_ENTRIES.map((entry) => entry.path);
  if (new Set(nonRootPaths).size !== nonRootPaths.length) {
    problems.push('非根目录条目里有重复的路径，清单会写出两条互相矛盾的记录');
  }
  // The packager may only write files this board already names.  The two lists
  // legitimately overlap - an entry can be both "produced here" and "a seam the
  // launcher needs" - so the claim is one-directional and says so.
  const unnamed = nonRootPaths.filter((path) => !P.REQUIRED_ENTRIES.includes(path));
  if (unnamed.length) {
    problems.push(`打包器会写出这些既不是根目录选中、也没有被声明为接缝的文件：${unnamed.join('、')}`);
  }
  // Every declared dependency has to be named as a seam, and every seam that looks
  // like a dependency has to belong to a declared one.  Without the first
  // direction a new dependency ships unnamed; without the second, a seam can point
  // into `node_modules` at a package the board never declared.
  const seamFor = (name) => `node_modules/${name}/package.json`;
  const undeclaredSeams = P.APP_RUNTIME_DEPENDENCIES
    .filter((name) => !P.REQUIRED_ENTRIES.includes(seamFor(name)));
  if (undeclaredSeams.length) {
    problems.push(`这些依赖没有被点名为必含接缝：${undeclaredSeams.map(seamFor).join('、')}`);
  }
  const straySeams = P.REQUIRED_ENTRIES
    .filter((entry) => entry.startsWith('node_modules/'))
    .filter((entry) => !P.APP_RUNTIME_DEPENDENCIES
      .some((name) => entry.startsWith(`node_modules/${name}/`)));
  if (straySeams.length) {
    problems.push(`这些接缝指向未声明的依赖：${straySeams.join('、')}`);
  }
  const strayAllowance = P.ALLOWED_ENTRY_PREFIXES
    .filter((prefix) => !P.APP_RUNTIME_DEPENDENCIES
      .some((name) => prefix === `node_modules/${name}/`));
  if (strayAllowance.length) {
    problems.push(`放行清单里有不对应任何声明依赖的前缀：${strayAllowance.join('、')}`);
  }
  // A number dressed as a citation: the requirement quotes a line, and the
  // number it is compared against does not appear on that line.  Checked here,
  // before anything is built, because it is a fault in the declaration rather
  // than a reading of the archive.
  const floorsWithoutOrigin = P.REQUIREMENTS
    .filter((requirement) => requirement.declaredAtLeast !== undefined
      && requirement.floorSource === undefined)
    .map((requirement) => requirement.id);
  if (floorsWithoutOrigin.length) {
    problems.push(`有下限数字但没有说明它从哪来（floorSource）：${floorsWithoutOrigin.join('、')}`);
  }
  const advisoryFloors = P.REQUIREMENTS
    .filter((requirement) => requirement.kind === 'advisory' && requirement.declaredAtLeast !== undefined)
    .map((requirement) => requirement.id);
  if (advisoryFloors.length) {
    problems.push(`标为「不构成下限」的需求却带着一个下限数字：${advisoryFloors.join('、')}`);
  }
  const unquotable = P.REQUIREMENTS
    .filter((requirement) => requirement.source.kind === 'repo-line')
    .filter((requirement) => !readFileSync(join(ROOT, requirement.source.file), 'utf8')
      .includes(requirement.source.contains))
    .map((requirement) => `${requirement.id} 引用的「${requirement.source.contains}」不在 ${requirement.source.file} 里`);
  if (unquotable.length) problems.push(`需求引用的原文打不开：${unquotable.join('；')}`);
  // The launcher's dependency set is a declaration; a forbidden specifier in it
  // would make the offline claim false before the launcher ever runs.
  const forbiddenInDeclaration = P.LAUNCHER_MODULES.filter((name) => P.FORBIDDEN_LAUNCHER_MODULES.includes(name));
  if (forbiddenInDeclaration.length) {
    problems.push(`启动脚本的依赖声明里含被禁模块：${forbiddenInDeclaration.join('、')}`);
  }
  if (P.EXCLUSIONS.some((rule) => !(rule.pattern instanceof RegExp))) {
    problems.push('排除规则里有不是正则的模式，命中判定将永远为假');
  }
  return problems;
}

// ---------------------------------------------------------------------------
// run
// ---------------------------------------------------------------------------

async function run() {
  const planData = plan();
  const planProblems = validatePlan(planData);
  // A plan that does not validate is a refusal, not a partial run.
  if (planProblems.length) throw new Error(`PLAN_INVALID: ${planProblems.join('；')}`);

  const started = Date.now();
  const profile = P.profileById(BUILT_PROFILE);
  const app = appInfo(ROOT);
  const env = {
    platform: process.platform,
    node: process.version,
    channel: process.env.CASE_REDACTOR_CHANNEL ?? 'open',
    osVersion: osVersion(),
    osRelease: osRelease(),
    localCores: cpus().length,
    localMemoryBytes: totalmem(),
    scratchLabel: '系统临时目录/t093-portable',
    scratchIsOutsideRepository: relative(ROOT, SCRATCH_ROOT).split(sep).join('/').startsWith('..'),
  };
  env.osFloorDeclared = P.REQUIREMENTS.find((requirement) => requirement.id === 'os').declaredAtLeast;

  removeOwnedDirectory(SCRATCH_ROOT, '/t093-portable');
  const scratch = join(SCRATCH_ROOT, 'run');
  await mkdir(scratch, { recursive: true });

  // --- the archive under test -------------------------------------------------
  // Written to its delivery path, because that is the artefact a reader receives.
  // Removed through PowerShell first so that nothing here ever truncates an
  // existing release in place through Node's own file API.
  const target = join(ROOT, P.ARCHIVE_DIR, P.archiveFileFor(BUILT_PROFILE, app.version));
  const digestOfSources = () => {
    const { selected } = selectRoots(profile.roots, { exclusions: P.EXCLUSIONS, rootDir: ROOT });
    const map = new Map(selected.map((item) => [item.path, sha256File(item.source)]));
    map.set(P.LAUNCHER_SOURCE, sha256File(join(ROOT, P.LAUNCHER_SOURCE)));
    map.set('package.json', sha256File(join(ROOT, 'package.json')));
    return map;
  };
  const before = digestOfSources();
  removeOwnedDirectory(target, `/${P.ARCHIVE_STEM}-${BUILT_PROFILE}-${app.version}.zip`);
  const built = await buildPortable(BUILT_PROFILE, { out: target });
  const second = await buildPortable(BUILT_PROFILE, { out: join(scratch, 'second.zip') });
  const after = digestOfSources();
  const movedSources = [...before.keys()].filter((path) => before.get(path) !== after.get(path));

  const listing = readCentralDirectory(built.archive);
  const manifestName = P.archiveNameFor(P.MANIFEST_NAME);
  const manifestRead = readEntry(built.archive, manifestName);
  const manifest = JSON.parse(manifestRead.data.toString('utf8'));

  // --- the payload, verified by an implementation that did not write it -------
  const listingNames = listing.map((entry) => entry.name);
  const expectedNames = [...manifest.entries.map((entry) => P.archiveNameFor(entry.path)), manifestName];
  const declaredSet = new Set(expectedNames);
  const actualSet = new Set(listingNames);
  const absent = expectedNames.filter((name) => !actualSet.has(name));
  const extra = listingNames.filter((name) => !declaredSet.has(name));

  const payload = {
    entries: listing.length,
    bytes: listing.reduce((total, entry) => total + entry.bytes, 0),
    verified: 0,
    digestMismatch: [],
    crcMismatch: [],
    unreadable: [],
    peImages: [],
    peErrors: [],
  };
  const measuredPayloadEntries = new Map();
  for (const entry of manifest.entries) {
    const name = P.archiveNameFor(entry.path);
    let read;
    try {
      read = readEntry(built.archive, name);
    } catch (error) {
      payload.unreadable.push(`${entry.path}（${failureCode(error)}）`);
      continue;
    }
    measuredPayloadEntries.set(name, {path: entry.path,
      bytes: read.sizeAgrees && read.crcAgrees ? read.data.length : -1, sha256: read.sha256});
    if (!read.sizeAgrees || !read.crcAgrees) payload.crcMismatch.push(entry.path);
    else if (read.sha256 !== entry.sha256) payload.digestMismatch.push(entry.path);
    else payload.verified += 1;
    // The machine type has to come out of the bytes that shipped, so the header
    // is read from the archive's own payload rather than from the copy on the
    // build machine that was supposed to have gone in.  A header this reader
    // cannot parse is recorded as an unreadable image and turns the architecture
    // check red - it is not allowed to abort the run.
    if (entry.path.toLowerCase().endsWith('.exe')) {
      try {
        payload.peImages.push({ path: entry.path, ...peImage(read.data.subarray(0, 4096)) });
      } catch (error) {
        payload.peErrors.push(`${entry.path}（${failureCode(error)}）`);
      }
    }
  }
  payload.manifestBytes = manifestRead.bytes;

  // --- is the application's own JavaScript closed under its imports? ----------
  // `out/` is not self-contained: electron-vite leaves the packages it finds in
  // `dependencies` as bare specifiers, so the application's own build output says
  // `import "zod"`.  The first version of this archive shipped `out/` without them
  // and the packaged application did not start - Electron raises a native error
  // dialog for an unresolved import in the main process and waits for a click, so
  // the child produced no output and no exit status at all.  A launch check that
  // looked for an error *message* would have read that as still starting.
  //
  // Everything below is derived from the archive's own payload: the specifiers
  // from the shipped copies of `out/**`, and the closure through the shipped
  // package manifests.  The count of files scanned is part of the reading, because
  // a scanner that silently sees no files reports the same empty set as a package
  // with no imports, and an empty set makes every resolution claim true.
  const readFromArchive = (path) => readEntry(built.archive, P.archiveNameFor(path)).data;
  const archiveFs = {
    has: (path) => actualSet.has(P.archiveNameFor(path)),
    read: readFromArchive,
  };
  const outJavascript = javascriptUnder(listingNames, `${P.ARCHIVE_ROOT}/out/`)
    .map((name) => name.slice(P.ARCHIVE_ROOT.length + 1));
  const imported = specifiersAcross(archiveFs, outJavascript);
  const dependency = dependencyClosureIn(archiveFs, imported.names);
  const dependencyFiles = relativeClosureIn(archiveFs, dependency.runtimeModules);
  const declaredDependencies = [...P.APP_RUNTIME_DEPENDENCIES].sort();
  const dependenciesResolve = imported.scanned === outJavascript.length
    && imported.scanned > 0
    && imported.names.join('|') === declaredDependencies.join('|')
    && dependency.names.join('|') === declaredDependencies.join('|')
    && dependency.missing.length === 0
    && dependencyFiles.missing.length === 0;

  // --- what the profile selects, and which rules did the dropping -------------
  const selection = selectRoots(profile.roots, { exclusions: P.EXCLUSIONS, rootDir: ROOT });
  const bites = Object.fromEntries(Object.entries(built.bites)
    .map(([id, list]) => [id, list.length]));
  const biting = Object.keys(bites).filter((id) => bites[id] > 0).sort();
  const expectedBiting = [...P.EXPECTED_BITING_EXCLUSIONS].sort();

  // --- the other profile, measured but never built ----------------------------
  const otherProfiles = [];
  for (const candidate of P.PROFILES) {
    if (candidate.id === BUILT_PROFILE) {
      otherProfiles.push({ id: candidate.id, built: true, entries: built.totals.entries,
        unpackedBytes: built.totals.unpackedBytes, measured: true });
      continue;
    }
    try {
      const composed = composeArchive(candidate.id, { compress: false });
      otherProfiles.push({ id: candidate.id, built: false, entries: composed.totals.entries,
        unpackedBytes: composed.totals.unpackedBytes, measured: true });
    } catch (error) {
      otherProfiles.push({ id: candidate.id, built: false, measured: false,
        reason: failureCode(error) });
    }
  }

  // --- the document -----------------------------------------------------------
  const documentRead = readEntry(built.archive, P.archiveNameFor(P.README_NAME));
  const documentText = documentRead.data.toString('utf8');
  const { facts, body } = readFactsBlock(documentText);
  const hostFacts = {
    profile: manifest.profile,
    'archive-root': manifest.archiveRoot,
    entries: String(manifest.declaredEntries),
    'unpacked-bytes': String(manifest.declaredBytes),
    'electron-version': manifest.runtime.electron,
    'python-version': manifest.runtime.python,
    'app-version': manifest.appVersion,
  };
  const factKeys = Object.keys(facts).sort();
  const wrongFacts = factKeys
    .filter((key) => facts[key] !== hostFacts[key])
    .map((key) => `${key}=${facts[key]}≠${hostFacts[key] ?? '(未声明)'}`);
  const renderedRequirements = P.REQUIREMENTS.map((requirement) => ({
    id: requirement.id,
    kind: requirement.kind,
    floorValidated: requirement.floorValidated,
    statement: requirement.statement.replaceAll('<unpacked-bytes>', String(built.totals.unpackedBytes)),
  }));
  const requirementLines = body.split('\n').filter((line) => line.startsWith('- '));
  const missingRequirements = renderedRequirements
    .filter((requirement) => !requirementLines.some((line) => line.includes(requirement.statement)))
    .map((requirement) => requirement.id);
  const advisoryWithoutCaveat = renderedRequirements
    .filter((requirement) => requirement.kind === 'advisory')
    .filter((requirement) => {
      const line = requirementLines.find((candidate) => candidate.includes(requirement.statement));
      return !line || !/不构成下限/.test(line);
    })
    .map((requirement) => requirement.id);
  const minimumClaimedAsAdvisory = renderedRequirements
    .filter((requirement) => requirement.kind === 'minimum')
    .filter((requirement) => {
      const line = requirementLines.find((candidate) => candidate.includes(requirement.statement));
      return line && /不构成下限/.test(line);
    })
    .map((requirement) => requirement.id);
  const survivingHoles = renderedRequirements
    .filter((requirement) => /<[a-z-]+>/.test(requirement.statement))
    .map((requirement) => requirement.id);
  const wantsFullArchive = profile.without.every((item) => body.includes(item.path))
    && /完整档/.test(body);

  // --- the launcher, on the packaged runtime, over an extracted tree ----------
  const tarTree = join(scratch, 'tar');
  const powershellTree = join(scratch, 'pwsh');
  await mkdir(tarTree, { recursive: true });
  await mkdir(powershellTree, { recursive: true });
  const tarRun = runChild(TAR, ['-xf', built.archive, '-C', tarTree], { timeout: 300000 });
  const expandRun = runChild(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command',
    `$ProgressPreference='SilentlyContinue'; Expand-Archive -LiteralPath '${built.archive}'`
    + ` -DestinationPath '${powershellTree}' -Force`], { stdio: 'ignore', timeout: 600000 });
  const tarMeasured = await measureTree(tarTree);
  const powershellMeasured = await measureTree(powershellTree);
  const packageDir = join(tarTree, P.ARCHIVE_ROOT);
  const packagedElectron = join(packageDir, 'runtime', 'electron', 'electron.exe');

  const selfCheckEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  const selfCheckRun = runChild(packagedElectron,
    [join(packageDir, P.LAUNCHER_IN_ARCHIVE.split('/').join(sep)), '--self-check'],
    { cwd: packageDir, env: selfCheckEnv, timeout: 600000 });
  const selfCheckLine = `${selfCheckRun.stdout ?? ''}`.split('\n')
    .find((line) => line.startsWith('T09.3-SELF-CHECK ')) ?? null;
  let selfCheck = null;
  try {
    selfCheck = selfCheckLine ? JSON.parse(selfCheckLine.slice('T09.3-SELF-CHECK '.length)) : null;
  } catch {
    selfCheck = null;
  }

  // The application itself, started the way the launcher starts it - through the
  // package's own electron, with this machine's Node mode variable removed, and
  // with the product's existing smoke hook asking it to report and quit.
  //
  // This reading is intermittent in the build sandbox: the same command
  // sometimes aborts with the Chromium GPU process reporting `exit_code=1` and
  // the browser exiting 0x80000003.  The operation log already established that
  // this is environment state and not a GPU-flag problem - the baseline and the
  // `--disable-gpu`, `--disable-gpu-sandbox` and `--no-sandbox` variants behaved
  // identically, and a re-run of the same generator against an unchanged tree
  // comes back `exit 0`.  So the probe retries rather than letting a coin flip
  // decide, and it reports which attempt produced the marker: an unstable
  // reading is a defect in the measurement, and the attempt count is the
  // evidence that this is what was fixed here.
  const smokeEnv = { ...process.env, T011_SMOKE: '1' };
  delete smokeEnv.ELECTRON_RUN_AS_NODE;
  // The smoke hook reports `mode: production` only when no renderer URL is set,
  // so an inherited one would make the marker unmatchable for a reason that has
  // nothing to do with the package.  The repository's own window harnesses
  // clear both variables for the same reason.
  delete smokeEnv.ELECTRON_RENDERER_URL;
  const smokeAttempts = [];
  for (let attempt = 1; attempt <= SMOKE_ATTEMPTS; attempt += 1) {
    const run = runChild(packagedElectron, [packageDir],
      { cwd: packageDir, env: smokeEnv, timeout: 300000 });
    const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
    smokeAttempts.push({ attempt, status: run.status, output });
    if (output.includes(SMOKE_MARKER) && run.status === 0) break;
  }
  const smokeRun = smokeAttempts[smokeAttempts.length - 1];
  const smokeOutput = smokeRun.output;

  // --- the launcher's dependency set, read from the launcher's own lines ------
  // Static, and the limitation list says so: this establishes what the launcher
  // imports, not what it does at run time.  It is worth the four lines because a
  // new dependency in the one file a user runs is otherwise invisible.
  const launcherText = readFileSync(join(ROOT, P.LAUNCHER_SOURCE), 'utf8');
  const launcherModules = [...launcherText.matchAll(/^import\s[^;]*?from\s+'([^']+)';/gm)]
    .map((match) => match[1]).sort();
  const declaredModules = [...P.LAUNCHER_MODULES].sort();
  const forbiddenImports = launcherModules.filter((name) => P.FORBIDDEN_LAUNCHER_MODULES.includes(name));

  // --- is the archive a pure function of its inputs? --------------------------
  const secondListing = readCentralDirectory(second.archive);
  const byName = new Map(secondListing.map((entry) => [entry.name, entry]));
  const secondByName = new Map(listing.map((entry) => [entry.name, entry]));
  const nameOrderAgrees = listingNames.join('|') === secondListing.map((entry) => entry.name).join('|');
  const identical = [];
  const differing = [];
  for (const name of new Set([...listingNames, ...secondListing.map((entry) => entry.name)])) {
    const left = secondByName.get(name);
    const right = byName.get(name);
    const same = Boolean(left) && Boolean(right)
      && left.bytes === right.bytes && left.crc === right.crc
      && left.compressedBytes === right.compressedBytes && left.method === right.method
      && left.externalAttributes === right.externalAttributes;
    if (same) identical.push(name); else differing.push({ name, left, right });
  }
  const movedSet = new Set(movedSources);
  const unexplained = differing.filter(({ name }) => {
    if (name === manifestName) return movedSources.length === 0;
    const relativeName = name.startsWith(`${P.ARCHIVE_ROOT}/`)
      ? name.slice(P.ARCHIVE_ROOT.length + 1) : name;
    return !movedSet.has(relativeName);
  }).map(({ name }) => name);

  // --- the manifest against the tree on disk ----------------------------------
  // The five files the packager composes have no counterpart on this disk, so they
  // are excluded from the byte comparison and counted instead: a declared-composed
  // entry that never reaches the manifest is the other half of the same claim.
  const archiveMtime = statSync(built.archive).mtimeMs;
  const composedPaths = new Set(P.NON_ROOT_ENTRIES
    .filter((entry) => entry.composed).map((entry) => entry.path));
  // The manifest is the thing doing the listing, and it lists every entry except
  // itself - so its own absence from its own entries is required, not a defect.
  // Counting it as "declared but never listed" made this comparison unwinnable
  // by construction; the entry that must be absent is named rather than assumed.
  const composedMustBeListed = [...composedPaths].filter((path) => path !== P.MANIFEST_NAME);
  const composedSurplus = [...composedPaths].filter((path) => path === P.MANIFEST_NAME);
  const composedInManifest = [];
  const drifted = [];
  let confirmedOnDisk = 0;
  for (const entry of manifest.entries) {
    if (composedPaths.has(entry.path)) { composedInManifest.push(entry.path); continue; }
    const source = join(ROOT, entry.path.split('/').join(sep));
    if (!existsSync(source)) { drifted.push({ path: entry.path, why: 'missing' }); continue; }
    if (sha256File(source) === entry.sha256) { confirmedOnDisk += 1; continue; }
    drifted.push({ path: entry.path, why: statSync(source).mtimeMs > archiveMtime ? 'moved-after-build' : 'older-than-build' });
  }
  const wrongOlder = drifted.filter((entry) => entry.why === 'older-than-build');

  // --- the readings that back the requirements --------------------------------
  const amd64Images = payload.peImages.filter((image) => image.name === P.MACHINE_NAME && image.bits === 64);
  // Each reading carries the requirement it answers, so an orphan reading - one
  // nobody declared - and a requirement nobody measured are both visible by
  // comparing two sets rather than by trusting a name to be spelled the same.
  const readings = [
    {
      id: 'os-version',
      requirementId: 'os',
      kind: 'minimum',
      subject: '任务书声明 Windows 10/11；本板块把「10/11」操作化为构建号不低于 10.0.17763',
      probe: 'os-version',
      declared: { atLeast: env.osFloorDeclared },
      observed: { osVersion: env.osVersion, osRelease: env.osRelease },
      agrees: atLeast(env.osRelease, env.osFloorDeclared),
      satisfied: atLeast(env.osRelease, env.osFloorDeclared),
    },
    {
      id: 'pe-machine',
      requirementId: 'arch',
      kind: 'minimum',
      subject: '包内每个 .exe 的 PE 头',
      probe: 'pe-machine',
      declared: { machine: P.MACHINE_NAME, bits: 64 },
      observed: { count: payload.peImages.length,
        unreadable: payload.peErrors.length,
        machines: [...new Set(payload.peImages.map((image) => `${image.name}/${image.bits}`))] },
      agrees: payload.peImages.length > 0 && payload.peErrors.length === 0
        && amd64Images.length === payload.peImages.length,
      satisfied: payload.peImages.length > 0 && payload.peErrors.length === 0
        && amd64Images.length === payload.peImages.length,
    },
    {
      id: 'unpacked-bytes',
      requirementId: 'disk',
      kind: 'minimum',
      subject: '整包解压后占用的磁盘字节数（逐条目累加，与被测压缩包自己的清单同源）',
      probe: 'unpacked-bytes',
      declared: { unpackedBytes: manifest.declaredBytes },
      observed: { unpackedBytes: payload.bytes, manifestBytes: payload.manifestBytes,
        extractedFiles: tarMeasured.files },
      agrees: manifest.declaredBytes === payload.bytes
        && manifest.declaredBytes === tarMeasured.bytes,
      satisfied: true,
    },
    {
      id: 'machine-memory',
      requirementId: 'memory',
      kind: 'advisory',
      subject: '内存（仅实测，无下限）',
      probe: 'machine-memory',
      declared: { floor: null },
      observed: { totalMemoryBytes: env.localMemoryBytes },
      agrees: true,
      satisfied: true,
    },
    {
      id: 'machine-cores',
      requirementId: 'cpu',
      kind: 'advisory',
      subject: '处理器核数（仅实测，无下限）',
      probe: 'machine-cores',
      declared: { floor: null },
      observed: { logicalCores: env.localCores },
      agrees: true,
      satisfied: true,
    },
  ];

  // --- checks -----------------------------------------------------------------
  check('the-task-books-three-deliverables-are-the-ones-this-board-declares',
    planData.deliverablesFromTaskBook.length === P.DELIVERABLES.length
    && P.DELIVERABLES.every((part, index) => planData.deliverablesFromTaskBook[index] === part),
    planData.deliverablesFromTaskBook.length === P.DELIVERABLES.length
    && P.DELIVERABLES.every((part, index) => planData.deliverablesFromTaskBook[index] === part)
      ? `任务书 T09.3 行逐词给出 ${P.DELIVERABLES.length} 件事：${P.DELIVERABLES.join('；')}（来源 ${TASK_BOOK}）`
      : `三件事与任务书不一致：任务书给出 ${JSON.stringify(planData.deliverablesFromTaskBook)}`);

  const missingBound = BOUND_SOURCES.filter((path) => !existsSync(join(ROOT, path)));
  check('every-source-this-board-binds-is-on-disk', missingBound.length === 0,
    missingBound.length === 0
      ? `本板块绑定的 ${BOUND_SOURCES.length} 份源（打包器、读包器、启动脚本、验收台）与产品契约测试都在盘上，摘要已随产物记录`
      : `有 ${missingBound.length} 份被绑定的源不存在，产物对它们的摘要记为 null：${missingBound.join('、')}`);

  check('every-declared-exclusion-rule-bites-a-real-file-and-nothing-else-does',
    biting.join('|') === expectedBiting.join('|'),
    biting.join('|') === expectedBiting.join('|')
      ? `${biting.length} 条排除规则各自咬到真文件：${biting.map((id) => `${id}×${bites[id]}`).join('，')}；`
        + `另有 ${Object.keys(bites).length - biting.length} 条在本次树上没有命中`
      : `排除规则命中与声明不符：声明 ${expectedBiting.length} 类、实测 ${biting.length} 类；`
        + `未命中 ${expectedBiting.filter((id) => !biting.includes(id)).join('、') || '0'}，`
        + `未声明 ${biting.filter((id) => !expectedBiting.includes(id)).join('、') || '0'}`);

  check('the-archive-carries-every-file-the-built-profile-selects', absent.length === 0,
    absent.length === 0
      ? `清单点名的 ${expectedNames.length} 个条目在压缩包里全都能读出来（选择集 ${selection.selected.length} + 生成 ${expectedNames.length - selection.selected.length}）`
      : `有 ${absent.length} 个被点名的条目不在压缩包里：${absent.slice(0, 6).join('、')}`);

  check('the-archive-carries-nothing-the-profile-did-not-select', extra.length === 0,
    extra.length === 0
      ? `压缩包的 ${listingNames.length} 个条目全部由选择集或清单点名，没有多带一个文件`
      : `压缩包里有 ${extra.length} 个条目没有任何人点名：${extra.slice(0, 6).join('、')}`);

  // The residue rule forbids `node_modules` wholesale, and the declared dependency
  // closure is subtracted by name rather than by weakening the pattern.  The
  // allowance is part of the reading: a rule with an unmeasured hole in it is worse
  // than a rule with no hole, because it reads as though it covers everything.
  const allowedPrefixes = P.ALLOWED_ENTRY_PREFIXES.map((prefix) => P.archiveNameFor(prefix));
  const allowedEntries = listingNames.filter((name) => allowedPrefixes.some((prefix) => name.startsWith(prefix)));
  const allowance = new Set(allowedEntries);
  const pinnedRuntimeResources = [];
  if (manifest.profile === 'full') {
   for (const runtime of [
    {id:'paddle', label:'Paddle', prefix:'.runtime/paddleocr-cpu/', lockPath:'references/paddle/runtime-lock.json', create:P.createPaddleRuntimeAllowance},
    {id:'markitdown', label:'MarkItDown', prefix:'.runtime/markitdown-0.1.7/', lockPath:'references/markitdown/runtime-lock.json', create:P.createMarkitdownRuntimeAllowance},
   ]) {
    let resources, inventoryError = null;
    try {
      const lockPath = runtime.lockPath;
      const lock = readEntry(built.archive, P.archiveNameFor(lockPath));
      if (!lock.sizeAgrees || !lock.crcAgrees) throw Error(`PORTABLE_${runtime.id.toUpperCase()}_RUNTIME_LOCK`);
      const runtimePrefix = P.archiveNameFor(runtime.prefix);
      const runtimeEntries = listingNames.filter(name => name.startsWith(runtimePrefix)).map(name => {
        if (measuredPayloadEntries.has(name)) return measuredPayloadEntries.get(name);
        const read = readEntry(built.archive, name);
        return {path: name.slice(P.ARCHIVE_ROOT.length + 1),
          bytes: read.sizeAgrees && read.crcAgrees ? read.data.length : -1, sha256: read.sha256};
      });
      resources = runtime.create({profileId: manifest.profile,
        lockBytes: lock.data, expectedLockSha256: sha256File(join(ROOT, lockPath)), entries: runtimeEntries});
    } catch (error) { inventoryError = failureCode(error); }
    check(`${runtime.id}-runtime-matches-the-reviewed-lock`, inventoryError === null,
      inventoryError === null
        ? `完整 ${runtime.label} 运行时逐文件匹配审核锁；${resources.size} 个 wheel 资源按精确摘要限定`
        : `${runtime.label} 运行时清单无法匹配审核锁：${inventoryError}`);
    if (inventoryError === null) pinnedRuntimeResources.push(resources);
   }
  }
  const forbiddenHits = [];
  for (const name of listingNames) {
    if (allowance.has(name)) continue;
    for (const id of P.forbiddenEntryHits(name, ...pinnedRuntimeResources)) forbiddenHits.push(`${name}（${id}）`);
  }
  check('no-archive-entry-matches-a-forbidden-pattern',
    forbiddenHits.length === 0 && allowedEntries.length > 0,
    forbiddenHits.length === 0 && allowedEntries.length > 0
      ? `${listingNames.length - allowedEntries.length} 个条目逐条过了 ${P.FORBIDDEN_ENTRY_PATTERNS.length} 类禁忌形状`
        + `（解释器缓存、测试语料、密钥、工作区残留、系统残留），一个都没命中；`
        + `另有 ${allowedEntries.length} 个条目属于声明允许的依赖目录 ${P.ALLOWED_ENTRY_PREFIXES.join('、')}，按名字放行`
        + (pinnedRuntimeResources.length ? '；仅通过完整审核锁匹配的 Paddle/MarkItDown wheel 测试/证书资源获限定豁免' : '')
      : `压缩包里有禁忌条目：${forbiddenHits.slice(0, 6).join('、') || `没有命中，但允许清单放行了 ${allowedEntries.length} 个条目，`
        + '于是这条规则的放行是空的、不构成测量'}`);

  const absentSeams = P.REQUIRED_ENTRIES
    .filter((name) => !actualSet.has(P.archiveNameFor(name)))
    .map((name) => name);
  check('every-required-seam-is-present-in-the-archive', absentSeams.length === 0,
    absentSeams.length === 0
      ? `清单、说明、两个启动脚本、应用入口、包内 Electron 与 Python、引擎与两份完整性清单共 ${P.REQUIRED_ENTRIES.length} 处接缝都在`
      : `有 ${absentSeams.length} 处接缝缺失：${absentSeams.join('、')}`);

  const countAgrees = manifest.declaredEntries === expectedNames.length
    && manifest.declaredEntries === listing.length
    && manifest.selfDigestExcluded === P.MANIFEST_NAME
    && !manifest.entries.some((entry) => entry.path === P.MANIFEST_NAME);
  check('the-manifest-lists-every-entry-except-itself-and-the-counts-agree', countAgrees,
    countAgrees
      ? `清单声明 ${manifest.declaredEntries} 个条目，等于它列的 ${manifest.entries.length} 条加它自己（${P.MANIFEST_NAME} 的摘要无法列在自己里）`
      : `清单的条目数 ${manifest.declaredEntries} 与它列出的 ${manifest.entries.length} 条、盘上的 ${listing.length} 条对不上`);

  check('the-archives-payload-reproduces-every-digest-the-manifest-states',
    payload.verified === manifest.entries.length && payload.unreadable.length === 0
    && payload.crcMismatch.length === 0 && payload.digestMismatch.length === 0,
    payload.verified === manifest.entries.length && payload.unreadable.length === 0
    && payload.crcMismatch.length === 0 && payload.digestMismatch.length === 0
      ? `用与写包器不同的读法重算了 ${payload.verified} 个条目的 CRC 与 SHA-256，逐条与清单相同`
      : `${manifest.entries.length} 条里有 ${payload.unreadable.length} 条读不出来、`
        + `${payload.crcMismatch.length} 条 CRC 不符、${payload.digestMismatch.length} 条摘要不符`);

  // `payload.bytes` is the sum over every entry in the archive *including* the
  // manifest, and the manifest's own declared total covers the whole tree for the
  // same reason.  Stating that as `payload.bytes + manifestBytes` double-counts the
  // manifest by exactly its own size - which is how the first version of this check
  // reported a 35515-byte discrepancy that was the manifest itself.  Both terms are
  // measured separately here so the sentence stays an identity and not a tautology.
  const listedBytes = listing.filter((entry) => entry.name !== manifestName)
    .reduce((total, entry) => total + entry.bytes, 0);
  const totalAgrees = manifest.declaredBytes === listedBytes + payload.manifestBytes
    && manifest.declaredBytes === payload.bytes
    && built.totals.unpackedBytes === manifest.declaredBytes
    && built.archiveBytes === statSync(built.archive).size;
  check('the-declared-byte-total-is-the-sum-of-the-archives-entries', totalAgrees,
    totalAgrees
      ? `清单声明 ${manifest.declaredBytes} 字节，等于压缩包里 ${listing.length - 1} 个条目的 ${listedBytes} 字节加清单自身的 ${payload.manifestBytes} 字节，`
        + `也与逐条目求和 ${payload.bytes} 相同；压缩包 ${built.archiveBytes} 字节`
      : `声明 ${manifest.declaredBytes} 字节与压缩包实测不符：${listing.length - 1} 个条目 ${listedBytes} + 清单自身 ${payload.manifestBytes}`
        + ` = ${listedBytes + payload.manifestBytes}，逐条目求和 ${payload.bytes}，相差 ${manifest.declaredBytes - payload.bytes} 字节`);

  // Composed from the *same* input list the build used.  A second walk would be a
  // measurement of the tree's stability, and that is what the two-builds check is
  // for; this one is about whether skipping the compression changes the totals.
  const summary = composeArchive(BUILT_PROFILE, { compress: false, selection });
  const summaryAgrees = summary.totals.entries === built.totals.entries
    && summary.totals.unpackedBytes === built.totals.unpackedBytes
    && summary.entries.length === built.entries.length;
  check('the-summary-the-packager-prints-is-the-archive-it-writes', summaryAgrees,
    summaryAgrees
      ? `用同一份输入清单、只把压缩关掉再算一遍，条目数与字节数逐项相同（${summary.totals.entries} 条目、${summary.totals.unpackedBytes} 字节），`
        + `所以摘要不会因为省掉压缩而说谎`
      : `摘要与构建不符：摘要说 ${JSON.stringify(summary.totals)}，构建说 ${JSON.stringify(built.totals)}，`
        + `两者用的是同一份输入清单，所以差异只能来自压缩模式或求固定点的过程`);

  const storedExtensions = [...new Set(listing.filter((entry) => entry.method === 0)
    .map((entry) => (/\.([A-Za-z0-9]+)$/.exec(entry.name)?.[1] ?? '').toLowerCase())
    .map((extension) => `.${extension}`))].sort();
  const declaredStored = [...P.STORE_EXTENSIONS].sort();
  const familyDrift = Object.entries(P.STORE_FAMILY_MEASUREMENTS)
    .filter(([extension, expected]) => {
      const family = listing.filter((entry) => entry.name.toLowerCase().endsWith(extension));
      return family.length !== expected.files
        || family.reduce((total, entry) => total + entry.bytes, 0) !== expected.bytes;
    })
    .map(([extension]) => extension);
  const policyAgrees = storedExtensions.join('|') === declaredStored.join('|') && familyDrift.length === 0;
  check('the-compression-policy-is-the-one-that-shipped', policyAgrees,
    policyAgrees
      ? `存而不压的家族恰好是政策声明的那 ${declaredStored.length} 个（${declaredStored.join('、')}），`
        + `每个家族的文件数与字节数也与实测记录相同；其余 ${listing.length - listing.filter((entry) => entry.method === 0).length} 个条目都压过`
      : `存储策略与压缩包不符：实际存而不压的家族是 ${JSON.stringify(storedExtensions)}，`
        + `声明的是 ${JSON.stringify(declaredStored)}，另有家族实测漂移 ${JSON.stringify(familyDrift)}`);

  const wrongImages = payload.peImages.filter((image) => image.name !== P.MACHINE_NAME || image.bits !== 64);
  check('every-shipped-executable-is-a-64-bit-amd64-image',
    wrongImages.length === 0 && payload.peImages.length > 0 && payload.peErrors.length === 0,
    wrongImages.length === 0 && payload.peImages.length > 0 && payload.peErrors.length === 0
      ? `压缩包载荷里 ${payload.peImages.length} 个 .exe 的 PE 头都写着 ${P.MACHINE_NAME}／PE32+（${payload.peImages.map((image) => image.path.split('/').pop()).join('、')}）`
      : `有 ${wrongImages.length} 个 .exe 的架构读数不是 ${P.MACHINE_NAME}／64 位、${payload.peErrors.length} 个 PE 头读不出来，`
        + `或一个 .exe 都没读到`);

  const composedListed = new Set(composedInManifest);
  const composedMissing = composedMustBeListed.filter((path) => !composedListed.has(path));
  const treeReproduces = wrongOlder.length === 0 && payload.verified === manifest.entries.length
    && composedMissing.length === 0;
  check('the-manifest-reproduces-the-tree-it-was-built-from', treeReproduces,
    treeReproduces
      ? `清单里能从盘上找到对应文件的 ${confirmedOnDisk} 个条目与盘上逐字节相同，`
        + `另有 ${composedInManifest.length} 个由打包器现场生成的文件（${composedInManifest.join('、')}）盘上没有对应文件，按声明计入；`
        + `声明的 ${composedPaths.size} 个生成文件里唯一不在清单里的是 ${composedSurplus.join('、')}，即清单自己——`
        + `它列出除自己以外的每一条，所以这个缺席是要求而不是缺陷`
        + (drifted.length ? `；其中 ${drifted.length} 个文件在打包之后被改动（另一写者，全部晚于压缩包）：${drifted.map((entry) => entry.path).join('、')}` : '')
      : `有 ${wrongOlder.length} 个条目与盘上不同、修改时间又早于压缩包，说明这个包不是从这棵树打出来的：`
        + `${wrongOlder.map((entry) => entry.path).join('、') || '（无）'}；`
        + `声明由打包器生成的 ${composedMustBeListed.length} 个可列条目里有 ${composedMissing.length} 个没有出现在清单里：`
        + `${composedMissing.join('、') || '（无）'}`);

  check('two-builds-of-one-input-list-produce-one-archive',
    unexplained.length === 0 && nameOrderAgrees
    && (movedSources.length > 0 || built.archiveSha256 === second.archiveSha256),
    unexplained.length === 0 && nameOrderAgrees
    && (movedSources.length > 0 || built.archiveSha256 === second.archiveSha256)
      ? (movedSources.length === 0
        ? `同一棵树连打两次：${listing.length} 个条目逐字节相同，整包 sha256 也相同（${built.archiveSha256.slice(0, 16)}…）`
        : `两次构建：${identical.length}/${listing.length} 个条目逐字节相同；${movedSources.length} 个源在本轮构建期间被另一个写者改动（${movedSources.join('、')}），`
          + `它们对应的条目是仅有的差异`)
      : `两次构建产生了无法归因的差异：${unexplained.length} 个条目的源没有变过而字节变了（${unexplained.slice(0, 6).join('、')}）`);
  check('the-windows-tools-a-user-has-both-extract-the-same-tree',
    tarRun.status === 0 && expandRun.status === 0
    && tarMeasured.files === manifest.declaredEntries && tarMeasured.bytes === manifest.declaredBytes
    && powershellMeasured.files === manifest.declaredEntries && powershellMeasured.bytes === manifest.declaredBytes,
    tarRun.status === 0 && expandRun.status === 0
    && tarMeasured.files === manifest.declaredEntries && tarMeasured.bytes === manifest.declaredBytes
    && powershellMeasured.files === manifest.declaredEntries && powershellMeasured.bytes === manifest.declaredBytes
      ? `tar.exe 与 PowerShell Expand-Archive 各解出一棵完全相同的树：都是 ${tarMeasured.files} 个文件、${tarMeasured.bytes} 字节（清单声明 ${manifest.declaredEntries} 个、${manifest.declaredBytes} 字节）`
      : `两个解压器结果与清单不符：tar ${tarMeasured.files} 个／${tarMeasured.bytes} 字节（退出码 ${tarRun.status}），`
        + `PowerShell ${powershellMeasured.files} 个／${powershellMeasured.bytes} 字节（退出码 ${expandRun.status}）`);

  check('the-launcher-runs-on-the-packaged-runtime-and-reaches-its-own-conclusion',
    Boolean(selfCheckLine) && selfCheckRun.status === 0,
    Boolean(selfCheckLine) && selfCheckRun.status === 0
      ? `包内 Electron 以 Node 模式执行包内启动脚本并走到自己的结论行（退出码 ${selfCheckRun.status}，结论 ${selfCheck?.conclusion}）`
      : `启动脚本没有走到自己的结论行（退出码 ${selfCheckRun.status}）：这不是「没有失败」而是「没有测量」`);

  // Every key this board reads out of the launcher's one-line report.  Checked as
  // a list rather than dereferenced, so a shape change is a named red check.
  const SELF_CHECK_KEYS = [
    'conclusion',
    'rootIsLauncherParent',
    'counts.countedEntries',
    'counts.countedBytes',
    'counts.verifiedEntries',
    'counts.missingEntries',
    'counts.mismatchedEntries',
    'runtime.electron.insideRoot',
    'runtime.python.insideRoot',
    'engine.status',
    'engine.report',
    'launch.programInsideRoot',
    'launch.argumentsInsideRoot',
    'launch.applicationManifestPresent',
  ];
  const missingSelfCheckKeys = SELF_CHECK_KEYS.filter((key) => dig(selfCheck, key) === undefined);
  const selfCheckCounts = dig(selfCheck, 'counts') ?? {};
  const selfCheckAgrees = missingSelfCheckKeys.length === 0
    && dig(selfCheck, 'conclusion') === 'PORTABLE-SELF-CHECK-OK'
    && dig(selfCheck, 'rootIsLauncherParent') === true
    && selfCheckCounts.countedEntries === manifest.declaredEntries
    && selfCheckCounts.countedBytes === manifest.declaredBytes
    && selfCheckCounts.verifiedEntries + selfCheckCounts.missingEntries
      + selfCheckCounts.mismatchedEntries === manifest.entries.length
    && dig(selfCheck, 'runtime.electron.insideRoot') === true
    && dig(selfCheck, 'runtime.python.insideRoot') === true
    && dig(selfCheck, 'launch.programInsideRoot') === true
    && dig(selfCheck, 'launch.argumentsInsideRoot') === true
    && dig(selfCheck, 'launch.applicationManifestPresent') === true;
  check('the-launcher-verifies-the-extracted-tree-against-the-manifest', selfCheckAgrees,
    selfCheckAgrees
      ? `启动脚本在解压目录里重算 ${selfCheckCounts.verifiedEntries} 个条目的摘要、重推整包 ${selfCheckCounts.countedBytes} 字节，`
        + `并确认运行时、启动命令与清单都在包内`
      : `启动脚本的自述与清单不符：结论 ${dig(selfCheck, 'conclusion') ?? '(无)'}，`
        + `${missingSelfCheckKeys.length} 个键没有给出（${missingSelfCheckKeys.join('、') || '无'}），`
        + `计数 ${JSON.stringify(selfCheckCounts)}`);

  const engine = dig(selfCheck, 'engine.report') ?? null;
  const engineAgrees = Boolean(engine) && engine.findingCount === 1
    && engine.categoriesFound.join(',') === 'email'
    && engine.verifiedCount === 1
    && typeof engine.policyVersion === 'string' && engine.catalogSize > 0;
  check('the-packaged-engine-completes-a-real-scrubbing-job', engineAgrees,
    engineAgrees
      ? `包内解释器 + 包内引擎跑完一次真实扫描：命中 ${engine.findingCount} 处、类别 ${engine.categoriesFound.join('、')}、`
        + `规则集 ${engine.ruleSetVersion}、目录 ${engine.catalogSize} 类（用时 ${engine.elapsedMs} ms）`
      : `包内引擎没有给出可核对的回执：${JSON.stringify(engine)}`);

  const smokeStarted = smokeOutput.includes(SMOKE_MARKER);
  const smokeAttemptsUsed = smokeAttempts.length;
  // Which attempts died of the sandbox's GPU-process denial rather than of
  // anything the package did.  Reported because "the app did not start" and "the
  // host would not let a renderer start" are different claims, and a reader who
  // sees only the first would blame the archive.
  const smokeGpuAborts = smokeAttempts
    .filter((run) => /gpu_process_host|GPU process exited/.test(run.output)).length;
  check('the-extracted-package-starts-the-application', smokeStarted && smokeRun.status === 0,
    smokeStarted && smokeRun.status === 0
      ? `解压目录里的 runtime/electron/electron.exe 直接加载包内应用并报出 ${SMOKE_MARKER}（退出码 ${smokeRun.status}），`
        + `没有用到本机的 Node 或 Python；这条读数在第 ${smokeAttemptsUsed} 次尝试拿到`
        + `（本沙箱里 Chromium 的 GPU 进程会偶发中止，故试到 ${SMOKE_ATTEMPTS} 次；`
        + `前 ${smokeAttemptsUsed - 1} 次退出码 ${smokeAttempts.slice(0, -1).map((run) => run.status).join('、') || '（无）'}）`
      : `从解压目录启动应用 ${smokeAttemptsUsed} 次都没有得到就绪标记`
        + `（各次退出码 ${smokeAttempts.map((run) => run.status).join('、')}）`
        + (smokeGpuAborts === smokeAttemptsUsed
          ? `；${smokeGpuAborts} 次全部带着 Chromium GPU 进程中止的签名（gpu_process_host），`
            + '即宿主沙箱没有给出可用的 GPU 进程——这是构建环境的状态，不是这个包的输出：'
            + '同一条命令在不沙箱的宿主机上会报出就绪标记（见验收文档的对照表）'
          : `；${smokeGpuAborts} 次带 GPU 进程签名`)
        + `：${smokeOutput.trim().split('\n').slice(-3).join(' | ').slice(0, 180)}`);

  // The trap this check is here for: a package unpacked inside this repository
  // still resolves the application's dependencies, because Node walks up from
  // `out/main/index.js` until it finds a `node_modules`, and the repository has
  // one.  Inside the repository an archive carrying *no* dependencies at all
  // starts, reaches the ready marker, and satisfies 「解压即可启动」 - while the
  // same archive in a user's Downloads directory raises an error dialog.  So the
  // launch above is only evidence if nothing above the extraction root can
  // satisfy an import, and that is measured rather than assumed.
  const reachable = reachableNodeModules(packageDir);
  const repoNodeModules = relative(ROOT, join(ROOT, 'node_modules')).split(sep).join('/');
  const shadowed = reachable.includes(repoNodeModules);
  check('the-unpacked-package-cannot-reach-this-repositorys-dependencies',
    !shadowed && env.scratchIsOutsideRepository,
    !shadowed && env.scratchIsOutsideRepository
      ? `解压目录在仓库之外，从它向上找到的 node_modules 是 ${JSON.stringify(reachable)}，`
        + `其中没有本仓库的 ${repoNodeModules}，所以启动读数不可能被本仓库的依赖悄悄补齐`
      : `解压目录向上能摸到本仓库的 ${repoNodeModules}（实测 ${JSON.stringify(reachable)}），`
        + `于是「解压即可启动」可能只是被本仓库的依赖补齐的假绿；请把暂存目录移到仓库之外`);

  // The dependency check, in one place: the specifiers come from the archive's own
  // copies of `out/**`, the closure comes from the archive's own package manifests,
  // and the count of files scanned is part of the claim so that a scanner looking
  // at nothing cannot report the same empty set as a package with no imports.
  check('the-archive-carries-every-package-the-app-imports', dependenciesResolve,
    dependenciesResolve
      ? `压缩包里 ${imported.scanned} 个 out/**/*.js 按名字导入的包恰好是声明的 ${declaredDependencies.join('、')}，`
        + `包内 package.json 点名的 ${dependency.runtimeModules.length} 个运行时模块与它们相对导入的 `
        + `${dependencyFiles.files.length} 个文件都在包里`
      : `应用产物的依赖在包里对不上：扫了 ${imported.scanned} 个文件（应有 ${outJavascript.length} 个），`
        + `导入的是 ${JSON.stringify(imported.names)}、声明的是 ${JSON.stringify(declaredDependencies)}、`
        + `闭包解析到 ${JSON.stringify(dependency.names)}；`
        + `${dependency.missing.length} 个模块找不到（${dependency.missing.slice(0, 4).join('、') || '无'}），`
        + `${dependencyFiles.missing.length} 个相对导入跟不下去（${dependencyFiles.missing.slice(0, 4).join('、') || '无'}）`);

  check('the-launcher-imports-exactly-the-modules-it-declares',
    launcherModules.join('|') === declaredModules.join('|') && forbiddenImports.length === 0,
    launcherModules.join('|') === declaredModules.join('|') && forbiddenImports.length === 0
      ? `启动脚本 ${P.LAUNCHER_IN_ARCHIVE} 的 ${launcherModules.length} 条 import 恰好是声明的依赖集（${launcherModules.join('、')}），`
        + `没有任何套接字模块`
      : `启动脚本的依赖集与声明不符：实测 ${JSON.stringify(launcherModules)}，声明 ${JSON.stringify(declaredModules)}，`
        + `被禁模块 ${JSON.stringify(forbiddenImports)}`);

  const citation = planData.requirementCitations.os;
  const citationText = citation ? readFileSync(join(ROOT, citation.file), 'utf8') : '';
  const cited = Boolean(citation) && citationText.includes(citation.contains);
  check('the-requirements-cite-wording-that-is-really-in-the-repository', cited,
    cited
      ? `「Windows 10/11」这条需求引用的原句确实出现在 ${citation.file} 里；构建号下限在声明里标为 ${planData.requirementFloorSources.os}，`
        + `不当成引用`
      : `需求的引用打不开或原文不存在：${JSON.stringify(citation)}`);

  check('the-document-states-the-archives-own-numbers',
    JSON.stringify(factKeys) === JSON.stringify([...P.INSTRUCTION_FACT_KEYS].sort())
    && wrongFacts.length === 0 && body.includes(String(built.totals.unpackedBytes)),
    JSON.stringify(factKeys) === JSON.stringify([...P.INSTRUCTION_FACT_KEYS].sort())
    && wrongFacts.length === 0 && body.includes(String(built.totals.unpackedBytes))
      ? `使用说明.txt 的 ${factKeys.length} 条事实行逐条等于压缩包自己的读数，体积数字 ${built.totals.unpackedBytes} 也出现在正文里`
      : `说明与压缩包不符：缺键或多余键 ${JSON.stringify(factKeys)}（声明 ${[...P.INSTRUCTION_FACT_KEYS].sort().length} 个），`
        + `${wrongFacts.length} 条数值不同（${wrongFacts.slice(0, 3).join('；')}）`);

  const documentAgrees = missingRequirements.length === 0 && advisoryWithoutCaveat.length === 0
    && minimumClaimedAsAdvisory.length === 0 && survivingHoles.length === 0 && wantsFullArchive;
  check('the-document-states-every-requirement-and-marks-the-unvalidated-ones', documentAgrees,
    documentAgrees
      ? `四条硬件需求与一条系统需求都逐字出现在说明里，两条从未校验下限的（内存、核数）都写着「不构成下限」，`
        + `没有留下未被填写的空位，并写明精简档不含解析依赖树与 MinerU 运行时`
      : `说明里的需求不成形：缺 ${missingRequirements.length} 条（${missingRequirements.join('、')}），`
        + `${advisoryWithoutCaveat.length} 条实测环境说成下限、${minimumClaimedAsAdvisory.length} 条下限说成实测环境，`
        + `${survivingHoles.length} 条还留着占位符`);

  check('the-os-floor-the-document-names-is-satisfied-by-this-machine',
    atLeast(env.osRelease, env.osFloorDeclared),
    atLeast(env.osRelease, env.osFloorDeclared)
      ? `本机 ${env.osVersion}（${env.osRelease}）不低于任务书声明的 ${env.osFloorDeclared}`
      : `本机 ${env.osVersion}（${env.osRelease}）低于声明的 ${env.osFloorDeclared}，所以这个包没有在它声称支持的平台上量过`);

  const disagreedReadings = readings.filter((reading) => !reading.agrees);
  check('the-declared-expectations-are-exactly-what-was-observed', disagreedReadings.length === 0,
    disagreedReadings.length === 0
      ? `${readings.length} 条硬件／平台读数与运行前写下的期望逐键相同`
      : `有 ${disagreedReadings.length} 条读数与声明不符：`
        + `${disagreedReadings.map((reading) => `${reading.id}（声明 ${JSON.stringify(reading.declared)}，`
          + `实测 ${JSON.stringify(reading.observed)}）`).join('；')}`);

  // Both directions, by set identity rather than by counting: a requirement with
  // no reading and a reading with no requirement are different faults, and a
  // length comparison sees neither.
  const requirementIds = planData.requirementIds.slice().sort();
  const readingRequirementIds = readings.map((reading) => reading.requirementId).sort();
  const probeNamesOf = (id) => planData.requirementProbes[id];
  const probesPairUp = readings.every((reading) => probeNamesOf(reading.requirementId) === reading.id
    && reading.probe === reading.id
    && reading.kind === planData.requirementKinds[reading.requirementId]);
  const counted = planData.requiredEntryPaths.length === P.REQUIRED_ENTRIES.length
    && planData.exclusionRuleIds.length === P.EXCLUSIONS.length
    && requirementIds.join('|') === readingRequirementIds.join('|')
    && new Set(readingRequirementIds).size === readingRequirementIds.length
    && probesPairUp
    && planData.probeIds.slice().sort().join('|') === readings.map((reading) => reading.id).sort().join('|');
  check('the-artifact-counts-what-it-lists', counted,
    counted
      ? `${readings.length} 条读数与 ${requirementIds.length} 条需求一一对应（${readings.map((reading) => `${reading.requirementId}->${reading.id}`).join('、')}），`
        + `${planData.exclusionRuleIds.length} 条排除规则、${planData.requiredEntryPaths.length} 处接缝、`
        + `${planData.probeIds.length} 个读数名与产物里列的集合互为同一集合`
      : `清单与读数不是同一个集合：需求 ${JSON.stringify(requirementIds)}，读数挂在 ${JSON.stringify(readingRequirementIds)} 上，`
        + `声明探针 ${JSON.stringify(planData.probeIds.slice().sort())}`);

  const selfCheckPathSafe = !ABSOLUTE.test(selfCheckLine ?? '');
  check('no-reading-carries-an-absolute-path-or-corpus-content',
    redactions.length === 0 && selfCheckPathSafe,
    redactions.length === 0 && selfCheckPathSafe
      ? '产物里没有绝对路径，包内启动脚本的自述也没有把本机目录带出来（构造语料只以计数与类别 id 出现）'
      : `有 ${redactions.length} 个字段携带绝对路径已被拒写${selfCheckPathSafe ? '' : '，启动脚本的自述里也有绝对路径'}`);

  const scratchRemoved = removeOwnedDirectory(SCRATCH_ROOT, '/t093-portable');
  check('the-run-left-no-temporary-directory-behind', scratchRemoved,
    scratchRemoved
      ? `系统临时目录下的 ${env.scratchLabel}（两个解压树、第二次构建与暂存目录）已整棵删除，运行没有在这台机器上留下被测产物`
      : `暂存目录 ${env.scratchLabel} 没有被删除，运行留下了残树`);

  // Last, so that it can see every check written above it - including this one's
  // own failure branch, which is why that branch says what it says rather than
  // repeating the success sentence.
  const carriesMeasurement = (text) => /[0-9]|没有|未|不是/.test(text);
  const silent = checks.filter((entry) => !entry.detail || entry.detail.includes('\n')
    || entry.detail.length < 12 || !carriesMeasurement(entry.detail))
    .map((entry) => `${entry.id}（${entry.detail ? entry.detail.length : 0} 字）`);
  const negative = checks.filter((entry) => !entry.passed
    && !/(未|没有|不是|不能|无|不符|不等|不一致|缺失|低于|拒)/.test(entry.detail))
    .map((entry) => entry.id);
  check('every-check-explains-itself-in-one-line', silent.length === 0 && negative.length === 0,
    silent.length === 0 && negative.length === 0
      ? `${checks.length + 1} 条检查每条都是单行自述、且失败的检查用的是否定式`
      : `有 ${silent.length} 条检查没有自述清楚（${silent.join('、')}），`
        + `${negative.length} 条检查的失败分支读起来像成功句（${negative.join('、')}）`);

  const failed = checks.filter((entry) => !entry.passed);
  return {
    schemaVersion: P.SCHEMA_VERSION,
    task: P.TASK,
    status: failed.length === 0 ? 'passed' : 'failed',
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - started,
    plan: planData,
    environment: env,
    archive: {
      path: relative(ROOT, built.archive).split(sep).join('/'),
      bytes: built.archiveBytes,
      sha256: built.archiveSha256,
      unpackedBytes: built.totals.unpackedBytes,
      entries: built.totals.entries,
      profile: BUILT_PROFILE,
      appVersion: built.app.version,
      runtime: built.runtimes,
      manifestBytes: payload.manifestBytes,
      manifestEntries: manifest.entries.length,
      exclusionsBiting: bites,
    },
    profiles: otherProfiles,
    readings,
    payload: guarded('payload', {
      verified: payload.verified,
      unreadable: payload.unreadable,
      crcMismatch: payload.crcMismatch,
      digestMismatch: payload.digestMismatch,
      forbiddenHits,
      peImages: payload.peImages,
      peErrors: payload.peErrors,
    }),
    dependencies: guarded('dependencies', {
      declared: declaredDependencies,
      importedFromOut: imported.names,
      scannedFiles: imported.scanned,
      scannedExpected: outJavascript.length,
      closure: dependency.names,
      runtimeModuleCount: dependency.runtimeModules.length,
      missingModules: dependency.missing,
      missingRelative: dependencyFiles.missing,
      allowedEntryPrefixes: P.ALLOWED_ENTRY_PREFIXES,
      allowedEntries: allowedEntries.length,
      reachableNodeModules: reachable,
    }),
    purity: {
      secondArchiveSha256: second.archiveSha256,
      identicalEntries: identical.length,
      differingEntries: differing.map(({ name }) => name),
      movedSources,
      unexplained,
      nameOrderAgrees,
    },
    tree: {
      confirmedOnDisk,
      composedInManifest,
      declaredComposed: [...composedPaths],
      composedMissing,
      composedMustBeAbsent: composedSurplus,
      listedBytesWithoutManifest: listedBytes,
      drifted,
      archiveMtimeMs: archiveMtime,
    },
    launcher: {
      source: P.LAUNCHER_SOURCE,
      modules: launcherModules,
      declaredModules,
      forbiddenModules: P.FORBIDDEN_LAUNCHER_MODULES,
      forbiddenFound: forbiddenImports,
      bindingSources: BOUND_SOURCES,
      missingBindingSources: missingBound,
    },
    launch: guarded('launch', {
      selfCheck,
      selfCheckKeysRead: SELF_CHECK_KEYS,
      selfCheckKeysMissing: missingSelfCheckKeys,
      smokeMarkerFound: smokeStarted,
      smokeExitStatus: smokeRun.status,
      smokeAttemptsUsed,
      smokeAttemptStatuses: smokeAttempts.map((run) => run.status),
      smokeAttemptsLostToTheSandboxGpu: smokeGpuAborts,
      smokeTail: smokeOutput.trim().split('\n').slice(-2).join(' | ').slice(0, 200),
    }),
    checks,
    failedCheckIds: failed.map((entry) => entry.id),
    redactions,
    knownLimitations: LIMITATIONS,
    temporaryRemoved: scratchRemoved,
    sourceSha256: Object.fromEntries(BOUND_SOURCES
      .map((path) => [path, existsSync(join(ROOT, path)) ? sha256Normalised(join(ROOT, path)) : null])),
  };
}

/**
 * The files this board's evidence depends on, so that a reader can tell whether
 * the artifact still describes the tree in front of them.
 *
 * A missing file is recorded as `null` rather than thrown: this list is written
 * by hand and a missing member means *this board is incomplete*, which is a
 * named red check - `every-bound-source-is-on-disk` - and not a stack trace that
 * arrives before the artifact is written, leaving the reader no evidence at all.
 */
const BOUND_SOURCES = [
  'tools/portable/profile.mjs',
  'tools/portable/walk.mjs',
  'tools/portable/deps.mjs',
  'tools/portable/zip-write.mjs',
  'tools/portable/windows-powershell.mjs',
  'tools/portable/zip-read.mjs',
  'tools/portable/build-portable.mjs',
  'tools/portable/portable-start.mjs',
  'tools/portable/run-portable-acceptance.mjs',
  'tests/product/portable-package-contract.test.mjs',
];

/**
 * What this board does not establish.  Written as facts about the run rather than
 * as apologies, and at least one of them is the reason a reader should not read
 * "passed" as "will work on your laptop".
 */
const LIMITATIONS = [
  '内存与处理器核数只在本机实测通过，没有在少核／小内存机器上校验下限，因此说明里把它们标为一句话而不是数字',
  '只构建了精简档；完整档加入 MarkItDown 依赖树与 MinerU 运行时的体积由本验收台实测量出并记在 profiles 里，但完整档本身没有被打包、解压或启动过',
  '解压只在本机 Windows 自带的 tar.exe 与 PowerShell Expand-Archive 上验证，没有在 7-Zip、WinRAR 或资源管理器右键解压上验证',
  '没有在磁盘不足、只读介质、杀毒软件拦截或中文长路径下解压过——这些条件属 T09.2 的范围，本板块不重测',
  '便携包不做安装、不写注册表，也没有做代码签名，因此首次运行时可能被 SmartScreen 提示',
  'PE 架构读数覆盖包内全部 .exe；.dll 与 .pyd 的机器类型没有逐个读，它们与 .exe 同批构建因此未单独断言',
  '启动验证依赖产品既有的 T011_SMOKE 冒烟钩子（加载真实窗口后退出），它证明主进程与渲染进程能起来，不证明任何一个面板在真实案件材料下可用；界面可用性属 P05 与 P06',
  '启动验证在本机执行，且必须显式清掉本沙箱预置的 ELECTRON_RUN_AS_NODE=1；真实用户的命令行不会有这个变量',
  '两次构建的一致性只宣示到「同一棵树、同一台机器」；换机器构建会改变压缩包的字节，摘要只对同一次交付有意义',
  '「解压即可启动」的判据止于应用报出就绪标记；OCR 与解析通道需要完整档，精简档里它们本来就不可用',
  '启动脚本的依赖集是静态读出来的（解析它自己的 import 行），不是运行时抓的：它证明这个脚本没有引入套接字模块，不证明它在运行中一次网络调用都没发生——后者属 T09.2 的断网场景',
  '操作系统下限的构建号（10.0.17763）是本板块对任务书「Windows 10/11」的操作化，不是任务书里的数字；引用只覆盖「Windows 10/11」这个族',
  '依赖闭包是静态读出来的：扫的是应用产物里成句的 import／require 行，用模板串拼出来的动态 import 扫不到。静态导入是构建产物的形状，其余由启动冒烟兜底',
  '解压必须在仓库之外进行，否则 Node 会从 out/main/index.js 向上走到本仓库的 node_modules，把缺失的依赖补上；本验收台把暂存目录放在系统临时目录，并由一条检查守住这件事',
  '依赖闭包只跟到「包自己的 exports 点名的运行时模块 + 它们的相对导入」；包在运行时用字符串拼路径去读的文件不在这个闭包里，需要靠启动冒烟与既有验收台覆盖',
  '启动读数需要 Chromium 起一个 GPU 进程；构建沙箱不给这个进程（实测：不沙箱时报出就绪标记，沙箱内连同 --disable-gpu、--no-sandbox 的变体一起中止于 gpu_process_host），所以这一条读数只在宿主不沙箱化本进程时有效。这条限制影响的是读数能不能取到，不改变判据：解压目录里的应用仍必须报出就绪标记',
];

if (process.argv.includes('--plan')) {
  const data = plan();
  const problems = validatePlan(data);
  for (const line of problems) process.stderr.write(`PLAN FAILED: ${line}\n`);
  process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  process.stdout.write(`${P.REQUIREMENTS.length} requirements over ${P.PROFILES.length} profiles, `
    + `${P.REQUIRED_ENTRIES.length} required seams; plan is read-only and wrote no artifact\n`);
  process.exitCode = problems.length ? 1 : 0;
} else {
  const planProblems = validatePlan(plan());
  if (planProblems.length) {
    for (const line of planProblems) process.stderr.write(`PLAN FAILED: ${line}\n`);
    process.stdout.write('plan is invalid; no artifact was written and nothing was built\n');
    process.exit(1);
  }
  const artifact = await run();
  await mkdir(ARTIFACT_DIR, { recursive: true });
  await writeFile(ARTIFACT, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  for (const entry of artifact.checks.filter((candidate) => !candidate.passed)) {
    process.stderr.write(`FAILED ${entry.id}: ${entry.detail}\n`);
  }
  process.stdout.write(`${artifact.status}: ${artifact.checks.length} checks over `
    + `${artifact.archive.entries} archive entries in ${artifact.elapsedMs} ms -> `
    + 'artifacts/T09.3/portable-acceptance.json\n');
  process.exitCode = artifact.status === 'passed' ? 0 : 1;
}

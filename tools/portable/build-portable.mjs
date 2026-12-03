// The T09.3 packager: build the portable ZIP.
//
// Usage:
//   node tools/portable/build-portable.mjs                  # build the core archive
//   node tools/portable/build-portable.mjs --profile full
//   node tools/portable/build-portable.mjs --out <path.zip>
//   node tools/portable/build-portable.mjs --summary        # print the facts, write nothing
//
// Three properties this file is responsible for, and the reason each one is
// implemented the way it is:
//
//   * **确定性**.  Nothing time-dependent goes into the archive: no timestamp,
//     no build id, no absolute path.  Two builds of the same tree produce the
//     same bytes, which is what lets the digest in the delivery document mean
//     "this delivery" rather than "a delivery".
//
//   * **自描述**.  The archive carries `便携清单.json`, which lists every other
//     entry with its byte count and SHA-256 and states the package totals.  The
//     launcher re-derives those totals from the extracted files, so a truncated
//     download or a half-finished extraction is refused by the package itself
//     rather than surfacing later as a strange crash.
//
//   * **文档即读数**.  `使用说明.txt` states the package size, the runtime
//     versions and the hardware requirements, and every number in it is measured
//     here.  Interpolating a number into the document and re-deriving it later is
//     the only way "文档说明体积和硬件需求" becomes checkable rather than
//     assertive.

import { closeSync, mkdirSync, openSync, readFileSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as P from './profile.mjs';
import { specifiersAcross } from './deps.mjs';
import { measureBuffer, measureFile, writeArchive, digestFile } from './zip-write.mjs';
import { byRole, selectRoots } from './walk.mjs';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const ELECTRON_VERSION_FILE = 'node_modules/electron/dist/version';
const PYTHON_LOCK_FILE = 'references/runtime/python-3.12.10-embed-amd64.files.json';
const SOURCE_MANIFEST = 'package.json';

/** The application's identity, read from the same manifest Electron reads. */
export function appInfo(rootDir = ROOT) {
  const manifest = JSON.parse(readFileSync(join(rootDir, SOURCE_MANIFEST), 'utf8'));
  return { name: manifest.name, version: manifest.version, entry: manifest.main, author: manifest.author };
}

/**
 * The two runtime identities, read from files *inside* the package rather than
 * from the machine that built it:
 *
 *   * Electron ships its own `version` file in its distribution.
 *   * The embedded interpreter has no version file, so the version comes from the
 *     lock the native host verifies the interpreter tree against.  That is a
 *     claim about intent, so the launcher's self-check separately *runs* the
 *     packaged interpreter, and the acceptance cross-checks the two: the lock
 *     says 3.12.10, and the interpreter has to say the same thing.
 */
export function runtimeInfo(rootDir = ROOT) {
  const electron = readFileSync(join(rootDir, ELECTRON_VERSION_FILE), 'utf8').trim();
  const lock = JSON.parse(readFileSync(join(rootDir, PYTHON_LOCK_FILE), 'utf8'));
  return { electron, python: lock.version, pythonLockArtifact: lock.artifact };
}

const CMD_HEADER = [
  '@echo off',
  'chcp 65001 >nul',
  'rem T09.3 portable launcher uses only the packaged runtime and start script.',
  'rem No PATH lookup or installed Node, Python, or Electron is required.',
  'setlocal',
  'set "HERE=%~dp0"',
  // The launcher itself runs under the packaged Electron in Node mode; the
  // launcher removes this variable again for the window it starts, because an
  // Electron that inherits it refuses to create a window.
  'set "ELECTRON_RUN_AS_NODE=1"',
].join('\r\n');

function commandText(lines) {
  return `${CMD_HEADER}\r\n${lines.join('\r\n')}\r\nendlocal\r\n`;
}

export function launcherCommand() {
  return commandText(['"%HERE%runtime\\electron\\electron.exe" "%HERE%tools\\portable-start.mjs" %*']);
}

export function selfCheckCommand() {
  return commandText([
    '"%HERE%runtime\\electron\\electron.exe" "%HERE%tools\\portable-start.mjs" --self-check',
    'pause',
  ]);
}

export function appManifestText(app) {
  // A minimal manifest: the workspace manifest carries dependencies and scripts
  // that describe how this repository is built, which is not what the portable
  // package is.  Three fields matter and each one was found by measurement rather
  // than copied: Electron reads `main`; the launcher's self-check reports
  // `version`; and `type` decides whether `out/main/index.js` is parsed as the ES
  // module it is.  Leaving `type` out does not fail - Node reparses the file and
  // prints a MODULE_TYPELESS_PACKAGE_JSON warning - which is exactly the kind of
  // "works but wrong" that a package should not ship.
  return `${JSON.stringify({
    name: app.name,
    version: app.version,
    type: 'module',
    productName: P.PRODUCT_NAME,
    author: app.author,
    private: true,
    main: `./${P.APP_ENTRY}`,
  }, null, 2)}\n`;
}

/**
 * The composed entries whose bytes are known before the totals are: the app
 * manifest, the two `.cmd` launchers, and nothing else.  `使用说明.txt` and
 * `便携清单.json` quote the totals, so their bytes are found by the fixed point
 * below and they are not in this table.
 *
 * The table exists so that a declaration cannot outrun its implementation: an
 * entry marked `fromTotals: false` in `NON_ROOT_ENTRIES` with no body here makes
 * `composeArchive` refuse to build, rather than shipping an empty file.
 */
const COMPOSED_TEXT = {
  [P.APP_MANIFEST_NAME]: (app) => appManifestText(app),
  [P.LAUNCHER_NAME]: () => launcherCommand(),
  [P.SELFCHECK_NAME]: () => selfCheckCommand(),
};

/** A requirement's sentence with its measurement hole filled in.
 *
 * The hole is filled from the same fact bag the document's own fact rows are
 * written from, so the requirement sentence and the row cannot disagree about the
 * package size. */
export function requirementStatement(requirement, facts) {
  return requirement.statement.replace('<unpacked-bytes>', String(facts['unpacked-bytes']));
}

/** The document, rendered around a fact bag keyed by `INSTRUCTION_FACT_KEYS`. */
export function instructionsText(profile, facts, roles) {
  const breakdown = P.ROLES
    .filter((role) => roles?.[role])
    .map((role) => `${role} ${roles[role]}`)
    .join('，');
  return [
    `${P.PRODUCT_NAME} · 便携版（${profile.label}）`,
    '署名：金桥百信（深圳）律师事务所 李金海',
    '',
    '一、这是什么',
    `本目录是${P.PRODUCT_NAME}的便携发行包。解压后不需要安装，也不需要这台机器上`,
    '已有 Node、Python 或 Electron——应用本体、Python 解释器和 Electron 运行时都在',
    '这一个目录里。',
    '',
    '二、怎么启动',
    '完整档由 Paddle 文档服务读取 DOCX、TXT 和 HTML，并使用随包提供的 PaddleOCR CPU 模型识别 PDF。运行时不会联网下载模型。',
    '支持中文或 ASCII 目录解压（推荐简短路径，例如 C:\\CaseRedactor-Paddle）；',
    '四个自研原生宿主已启用 Windows 长路径支持（longPathAware）。',
    `双击 ${P.LAUNCHER_EXE_NAME} 即可直接启动（无黑框）；亦保留 ${P.LAUNCHER_NAME} 供命令行调用。`,
    `若想先确认包是完整的，双击 ${P.SELFCHECK_NAME}（等价于带 --self-check 启动）。`,
    '它会逐个核对包内文件的字节数与摘要，打印包内运行时版本，并用包内解释器跑一次',
    '真实的脱敏扫描。自检输出以 PORTABLE-SELF-CHECK-OK 结尾即为通过。',
    '',
    '三、体积',
    `解压后整包 ${facts['unpacked-bytes']} 字节，共 ${facts.entries} 个文件。`,
    `按角色分：${breakdown}。`,
    '',
    '四、硬件与系统运行前置',
    ...P.REQUIREMENTS.map((requirement) => `- ${requirementStatement(requirement, facts)}`
      + (requirement.kind === 'minimum' ? '' : '（此为实测环境，不构成下限）')),
    '- 系统运行时前置：Windows 10/11 内置 .NET Framework 4.8（用于四个自研原生宿主，不重分发 .NET 运行时）与 Microsoft Visual C++ 2015-2022 Redistributable (x64)。',
    '',
    '五、本包不含什么',
    ...(profile.without.length
      ? profile.without.map((item) => `- 不含 ${item.path}：${item.why}`)
      : ['- 本档已包含全部通道运行时。']),
    ...(profile.without.length
      ? ['因此解析通道与 OCR 通道需要完整档；需要完整用户旅程时请索取完整档压缩包。']
      : []),
    '',
    '六、目录里都是什么',
    '  runtime/electron    包内 Electron 运行时（应用窗口由它承载）',
    '  .runtime/python     包内 Python 解释器（脱敏引擎由它执行）',
    ...(profile.id === 'full' ? ['  .runtime/paddleocr-cpu  PaddleOCR CPU 解释器、依赖及离线模型'] : []),
    '  python-core/        脱敏引擎源码',
    '  out/                应用构建产物',
    '  desktop/assets/     材料脱敏助手的窗口图标',
    '  references/         完整性清单与第三方许可',
    `  ${P.NOTICE_NAME}  第三方开源软件、模型及运行库许可声明与归属清单`,
    `  tools/              ${P.LAUNCHER_IN_ARCHIVE}（启动脚本本体）`,
    `  ${P.MANIFEST_NAME}  包内每个文件的字节数与 SHA-256，以及整包合计`,
    '',
    '七、这个包在哪里被验证过',
    `包内每个文件的摘要由${P.MANIFEST_NAME}记录，并由启动脚本在每次启动前核对；本包的体积、`,
    '运行时版本与硬件需求由本项目 T09.3 便携 ZIP 验收台从压缩包本身重新测量并逐项比对，',
    '验收记录见仓库 docs/verification/T09.3-便携ZIP验收.md。',
    '',
    P.FACTS_BEGIN,
    ...P.INSTRUCTION_FACT_KEYS.map((key) => `${key}=${facts[key] ?? ''}`),
    P.FACTS_END,
    '',
  ].join('\n');
}

export function manifestText(profile, listedRecords, totals, runtimes, app) {
  return `${JSON.stringify({
    schemaVersion: P.SCHEMA_VERSION,
    task: P.TASK,
    product: P.PRODUCT_NAME,
    appVersion: app.version,
    profile: profile.id,
    archiveRoot: P.ARCHIVE_ROOT,
    // The totals cover the whole archive *including this file*, which is why the
    // list below excludes it: a manifest cannot carry its own digest.
    declaredEntries: totals.entries,
    declaredBytes: totals.unpackedBytes,
    runtime: { electron: runtimes.electron, python: runtimes.python },
    selfDigestExcluded: P.MANIFEST_NAME,
    exclusions: P.EXCLUSIONS.map((rule) => rule.id),
    entries: listedRecords.map((record) => ({
      path: record.path, role: record.role, bytes: record.bytes, sha256: record.sha256,
    })),
  }, null, 2)}\n`;
}

/** One archive entry: measured once, written once.
 *
 * `compress: false` computes the same digests and the same sizes but skips the
 * deflate step.  That exists for `--summary`, which has to size the `full`
 * profile - several hundred megabytes of MinerU runtime, whose payload would be
 * compressed only to be thrown away.  The totals it reports are unaffected: the
 * manifest and the user document are *uncompressed* lengths, so the only thing
 * the flag changes is how long the summary takes.  Entries produced this way have
 * no compressed payload and must not be handed to `writeArchive`.
 */
function zipEntryFor(item, compress = true) {
  const name = P.archiveNameFor(item.path);
  const method = compress && !P.isStored(item.path) ? 'deflate' : 'store';
  if (item.source) {
    return {
      name, path: item.path, role: item.role, source: item.source,
      ...measureFile(item.source, method),
      // A stored entry is streamed from disk while the archive is written, so
      // the archive is never asked to hold a 234 MB runtime executable in
      // memory.  The handle shape is the one `writeArchive` consumes.
      open: () => {
        const descriptor = openSync(item.source, 'r');
        return {
          readSync: (buffer, offset, length) => readSync(descriptor, buffer, offset, length, null),
          close: () => closeSync(descriptor),
        };
      },
    };
  }
  return {
    name, path: item.path, role: item.role, generated: true,
    ...measureBuffer(item.data, method),
    open: null,
  };
}

const sortEntries = (entries) => [...entries]
  .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));

/**
 * The packages the *selected* output imports by name, against the declaration.
 *
 * This runs before anything is written and refuses the build, because the failure
 * it prevents is invisible in the archive: a missing `node_modules` makes the
 * packaged application raise a native error dialog and wait, which reads as a slow
 * start rather than as a broken package.  The reading is taken over the files that
 * will actually ship, not over `out/` on disk, so an import that only exists in an
 * excluded acceptance entrypoint does not invent a dependency.
 */
export function declaredDependencyReading(files, rootDir = ROOT) {
  const targets = files
    .filter((item) => item.path.startsWith('out/') && /\.(js|mjs|cjs)$/.test(item.path))
    .map((item) => item.path);
  const reading = specifiersAcross(
    { has: () => true, read: (path) => readFileSync(join(rootDir, path)) },
    targets,
  );
  const declared = [...P.APP_RUNTIME_DEPENDENCIES].sort();
  if (reading.names.join('|') !== declared.join('|')) {
    throw Error('PORTABLE_DEPENDENCIES_DECLARED_WRONG: 会被打进包的应用产物按名字导入的是 '
      + `${JSON.stringify(reading.names)}，而 APP_RUNTIME_DEPENDENCIES 声明的是 ${JSON.stringify(declared)}；`
      + '要么把新依赖写进声明，要么它不该按名字导入。');
  }
  return reading;
}

/**
 * Compose the archive's entries without writing anything.
 *
 * The two totals are a fixed point: the manifest states a byte total that
 * includes the manifest itself, and the user document states the same total, so
 * the value has to be found by iterating rather than assumed.  Convergence is
 * asserted - a build that cannot settle is a refused build, not an archive with a
 * wrong number in it.
 */
export function composeArchive(profileId, { rootDir = ROOT, transform, compress = true, selection } = {}) {
  const profile = P.profileById(profileId);
  const app = appInfo(rootDir);
  const runtimes = runtimeInfo(rootDir);
  // `selection` exists so that the acceptance can compose a second archive from
  // *the same input list* the first one used.  Without it, a re-walk in the middle
  // of a session that is also editing the tree reports a difference in the two
  // compositions that has nothing to do with the thing being compared.  The CLI
  // never passes it: a real build always walks.
  const { selected, bites } = selection
    ?? selectRoots(profile.roots, { exclusions: P.EXCLUSIONS, rootDir });
  // A stray backend dependency is a refused build. Dropping a locked runtime
  // file silently would leave an archive that fails native integrity checks.
  for (const { path } of selected) {
    if (P.FORBIDDEN_ENTRY_PATTERNS.some(rule => rule.id === 'legacy-ocr-payload' && rule.pattern.test(path)))
      throw Error(`PORTABLE_LEGACY_OCR_PAYLOAD: ${path}`);
  }

  const declaredWithoutTotals = P.NON_ROOT_ENTRIES
    .filter((entry) => entry.composed && !entry.fromTotals).map((entry) => entry.path).sort();
  const builtWithoutTotals = Object.keys(COMPOSED_TEXT).sort();
  if (declaredWithoutTotals.join('|') !== builtWithoutTotals.join('|')) {
    throw Error(`PORTABLE_GENERATOR_MISSING: 声明 ${JSON.stringify(declaredWithoutTotals)} `
      + `与实现 ${JSON.stringify(builtWithoutTotals)} 不是同一集合`);
  }

  const files = selected.slice();
  declaredDependencyReading(files, rootDir);
  const generated = P.NON_ROOT_ENTRIES.map((entry) => ({
    path: entry.path,
    role: entry.role,
    data: entry.composed
      ? (entry.fromTotals ? null : Buffer.from(COMPOSED_TEXT[entry.path](app), 'utf8'))
      : readFileSync(join(rootDir, entry.source)),
  }));
  if (transform) transform({ files, generated });

  const documentItem = generated.find((item) => item.path === P.README_NAME);
  const manifestItem = generated.find((item) => item.path === P.MANIFEST_NAME);
  // Everything whose bytes are already known: the selected files and the four
  // generated files that do not depend on the totals.  410 MB gets hashed once,
  // not once per iteration.
  const fixedEntries = [...files, ...generated.filter((item) => item.data !== null)]
    .map((item) => zipEntryFor(item, compress));
  const fixedBytes = fixedEntries.reduce((total, entry) => total + entry.bytes, 0);
  const roles = byRole([...files, ...generated]);
  // Derived from the declaration rather than from the two entries the fixed point
  // owns: the count is what the manifest states, and the manifest is the thing a
  // reader trusts.
  const entryCount = files.length + P.NON_ROOT_ENTRIES.length;

  let declared = { entries: 0, unpackedBytes: 0 };
  let document = null;
  let listed = null;
  let settled = false;
  for (let round = 0; round < 8 && !settled; round += 1) {
    document = zipEntryFor({
      ...documentItem,
      data: Buffer.from(instructionsText(profile, P.factBag({
        profile: profile.id,
        entries: declared.entries,
        unpackedBytes: declared.unpackedBytes,
        electron: runtimes.electron,
        python: runtimes.python,
        appVersion: app.version,
      }), roles), 'utf8'),
    }, compress);
    listed = [...fixedEntries, document];
    const text = (totals) => manifestText(profile, listed, totals, runtimes, app);
    let candidate = declared;
    for (let pass = 0; pass < 4; pass += 1) {
      const next = {
        entries: entryCount,
        unpackedBytes: fixedBytes + document.bytes + Buffer.byteLength(text(candidate), 'utf8'),
      };
      if (next.entries === candidate.entries && next.unpackedBytes === candidate.unpackedBytes) break;
      candidate = next;
    }
    settled = candidate.entries === declared.entries && candidate.unpackedBytes === declared.unpackedBytes;
    declared = candidate;
  }
  if (!settled) throw Error('PORTABLE_TOTALS_DO_NOT_SETTLE');

  const manifest = zipEntryFor({
    ...manifestItem,
    data: Buffer.from(manifestText(profile, listed, declared, runtimes, app), 'utf8'),
  }, compress);
  const entries = sortEntries([...listed, manifest]);
  const unpackedBytes = entries.reduce((total, entry) => total + entry.bytes, 0);
  if (unpackedBytes !== declared.unpackedBytes || entries.length !== declared.entries) {
    throw Error(`PORTABLE_TOTALS_DO_NOT_SETTLE: declared ${JSON.stringify(declared)}, `
      + `actual ${unpackedBytes} over ${entries.length}`);
  }
  return {
    profile, app, runtimes, entries, bites, roles,
    totals: { entries: entries.length, unpackedBytes },
  };
}

export async function buildPortable(profileId, { rootDir = ROOT, out, transform } = {}) {
  const composed = composeArchive(profileId, { rootDir, transform });
  const target = out ?? join(rootDir, P.ARCHIVE_DIR, P.archiveFileFor(profileId, composed.app.version));
  mkdirSync(dirname(target), { recursive: true });
  const written = await writeArchive(target, composed.entries);
  return {
    ...composed,
    archive: target,
    archiveBytes: written.bytes,
    archiveSha256: digestFile(target),
  };
}

function main() {
  const argv = process.argv.slice(2);
  const profileIndex = argv.indexOf('--profile');
  const profileId = profileIndex === -1 ? 'core' : argv[profileIndex + 1];
  const outIndex = argv.indexOf('--out');
  const out = outIndex === -1 ? undefined : argv[outIndex + 1];
  if (argv.includes('--summary')) {
    const composed = composeArchive(profileId, { compress: false });
    process.stdout.write(`${JSON.stringify({
      profile: profileId,
      compressed: false,
      totals: composed.totals,
      roles: composed.roles,
      runtime: composed.runtimes,
      appVersion: composed.app.version,
      bites: Object.fromEntries(Object.entries(composed.bites).map(([id, list]) => [id, list.length])),
    }, null, 2)}\n`);
    return;
  }
  buildPortable(profileId, { out }).then((built) => {
    process.stdout.write(`${P.TASK} ${profileId}: ${built.totals.entries} entries, `
      + `${built.totals.unpackedBytes} bytes unpacked -> ${built.archiveBytes} bytes, `
      + `sha256 ${built.archiveSha256.slice(0, 16)}...\n`);
  }).catch((error) => {
    process.stderr.write(`BUILD FAILED: ${error && error.stack ? error.stack : error}\n`);
    process.exitCode = 1;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

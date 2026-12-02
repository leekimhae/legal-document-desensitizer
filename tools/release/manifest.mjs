// T09.5 declarations: what a release manifest, a final NOTICE and a license
// directory have to state about *these* archives, and how each statement is
// re-derived from the archive rather than from anything written down here.
//
// The task book's row is two halves.  The task column names the deliverables
// ("发布清单与 NOTICE"), and the acceptance cell names the reading axes
// ("验证压缩包内容、SHA-256、版本、许可证、无缓存/测试材料/秘密").  Both halves are
// read out of the repository by the board (`taskBookRow` below) rather than
// retyped, because a board that paraphrases its own requirements is a board
// nobody can check against the task book.
//
// A third deliverable is not in the row at all: T00.2 §9 hands T09.5 the license
// directory ("扫描真实便携 ZIP，生成最终 NOTICE、许可证目录和发行清单"), so the
// declaration carries its citation too.  Nothing here is derived from the
// candidate list at the repository root: `THIRD_PARTY_NOTICES.DRAFT.md` says in
// its own words that it must not be renamed and shipped, and
// `the-notice-carries-no-draft-or-unfilled-placeholders` is what enforces that
// the shipped NOTICE did not start life as that file.

/** The task book, and the two lines this board quotes out of it. */
export const TASK_BOOK = 'docs/产品设计与分阶段任务书.md';
export const TASK = 'T09.5';
export const SCHEMA_VERSION = 1;
export const LICENSE_AUDIT = 'docs/research/T00.2-许可证审计.md';
export const BASELINE = 'references/licenses/T00.2-license-baseline.json';
export const DRAFT_NOTICE = 'THIRD_PARTY_NOTICES.DRAFT.md';
export const PROFILE_MODULE = 'tools/portable/profile.mjs';
export const MARKITDOWN_BUNDLE = 'references/markitdown/offline-bundle.json';

export { PRODUCT_NAME as PRODUCT } from '../portable/profile.mjs';
export const PRODUCT_NAME = 'legal-redactor';
export const RELEASE_DIR = 'releases/portable';
export const PIN = 'contracts/release/portable-delivery-v1.json';
export const SHIP_DATE = '2026-09-17';

export const RELEASE_MANIFEST_NAME = '发布清单.json';
export const NOTICE_NAME = 'THIRD_PARTY_NOTICES.md';
export const LICENSE_DIR_NAME = 'licenses';
export const LICENSE_INDEX_NAME = 'licenses/索引.json';

/** `releases/portable/release-<profile>-<version>/`, beside the archive it describes. */
export function releaseFolderFor(profileId, version) {
  return `${RELEASE_DIR}/release-${profileId}-${version}`;
}

/** The archive a release folder describes, by the T09.3 naming rule. */
export function archiveFor(profileId, version) {
  return `${RELEASE_DIR}/${PRODUCT_NAME}-portable-${profileId}-${version}.zip`;
}

/**
 * The three deliverables, each with the line in the repository that names it.
 *
 * `verify` names the axis of the acceptance cell this deliverable answers, so a
 * deliverable that nobody measured is visible as an empty cell rather than as a
 * shorter list.
 *
 * `taskBookName` is how the task book spells it, which is deliberately not the
 * same as `name`: the row says `NOTICE` and this file says `最终 NOTICE`, because
 * "final" is what makes it different from the draft it replaces.  Keeping both
 * lets the generator check that its deliverable list is exactly the row's list
 * without either side having to adopt the other's wording.  The third deliverable
 * has no `taskBookName` because the row does not mention it - T00.2 §9 hands it
 * over - and that absence is the statement, not an oversight.
 *
 * `path` is where it lands inside the release folder.
 */
export const DELIVERABLES = [
  {
    id: 'release-manifest',
    name: '发布清单',
    taskBookName: '发布清单',
    path: RELEASE_MANIFEST_NAME,
    source: { file: TASK_BOOK, contains: '| T09.5 | 发布清单与 NOTICE |', part: 'task' },
    verify: ['压缩包内容', 'SHA-256', '版本', '许可证', '无缓存/测试材料/秘密'],
  },
  {
    id: 'notice',
    name: '最终 NOTICE',
    taskBookName: 'NOTICE',
    path: NOTICE_NAME,
    source: { file: TASK_BOOK, contains: '| T09.5 | 发布清单与 NOTICE |', part: 'task' },
    verify: ['版本', '许可证'],
  },
  {
    id: 'license-directory',
    name: '许可证目录',
    taskBookName: null,
    path: `${LICENSE_DIR_NAME}/`,
    source: { file: LICENSE_AUDIT, contains: '生成最终 NOTICE、许可证目录和发行清单', part: 'statement' },
    verify: ['许可证'],
  },
];

/**
 * The five axes, quoted in the order the acceptance cell lists them.
 *
 * The first one is `压缩包内容`, not `内容`: the cell reads
 * `验证压缩包内容、SHA-256、版本、许可证、无缓存/测试材料/秘密`, and the split rule
 * below strips the single word `验证`.  Calling the axis `内容` would mean also
 * claiming that `压缩包` belongs to the prefix, which is an interpretation of
 * where the noun phrase ends - and this table is supposed to be a mechanical
 * restatement of the cell, so that the board can prove the restatement is exact
 * rather than argue that it is fair.
 */
export const VERIFICATION_AXES = ['压缩包内容', 'SHA-256', '版本', '许可证', '无缓存/测试材料/秘密'];

/** ... and the phrase each axis is split out of, so the split can be checked. */
export const AXIS_CELL_PREFIX = '验证';

/**
 * The archive roots, which are a *partition*: every entry belongs to exactly one
 * of them, and the counts below are re-derived from the archive rather than
 * trusted.  This is the coarsest statement the board can make about "压缩包内容"
 * that a reader can falsify entry by entry, so it is the one it makes.
 *
 * `owner.kind` is one of:
 *   first-party  - written in this repository; carries no third-party license
 *   component    - one named third-party component owns the whole root
 *   node-package - one component per `node_modules/<name>/` found in the archive
 *   distribution - refined further: the license-bearing units are the
 *                  `*.dist-info` directories inside it
 */
export const ARCHIVE_ROOTS = [
  { id: 'app-bundle', prefix: 'out/', owner: { kind: 'first-party' }, profiles: ['core', 'full'] },
  { id: 'engine', prefix: 'python-core/', owner: { kind: 'first-party' }, profiles: ['core', 'full'] },
  { id: 'tooling', prefix: 'tools/', owner: { kind: 'first-party' }, profiles: ['core', 'full'] },
  { id: 'reference-evidence', prefix: 'references/', owner: { kind: 'first-party' }, profiles: ['core', 'full'] },
  { id: 'embedded-interpreter', prefix: '.runtime/python/', owner: { kind: 'component', componentId: 'runtime-cpython' }, profiles: ['core', 'full'] },
  { id: 'app-runtime-dependencies', prefix: 'node_modules/', owner: { kind: 'node-package' }, profiles: ['core', 'full'] },
  { id: 'electron-runtime', prefix: 'runtime/electron/', owner: { kind: 'component', componentId: 'runtime-electron' }, profiles: ['core', 'full'] },
  { id: 'parser-runtime', prefix: '.runtime/markitdown-0.1.7/', owner: { kind: 'component', componentId: 'runtime-markitdown' }, profiles: ['full'] },
  { id: 'ocr-interpreter', prefix: '.runtime/mineru-3.4.5-cpu/python/', owner: { kind: 'component', componentId: 'runtime-cpython' }, profiles: ['full'] },
  { id: 'ocr-packages', prefix: '.runtime/mineru-3.4.5-cpu/packages/', owner: { kind: 'component', componentId: 'runtime-mineru' }, profiles: ['full'] },
  { id: 'ocr-weights', prefix: '.runtime/mineru-3.4.5-cpu/models/', owner: { kind: 'component', componentId: 'model-mineru-vlm' }, profiles: ['full'] },
];

/**
 * The files the packager writes at the archive root.  Declared by name rather
 * than covered by a prefix, so an archive that grew a sixth root file without
 * anyone saying what it is becomes a red check instead of an unclaimed entry.
 */
export const ROOT_FILES = ['package.json', '使用说明.txt', '便携清单.json', 'start-portable.cmd', '自检.cmd'];

/**
 * Components whose evidence is a declared path rather than an enumerated unit.
 *
 * `licenseFiles` are archive-relative paths (or, for the bundled packages,
 * repository paths) and are digested by the board; `version` names the file the
 * version is read out of, so a component cannot be renamed across a release
 * without the manifest noticing.
 */
export const SPECIAL_COMPONENTS = [
  {
    id: 'runtime-electron',
    name: 'Electron',
    kind: 'runtime',
    roots: ['runtime/electron/'],
    profiles: ['core', 'full'],
    license: 'MIT',
    licenseClaim: {
      source: 'archive-entry',
      marker: { path: 'runtime/electron/LICENSE', contains: 'Permission is hereby granted, free of charge' },
    },
    versionSources: [{ kind: 'archive-entry', path: 'runtime/electron/version' }],
    licenseFiles: [
      { path: 'runtime/electron/LICENSE', role: 'electron-license' },
      {
        path: 'runtime/electron/LICENSES.chromium.html',
        role: 'chromium-and-bundled-third-party',
        note: 'Chromium 及其随附第三方组件的逐条归属与许可证，原样转交，未翻译、未摘录',
      },
    ],
    why: 'Electron 的发行目录同时承载它自己（MIT）与 Chromium 及其随附第三方组件（LICENSES.chromium.html）',
  },
  {
    id: 'runtime-cpython',
    name: 'CPython（嵌入式发行版）',
    kind: 'runtime',
    roots: ['.runtime/python/', '.runtime/mineru-3.4.5-cpu/python/'],
    profiles: ['core', 'full'],
    license: 'PSF-2.0',
    licenseClaim: {
      source: 'archive-entry',
      marker: { path: '.runtime/python/LICENSE.txt', contains: 'PYTHON SOFTWARE FOUNDATION LICENSE' },
    },
    versionSources: [
      { kind: 'archive-entry-json', path: '便携清单.json', field: 'runtime.python' },
      { kind: 'file-name-pattern', path: 'references/runtime/python-3.12.10-embed-amd64.files.json', pattern: 'python-(\\d+\\.\\d+\\.\\d+)-embed' },
    ],
    licenseFiles: [{ path: '.runtime/python/LICENSE.txt', role: 'psf-license' }],
    why: 'OCR 运行时里另有一份同版本的嵌入式解释器（.runtime/mineru-3.4.5-cpu/python），与本组件同源',
  },
  {
    id: 'runtime-markitdown',
    name: 'MarkItDown 运行时（site-packages 环境）',
    kind: 'runtime-environment',
    roots: ['.runtime/markitdown-0.1.7/'],
    profiles: ['full'],
    license: null,
    licenseFiles: [],
    licenseTextRequired: false,
    why: '这一根装的是若干 Python 发行版（各自是一个许可证单元）以及它们之外的 .pth、.data、libs 等文件；本组件只记后者，本身没有独立的许可证原文',
  },
  {
    id: 'runtime-mineru',
    name: 'MinerU CPU 运行时（site-packages 环境）',
    kind: 'runtime-environment',
    roots: ['.runtime/mineru-3.4.5-cpu/packages/'],
    profiles: ['full'],
    license: null,
    licenseFiles: [],
    licenseTextRequired: false,
    why: '同上：MinerU 软件本体是其中一个 Python 发行版（mineru-3.4.5），随发行版自带自定义许可证原文',
  },
  {
    id: 'model-mineru-vlm',
    name: 'MinerU2.5-Pro-2605-1.2B（OCR 权重）',
    kind: 'model',
    roots: ['.runtime/mineru-3.4.5-cpu/models/'],
    profiles: ['full'],
    license: 'Apache-2.0',
    licenseClaim: {
      source: 'archive-entry',
      marker: { path: '.runtime/mineru-3.4.5-cpu/models/README.md', contains: 'license: apache-2.0' },
    },
    licenseFiles: [
      { path: '.runtime/mineru-3.4.5-cpu/models/README.md', role: 'model-card' },
      { path: 'references/mineru/licenses/mineru-model/Apache-2.0.txt', role: 'apache-2.0-text' },
      { path: 'references/mineru/licenses/mineru-model/UPSTREAM-README.md', role: 'upstream-model-card' },
    ],
    why: '权重本体 2,312,126,640 字节；模型卡（随包）与上游模型卡（references/mineru/licenses/mineru-model）都声明 apache-2.0，而 AGPL 的 pipeline 权重不得随包（见 BLOCKED_PATTERNS）',
  },
];

/**
 * Packages whose code is compiled into `out/renderer` rather than shipped as
 * files, with the evidence that says so.
 *
 * This table exists because a NOTICE generated by listing files would silently
 * omit React: `electron-vite` inlines it and `vite`'s minifier drops the license
 * banners (`Copyright` appears zero times in the shipped bundle), so the archive
 * carries the code and none of the attribution.  Each entry therefore declares
 * (a) the repository manifest its version comes from, (b) a literal that must be
 * present in the shipped bundle *and* in that package's own files *and* absent
 * from this repository's first-party sources - a needle that only the upstream
 * package can spell - and (c) the license text, which is *not* in the archive and
 * is therefore carried by the release directory from the pinned repository copy.
 */
export const BUNDLED_PACKAGES = [
  {
    id: 'npm-react',
    name: 'react',
    version: '19.2.8',
    license: 'MIT',
    manifest: 'node_modules/react/package.json',
    licenseFile: 'node_modules/react/LICENSE',
    licenseMarker: 'MIT License',
    bundleNeedle: 'react.transitional.element',
    shippedTree: null,
    why: '渲染层由 electron-vite 打包，React 的代码在 out/renderer 的 vendor chunk 里，包里没有它的独立目录',
  },
  {
    id: 'npm-react-dom',
    name: 'react-dom',
    version: '19.2.8',
    license: 'MIT',
    manifest: 'node_modules/react-dom/package.json',
    licenseFile: 'node_modules/react-dom/LICENSE',
    licenseMarker: 'MIT License',
    bundleNeedle: '__reactContainer',
    shippedTree: null,
    why: '同上；__reactContainer 是 react-dom 自己的标记，react 包里没有这个拼写',
  },
  {
    id: 'npm-scheduler',
    name: 'scheduler',
    version: '0.27.0',
    license: 'MIT',
    manifest: 'node_modules/.pnpm/scheduler@0.27.0/node_modules/scheduler/package.json',
    licenseFile: 'node_modules/.pnpm/scheduler@0.27.0/node_modules/scheduler/LICENSE',
    licenseMarker: 'MIT License',
    bundleNeedle: 'unstable_scheduleCallback',
    shippedTree: null,
    why: 'react-dom 的 dependencies 里点名 scheduler；标记与 react-dom 共享（react-dom 的 cjs 也提到这个 API 名），所以这一条证明的是「这一族的代码在包里」，不是「这些字节来自独立包」——限制如实记在产物里',
  },
];

/**
 * Components that ship as a tree in the archive and are enumerated from it.  The
 * id is built from the metadata inside the archive, so a package that moves
 * between the two runtimes keeps its identity, and a version bump renames it.
 */
export const DIST_OWNER_COMPONENTS = ['runtime-markitdown', 'runtime-mineru'];

/**
 * `references/mineru/licenses/<key>/` holds texts that upstream wheels do not
 * ship, and `references/mineru/supplemental-licenses.json` - which is itself in
 * the archive - declares every one of them with a digest and a source URL.
 *
 * So the key set is checked three ways rather than trusted: the directories that
 * exist, the keys this table can name a component for, and the packages the
 * in-archive declaration lists.  A text nobody can attribute is a finding, an
 * attributed key with no directory is a finding, and a declaration row whose
 * digest disagrees with the file that shipped is a finding.
 *
 * `kind: 'distribution-name'` resolves against the Python distributions found in
 * the archive, so the alias survives a version bump; `kind: 'component'` names a
 * row of SPECIAL_COMPONENTS directly.
 */
export const SUPPLEMENTARY_LICENSE_DIR = 'references/mineru/licenses/';
export const SUPPLEMENTARY_DECLARATION = 'references/mineru/supplemental-licenses.json';
export const SUPPLEMENTARY_ALIASES = {
  mineru: { kind: 'distribution-name', name: 'mineru' },
  'mineru-model': { kind: 'component', id: 'model-mineru-vlm' },
  magika: { kind: 'distribution-name', name: 'magika' },
  cobble: { kind: 'distribution-name', name: 'cobble' },
  'et-xmlfile': { kind: 'distribution-name', name: 'et_xmlfile' },
  flatbuffers: { kind: 'distribution-name', name: 'flatbuffers' },
  loguru: { kind: 'distribution-name', name: 'loguru' },
  openpyxl: { kind: 'distribution-name', name: 'openpyxl' },
  tokenizers: { kind: 'distribution-name', name: 'tokenizers' },
};

/**
 * The files this release must carry as they stand.  `contains` is a substring of
 * the archive-relative path; the check is that the file is in the archive, that
 * the board read it, and that the NOTICE points at it rather than restating it.
 *
 * These are the ones T00.2 named individually: an upstream that says "carry this
 * notice with the binary" is not satisfied by a summary of it.
 */
export const VERBATIM_NOTICES = [
  {
    id: 'onnxruntime-third-party',
    contains: 'onnxruntime/ThirdPartyNotices.txt',
    profiles: ['full'],
    why: 'onnxruntime 的原生库归属清单（345 KB，逐条列出随二进制分发的第三方组件），上游要求原样转交',
  },
  {
    id: 'chromium-third-party',
    contains: 'runtime/electron/LICENSES.chromium.html',
    profiles: ['core', 'full'],
    why: 'Chromium 及其随附第三方组件的逐条归属（20 MB），Electron 发行目录原样携带，不得摘录或翻译',
  },
  {
    id: 'numpy-license-files',
    contains: 'dist-info/licenses/numpy/',
    profiles: ['full'],
    why: 'numpy 的 METADATA 逐条声明 License-File，wheel 已把二十余份嵌套归属放在 dist-info/licenses/numpy/ 下',
  },
];

/**
 * Components whose license text is *not* inside the archive, and the repository
 * file the release directory copies it from.
 *
 * The observed set has to equal this set: a component that ships code without
 * attribution is the failure this axis exists to catch, and a row that is no
 * longer needed has to be deleted from here rather than left as a habit.  Two
 * species live in this list and both were found by measurement rather than by
 * reading the audit:
 *
 *   * MarkItDown's own MIT text, because the wheel does not carry it and the
 *     portable selector takes only `.runtime/markitdown-0.1.7/`.  T00.2 §4 makes
 *     attaching it a condition of shipping MarkItDown at all.
 *   * React, react-dom and scheduler, whose code `electron-vite` compiles into
 *     `out/renderer/assets/*.js`.  The archive therefore carries their code and
 *     none of their attribution - `Copyright` appears zero times in the shipped
 *     bundle - and no inventory driven by the archive's file list could have
 *     noticed, because there is no React file to notice.
 *
 * `declaredIn` names the repository file that already pins the text, so the copy
 * this release carries is a copy of a pinned text and not "some MIT text".
 */
export const TEXTS_OUTSIDE_THE_ARCHIVE = [
  {
    componentId: 'py-markitdown-0.1.7',
    name: 'MarkItDown',
    license: 'MIT',
    repoPath: 'references/markitdown/licenses/markitdown/LICENSE',
    declaredIn: MARKITDOWN_BUNDLE,
    declaredKey: 'licenses/markitdown/LICENSE',
    licenseMarker: 'MIT License',
    profiles: ['full'],
    why: 'MarkItDown 的 wheel 不带它自己的 MIT 原文，T03.1 把原文固定在 references/markitdown/licenses/ 并由离线制品声明；便携档的选择器只取了 .runtime/markitdown-0.1.7，因此包内没有它',
    condition: 'T00.2 §4：发布包包含 MarkItDown 时必须附上 Microsoft MIT 许可证',
  },
  {
    componentId: 'npm-react',
    name: 'react',
    license: 'MIT',
    repoPath: 'node_modules/react/LICENSE',
    declaredIn: 'package.json',
    declaredKey: 'dependencies.react',
    licenseMarker: 'MIT License',
    profiles: ['core', 'full'],
    why: '渲染层由 electron-vite 打包进 out/renderer，包内没有 node_modules/react/ 这个目录，因此没有它的 LICENSE',
    condition: null,
  },
  {
    componentId: 'npm-react-dom',
    name: 'react-dom',
    license: 'MIT',
    repoPath: 'node_modules/react-dom/LICENSE',
    declaredIn: 'package.json',
    declaredKey: 'dependencies.react-dom',
    licenseMarker: 'MIT License',
    profiles: ['core', 'full'],
    why: '同上：react-dom 的代码同样在 out/renderer 的 vendor chunk 里',
    condition: null,
  },
  {
    componentId: 'npm-scheduler',
    name: 'scheduler',
    license: 'MIT',
    repoPath: 'node_modules/.pnpm/scheduler@0.27.0/node_modules/scheduler/LICENSE',
    declaredIn: 'node_modules/react-dom/package.json',
    declaredKey: 'dependencies.scheduler',
    licenseMarker: 'MIT License',
    profiles: ['core', 'full'],
    why: 'scheduler 是 react-dom 声明的运行时依赖，同样被内联，也没有自己的目录',
    condition: null,
  },
];

/**
 * What counts as a license-bearing file, by name.  This is the scope of the
 * "every component is attributed" reading: a file the pattern misses is not
 * carried verbatim and its component has to be justified another way, so the
 * pattern is deliberately broad.
 */
export const LICENSE_FILE_PATTERN = /(^|\/)(LICEN[CS]E|COPYING|NOTICE|COPYRIGHT|ThirdPartyNotices|LICENSES)[^/]*$/i;

/**
 * The SPDX ids this release is willing to *recognise*, used only to decide
 * whether a declared license string is a machine-readable expression or free
 * text.  An id outside the list is not an error - it becomes free text and the
 * text reading decides - but `LicenseRef-` prefixes are accepted as written
 * because that is how SPDX spells "an id that is not on the list".
 */
/** Reviewed simultaneous terms, valid only for these exact original bytes. */
export const REVIEWED_COMPOSITE_LICENSES = [
  {
    name: 'sympy', version: '1.14.0', expression: 'BSD-3-Clause AND MIT',
    evidence: 'artifacts/WB-07/license-followup-20261010/composite-review/sympy/sympy-composite-license-report.json',
    originals: [
      { root: 'distribution', path: 'licenses/LICENSE', bytes: 7885,
        sha256: '07a5e9819f727b4986ad2829c7a29a6320d42575f720eb24d71b7fef573a0286',
        sourceUrl: 'https://raw.githubusercontent.com/sympy/sympy/1.14.0/LICENSE' },
      { root: 'environment', path: 'sympy/parsing/latex/LICENSE.txt', bytes: 1075,
        sha256: '007bc30a58fa40a996e772047120de4eaf31f5110e4f9c3b5f93fcdfbe2eaca1',
        sourceUrl: 'https://raw.githubusercontent.com/sympy/sympy/1.14.0/sympy/parsing/latex/LICENSE.txt' },
    ],
  },
];

export const SPDX_OPERATORS = new Set(['AND', 'OR', 'WITH']);
export const KNOWN_SPDX_IDS = new Set([
  '0BSD', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'BSL-1.0', 'CC0-1.0',
  'CC-BY-4.0', 'CNRI-Python', 'GPL-2.0', 'GPL-3.0', 'ISC', 'LGPL-2.1', 'LGPL-3.0',
  'MIT', 'MIT-0', 'MIT-CMU', 'MPL-2.0', 'PSF-2.0', 'Python-2.0', 'Unlicense',
  'Zlib',
]);

/**
 * The reviewed exceptions on the license axis.  Each is a set the board compares
 * in both directions against what the archives actually show, so an addition is
 * a decision somebody has to make and a removal is a line somebody has to delete.
 *
 * They start empty and were filled from the first real run rather than guessed:
 * an exception list written before the measurement is a list of things nobody
 * looked at.  What was observed, and why each row is here, is in
 * `docs/verification/T09.5-发布清单与NOTICE验收.md`.
 */
export const LICENSES_WITHOUT_SPDX_ID = new Set([]);

/** Declared license strings that are prose rather than an expression. */
export const FREE_TEXT_LICENCE_VALUES = new Set([]);

/**
 * Component ids that the license reading has to look at but must not have a
 * license text for, because they are environments rather than distributions.
 */
export const ENVIRONMENT_COMPONENTS = ['runtime-markitdown', 'runtime-mineru'];

/**
 * Residue the archive must not carry, by category name from the task book's own
 * cell.  Which way a hit is read depends on which root it landed in: inside a
 * first-party root it is a defect, and inside a third-party root it is attributed
 * to whatever that root is - an upstream wheel that ships its own test suite is
 * not this project's test material, and a rule that could not tell the two apart
 * would report 2,759 findings against a correct archive.
 */
export const RESIDUE_RULES = [
  { id: 'cache', axis: '无缓存/测试材料/秘密', pattern: /(^|\/)__pycache__(\/|$)|\.py[co]$/, what: '解释器缓存' },
  {
    id: 'test-materials',
    axis: '无缓存/测试材料/秘密',
    pattern: /(^|\/)(tests?|testdata|fixtures?|__fixtures__)(\/|$)|(^|\/)[^/]*\.(test|spec)\.[A-Za-z0-9]+$/i,
    what: '测试材料与夹具',
  },
  {
    id: 'secret-names',
    axis: '无缓存/测试材料/秘密',
    pattern: /(^|\/)(\.env[^/]*|\.npmrc|\.netrc|id_rsa[^/]*|.*\.(pem|pfx|p12|key|keystore|jks))$/i,
    what: '凭据与密钥文件名',
  },
];

/**
 * Patterns read *inside* entries.  A name is a weak reading of "秘密", so the
 * bytes are read as well; the scan is deliberately narrow, and it says so in the
 * limitations, because a broad shape scan over 145,000 upstream source files
 * reports hits that mean nothing and buries the one that means something.
 */
export const CONTENT_SECRET_RULES = [
  { id: 'private-key-block', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, what: '私钥块' },
  { id: 'cloud-credential', pattern: /\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35})\b/, what: '云与代码托管平台的凭据形状' },
  { id: 'assigned-secret', pattern: /\b(?:api[_-]?key|secret|token|password|passwd|access[_-]?key)\b\s*[:=]\s*["'][A-Za-z0-9/+_=-]{16,}["']/i, what: '赋值形式的凭据' },
];

/**
 * The hits those patterns are expected to find, one row per entry, so the
 * observed set and the declared set are compared in both directions.  Every row
 * is upstream *source code* that mentions the shape rather than a secret: this
 * project's own roots contain none, and that half of the reading is absolute.
 *
 * `profiles` is carried per row because every one of these paths lives inside a
 * runtime the `core` selector excludes: in the core archive the declared set is
 * empty, and the observed set has to be empty with it.  A row without the field
 * would silently declare findings against an archive that cannot contain them -
 * which is how the first draft read a correct core archive as broken.
 */
export const ATTRIBUTED_CONTENT_HITS = [
  {
    rule: 'private-key-block',
    path: '.runtime/markitdown-0.1.7/cryptography/hazmat/primitives/serialization/ssh.py',
    componentId: 'py-cryptography-50.0.1',
    profiles: ['full'],
    why: '解析器源码里的 PEM 头常量（它要认出的正是这个形状），不是密钥本体',
  },
  {
    rule: 'private-key-block',
    path: '.runtime/mineru-3.4.5-cpu/packages/cryptography/hazmat/primitives/serialization/ssh.py',
    componentId: 'py-cryptography-50.0.1',
    profiles: ['full'],
    why: '同一份上游源码，随 MinerU 运行时再放了一次',
  },
  {
    rule: 'assigned-secret',
    path: '.runtime/mineru-3.4.5-cpu/packages/huggingface_hub/inference/_client.py',
    componentId: 'py-huggingface-hub-1.1.7',
    profiles: ['full'],
    why: '库源码里对 token 形参的示例赋值（占位值），不是本产品的凭据',
  },
  {
    rule: 'assigned-secret',
    path: '.runtime/mineru-3.4.5-cpu/packages/huggingface_hub/inference/_generated/_async_client.py',
    componentId: 'py-huggingface-hub-1.1.7',
    profiles: ['full'],
    why: '同一份库的异步变体',
  },
  {
    rule: 'assigned-secret',
    path: '.runtime/mineru-3.4.5-cpu/packages/transformers/testing_utils.py',
    componentId: 'py-transformers-5.0.0',
    profiles: ['full'],
    why: '测试辅助模块里的占位 token 赋值',
  },
];

/** Name-shaped hits that are not credentials, attributed to their component. */
export const ATTRIBUTED_NAME_HITS = [
  {
    rule: 'secret-names',
    path: '.runtime/markitdown-0.1.7/certifi/cacert.pem',
    componentId: 'py-certifi-2026.7.22',
    profiles: ['full'],
    why: '证书包的公开 CA 信任库（Mozilla 汇总），是运行时要读的公共数据，不是私钥',
  },
  {
    rule: 'secret-names',
    path: '.runtime/mineru-3.4.5-cpu/packages/certifi/cacert.pem',
    componentId: 'py-certifi-2026.7.22',
    profiles: ['full'],
    why: '同一份公开 CA 信任库，随 OCR 运行时再放了一次',
  },
];

/**
 * The residue rules whose name itself claims a secret, and which therefore need
 * a per-hit reason rather than a structural argument.
 *
 * `cache` and `test-materials` are absent for a structural reason - there is no
 * such file outside an upstream runtime's own tree - and the reading that covers
 * them is the attribution census: every hit resolved to a component, none left
 * over, none in a first-party root.  Demanding a prose reason for each of the
 * 2,759 upstream test files would produce a list nobody reads and would still
 * not say whether they were attributed.
 */
export const NAMED_HIT_RULES = ['secret-names', 'private-key-block', 'cloud-credential', 'assigned-secret'];

/**
 * The T00.2 components, by decision.  `expect` is what the archive must show, per
 * profile, because three of these rows are claims about the *full* archive alone:
 * the core selector takes neither MinerU, nor numpy, nor MarkItDown, so reporting
 * their absence there as a failure read three correct archives as broken.  A gate
 * that cannot say which profile it applies to has an expectation that is wrong
 * half the time, and a board that is red on a healthy build stops being read.
 *
 * `presence` is a predicate over archive-relative *paths*, and each one is
 * spelled so that it could fail.  The first draft of this table asserted the
 * absence of `reference/legal-document-desensitizer`, a path no archive could
 * ever contain, which proves nothing; the markers below are the upstream
 * repository and directory names the baseline itself records in its evidence, so
 * a copy of the reference source appearing anywhere in the tree would turn the
 * row red.
 *
 * Where a row can be stated as a set instead of a pattern it is, because the
 * interesting failure for a weights directory is not "a pipeline weight is here"
 * but "something is here that was not declared" - and no extension rule can say
 * that.
 */
/**
 * Where MinerU's own source lives inside the runtime.
 *
 * This tree names several of its modules after the models they load - there is a
 * `model/mfr/unimernet/` package, and the OCR pipeline's directory is the one the
 * downloader fills - so a rule matching those names anywhere reported 12 blocked
 * components in a correct archive, every one of them a `.py` file in here.  The
 * source ships on purpose: it is the code that would *load* weights this release
 * does not carry, and forbidding the name would forbid the software.
 */
export const MINERU_SOURCE_TREE = '.runtime/mineru-3.4.5-cpu/packages/';

/** The blocked pipeline components, by the names T00.2 §6.1 read from the downloader. */
export const PIPELINE_REPOSITORY_PATTERN = /(^|\/)(PDF-Extract-Kit[^/]*|unimernet[^/]*|PP-DocLayoutV2[^/]*)(\/|$)/i;

/** The one directory weights are allowed to live in. */
export const VLM_WEIGHT_ROOT = '.runtime/mineru-3.4.5-cpu/models/';

/**
 * Every file the weights directory is allowed to hold.
 *
 * Stated as a set because the failure worth catching is an *addition* of any
 * shape, and a set comparison catches one no enumeration of extensions would have
 * named.  An extension rule could not do this job: it would have to allow the
 * licensed `model.safetensors` by name while forbidding its siblings by
 * extension, which is a set with extra steps.
 */
export const VLM_WEIGHT_FILES = [
  '.gitattributes',
  'README.md',
  'added_tokens.json',
  'chat_template.jinja',
  'config.json',
  'generation_config.json',
  'merges.txt',
  'model.safetensors',
  'preprocessor_config.json',
  'special_tokens_map.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'vocab.json',
];

export const BASELINE_GATES = [
  {
    id: 'reference-main-source',
    decision: 'blocked',
    expect: { core: 'absent', full: 'absent' },
    presence: (paths) => paths.filter((path) => /(^|\/)legal-document-desensitizer(\/|$)/.test(path)),
    evidence: 'T00.1 的 sourceCopied: false 与 T00.2 §3.1 的阻断结论；标记取基线自己记录的仓库名',
  },
  {
    id: 'reference-format-converter',
    decision: 'excluded',
    expect: { core: 'absent', full: 'absent' },
    presence: (paths) => paths.filter((path) => /(^|\/)format-converter(\/|$)/i.test(path)),
    evidence: 'T00.2 §3.2：组件级 MIT 证据只覆盖它自己，产品未采用；标记取基线自己记录的目录名',
  },
  {
    id: 'markitdown',
    decision: 'conditional',
    expect: { core: 'absent', full: 'present' },
    presence: (paths) => paths.filter((path) => path.startsWith('.runtime/markitdown-0.1.7/markitdown/')),
    evidence: 'T00.2 §4 的条件：附 MIT 原文（见 TEXTS_OUTSIDE_THE_ARCHIVE）、保留第三方 NOTICE',
  },
  {
    id: 'mineru-source',
    decision: 'conditional',
    expect: { core: 'absent', full: 'present' },
    presence: (paths) => paths.filter((path) => /^\.runtime\/mineru-3\.4\.5-cpu\/packages\/mineru-\d/.test(path)),
    evidence: 'T00.2 §5 的条件：自定义许可证原文与 Apache-2.0 全文都要随包，且不得简写成 Apache-2.0',
  },
  {
    id: 'mineru-vlm-weights',
    decision: 'conditional',
    expect: { core: 'absent', full: 'present' },
    presence: (paths) => paths.filter((path) => path.startsWith(VLM_WEIGHT_ROOT)),
    evidence: 'T00.2 §6.2：模型卡声明 Apache-2.0，逐权重文件哈希由 T04.1 固定',
  },
  {
    id: 'mineru-pipeline-weights',
    decision: 'blocked',
    expect: { core: 'absent', full: 'absent' },
    presence: (paths) => paths.filter((path) => BLOCKED_WEIGHT_PATTERNS.some((rule) => rule.test(path))),
    evidence: 'T00.2 §6.3：AGPL-3.0 声明不完整，禁止打入闭源便携 ZIP',
  },
  {
    id: 'pipeline-repository-absent',
    decision: 'blocked',
    expect: { core: 'absent', full: 'absent' },
    presence: (paths) => paths.filter((path) => !path.startsWith(MINERU_SOURCE_TREE)
      && PIPELINE_REPOSITORY_PATTERN.test(path)),
    evidence: 'T00.2 §6.1 从 MinerU 下载器读出的七个 pipeline 子路径；按仓库与模型目录名核验，与上一条按权重文件扩展名核验互补，排除 MinerU 源码树（见 MINERU_SOURCE_TREE）',
  },
  {
    id: 'vlm-weight-directory-is-exactly-declared',
    decision: 'conditional',
    expect: { core: 'absent', full: 'present' },
    presence: (paths) => paths.filter((path) => path.startsWith(VLM_WEIGHT_ROOT)),
    exactSet: { prefix: VLM_WEIGHT_ROOT, names: VLM_WEIGHT_FILES },
    evidence: '上一条只数目录里有没有东西；这一条要求它恰好是 VLM_WEIGHT_FILES 那 13 个文件，多一个少一个都红——权重目录里出现未声明的文件，正是「AGPL 权重混入」的形状',
  },
];

/**
 * What "the pipeline weights are absent" means concretely: the seven subpaths
 * T00.2 §6.1 read out of MinerU's downloader, each only counted where weights
 * actually live.  MinerU's *source* for those models is a different thing and
 * ships on purpose - `packages/mineru/model/...` is the code that would load
 * them, so a rule that matched the bare name would forbid the software.
 */
export const BLOCKED_WEIGHT_PATTERNS = [
  /^\.runtime\/mineru-3\.4\.5-cpu\/models\/.*(PP-DocLayoutV2|unimernet|pp_formulanet|paddleocr|SlanetPlus|unet\.onnx|PP-LCNet)/i,
  /^\.runtime\/mineru-3\.4\.5-cpu\/models\/.*\.(pth|pt|onnx|bin|ckpt)$/i,
];

/** Where the release version is read from, and what each reading is called. */
export const VERSION_SOURCES = [
  { id: 'repository-package-json', kind: 'repository-file-json', path: 'package.json', field: 'version' },
  { id: 'archive-app-manifest', kind: 'archive-entry-json', path: 'package.json', field: 'version' },
  { id: 'archive-instructions-fact', kind: 'archive-entry-fact', path: '使用说明.txt', field: 'app-version' },
  { id: 'archive-portable-manifest', kind: 'archive-entry-json', path: '便携清单.json', field: 'appVersion' },
  { id: 'release-folder-name', kind: 'derived', note: '发布目录名与压缩包名都以它命名' },
  { id: 'delivery-pin', kind: 'pin-field', field: 'appVersion' },
  { id: 'release-manifest', kind: 'release-manifest-field', field: 'version' },
  { id: 'notice', kind: 'notice-line' },
  { id: 'license-index', kind: 'license-index-field', field: 'version' },
];

/** The runtime versions the release states, and the two places each is read from. */
export const RUNTIME_VERSIONS = [
  {
    id: 'electron',
    sources: [
      { kind: 'archive-entry', path: 'runtime/electron/version' },
      { kind: 'archive-entry-json', path: '便携清单.json', field: 'runtime.electron' },
      { kind: 'instructions-fact', field: 'electron-version' },
    ],
  },
  {
    id: 'python',
    sources: [
      { kind: 'archive-entry-json', path: '便携清单.json', field: 'runtime.python' },
      { kind: 'file-name-pattern', path: 'references/runtime/python-3.12.10-embed-amd64.files.json', pattern: 'python-(\\d+\\.\\d+\\.\\d+)-embed' },
      { kind: 'instructions-fact', field: 'python-version' },
    ],
  },
];

/**
 * The sources this board's evidence depends on.  A missing file is recorded as
 * `null` and named by a check rather than thrown, so a board that is missing an
 * input still writes an artifact that says which input it was missing.
 */
export const BOUND_SOURCES = [
  'tools/release/manifest.mjs',
  'tools/release/zip-scan.mjs',
  'tools/release/inventory.mjs',
  'tools/release/build-release-manifest.mjs',
  'tools/release/run-release-acceptance.mjs',
  'tools/release/run-release-mutations.mjs',
  'tools/portable/profile.mjs',
  'tools/portable/zip-write.mjs',
  'tests/product/release-manifest-contract.test.mjs',
];

/** Read the T09.5 row out of the task book, verbatim. */
export function taskBookRow(source) {
  const row = source.split('\n').find((line) => /^\|\s*T09\.5\s*\|/.test(line));
  if (!row) throw Error('T09.5: the task book no longer has this row');
  const cells = row.split('|').map((cell) => cell.trim());
  return { task: cells[1], deliverables: cells[2], acceptance: cells[3], raw: row };
}

/** The deliverables named in the task column of the row, split on `与`. */
export function deliverablesFromRow(row) {
  return row.deliverables.split('与').map((part) => part.trim()).filter(Boolean);
}

/** The axes named in the acceptance cell, in its own order. */
export function axesFromRow(row) {
  return row.acceptance.replace(`${AXIS_CELL_PREFIX}`, '').split('、').map((part) => part.trim()).filter(Boolean);
}

/** A component id that is stable across roots and safe as a directory name. */
export function componentIdFor(name, version) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const tag = String(version ?? '').toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
  return tag ? `py-${slug}-${tag}` : `py-${slug}`;
}

/** `node_modules/zod/` inside the archive becomes the component `npm-zod`. */
export function nodePackageId(name) {
  return `npm-${String(name).replace(/^@/, '').replace(/\//g, '-')}`;
}

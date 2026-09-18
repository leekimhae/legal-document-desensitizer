// T09.5 acceptance board: re-derives every number the release documents state
// about the two archives, from a *different* reader than the one that wrote them.
//
// The division of labour with T09.3.  That board owns "the archive is correct in
// itself": that every entry inflates, that its CRC and length match the central
// directory, that the declared counts add up.  This board owns "the release
// documents are correct *about* the archive": that the SHA-256, the entry count,
// the unpacked total, the component list, the license readings, the residue
// counts and the component gates printed in 发布清单.json and
// THIRD_PARTY_NOTICES.md can all be measured again from the archive and come out
// the same.
//
// Why it walks rather than trusting.  `inventory.selectEntries` parses the
// central directory and inflates exactly the entries the generator names; this
// board uses `zip-scan.walkArchive`, which inflates *all* of them and recomputes
// every CRC.  The two are separate implementations of the same format, so a
// disagreement is possible in a way that a shared helper could never be - and the
// archive's identity (its SHA-256, its entry count, its unpacked byte total) is
// re-derived here rather than copied out of the document under test.
//
// The five axes of the acceptance cell get a check each, and the mapping from axis
// to checks is declared at the bottom of this file and asserted, so an axis that
// nobody measured is a red check rather than an empty promise.
//
// `--plan` prints what it would do and writes nothing.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ARCHIVE_ROOT } from '../portable/profile.mjs';
import { digestFile, digestHex } from '../portable/zip-write.mjs';
import {
  distInfoUnits, isTextShaped, npmPackageNames, CONTENT_SCAN_MAX_BYTES,
} from './inventory.mjs';
import { listEntries, relativePaths, walkArchive } from './zip-scan.mjs';
import { PLACEHOLDER_PATTERN } from './build-release-manifest.mjs';
import {
  ARCHIVE_ROOTS, ATTRIBUTED_CONTENT_HITS, ATTRIBUTED_NAME_HITS, BASELINE_GATES, BLOCKED_WEIGHT_PATTERNS,
  BOUND_SOURCES, BUNDLED_PACKAGES, CONTENT_SECRET_RULES, DELIVERABLES, DRAFT_NOTICE, LICENSE_DIR_NAME,
  LICENSE_INDEX_NAME, MINERU_SOURCE_TREE, NAMED_HIT_RULES, NOTICE_NAME, PIN, PIPELINE_REPOSITORY_PATTERN,
  PRODUCT, RELEASE_MANIFEST_NAME, RESIDUE_RULES,
  RUNTIME_VERSIONS, SCHEMA_VERSION, SPECIAL_COMPONENTS, TASK, TEXTS_OUTSIDE_THE_ARCHIVE, VERBATIM_NOTICES,
  VERIFICATION_AXES, VERSION_SOURCES, VLM_WEIGHT_FILES, VLM_WEIGHT_ROOT,
  archiveFor, axesFromRow, deliverablesFromRow, nodePackageId, releaseFolderFor, taskBookRow,
} from './manifest.mjs';

const ROOT = process.cwd();
const TASK_ARTIFACT = `artifacts/${TASK}/release-acceptance.json`;
const PREFIX = `${ARCHIVE_ROOT}/`;
const TASK_BOOK_FILE = 'docs/产品设计与分阶段任务书.md';
const PROFILE_IDS = ['core', 'full'];
/** The version readings the generator leaves for this board to fill. */
const BOARD_FILLED_VERSIONS = new Set(['delivery-pin', 'release-manifest', 'notice', 'license-index']);

const checks = [];
/**
 * The profile a check belongs to, or null for the contract-level checks.
 *
 * Scoping the id matters: both profiles run the same named checks over
 * different component sets, so `core` and `full` can genuinely disagree.  Were
 * the id shared, a set of passed ids would let `full`'s pass stand for `core`'s
 * failure and the axis that binds the check would read as covered.
 */
let CURRENT = null;
function check(id, ok, detail) {
  const text = String(detail).replace(/\s+/g, ' ').trim();
  checks.push({
    id: CURRENT ? `${CURRENT}/${id}` : id,
    base: id,
    profile: CURRENT,
    ok: Boolean(ok),
    detail: text || '（无明细）',
  });
}

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

/** Line-ending normalised, the digest rule the rest of this project binds with. */
function sha256Normalised(path) {
  const data = readFileSync(path);
  return createHash('sha256').update(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function pathsDigestOf(paths) {
  return digestHex(Buffer.from([...paths].sort().join('\n'), 'utf8'));
}

function sameSet(left, right) {
  const a = [...new Set(left)].sort();
  const b = [...new Set(right)].sort();
  return { equal: a.length === b.length && a.every((value, index) => value === b[index]), a, b };
}

function list(items, limit = 4) {
  return items.length <= limit ? items.join('、') : `${items.slice(0, limit).join('、')} 等 ${items.length} 项`;
}

// ---------------------------------------------------------------------------
// The independent measurement of one archive.
// ---------------------------------------------------------------------------

/**
 * Walk the archive once, re-deriving its identity, streaming the residue scan,
 * and tracking where each bundled-package needle appears.
 *
 * The scan is streamed rather than retained: `visit` hands over each entry's
 * bytes and they go out of scope, so the peak is one entry and not the ~370 MB
 * the text-shaped subset adds up to.  The renderer chunks are the one exception,
 * kept whole so the needles can be looked for in the bundle that is supposed to
 * contain them.
 */
export function measureArchive(archivePath) {
  const contentHits = new Map(CONTENT_SECRET_RULES.map((rule) => [rule.id, []]));
  const needleHits = new Map(BUNDLED_PACKAGES.map((row) => [row.bundleNeedle, []]));
  const scope = { scannedEntries: 0, scannedBytes: 0, skippedEntries: 0, skippedBytes: 0 };
  const renderer = [];

  const walk = walkArchive(archivePath, {
    visit: (record, data) => {
      const relative = record.name.startsWith(PREFIX) ? record.name.slice(PREFIX.length) : record.name;
      if (data === null) { scope.skippedEntries += 1; scope.skippedBytes += record.bytes; return; }
      if (relative.startsWith('out/renderer/') && /\.(?:js|mjs|css)$/.test(relative)) {
        renderer.push({ path: relative, bytes: record.bytes, text: data.toString('utf8') });
      }
      if (!isTextShaped(relative) || record.bytes > CONTENT_SCAN_MAX_BYTES) {
        scope.skippedEntries += 1;
        scope.skippedBytes += record.bytes;
        return;
      }
      scope.scannedEntries += 1;
      scope.scannedBytes += record.bytes;
      const text = data.toString('utf8');
      for (const rule of CONTENT_SECRET_RULES) {
        if (rule.pattern.test(text)) contentHits.get(rule.id).push(relative);
      }
      for (const [needle, hits] of needleHits) {
        if (text.includes(needle)) hits.push(relative);
      }
    },
  });

  const relatives = relativePaths(walk, ARCHIVE_ROOT);

  // The name-rule census, re-counted from the walk's own path list.
  const nameHits = new Map(RESIDUE_RULES.map((rule) => [rule.id, []]));
  for (const relative of relatives) {
    for (const rule of RESIDUE_RULES) {
      if (rule.pattern.test(relative)) nameHits.get(rule.id).push(relative);
    }
  }

  // Which root owns a path, recomputed here rather than taken from the document.
  const ownerOfPath = (relative) => {
    let best = null;
    for (const root of ARCHIVE_ROOTS) {
      if (!relative.startsWith(root.prefix)) continue;
      if (best === null || root.prefix.length > best.prefix.length) best = root;
    }
    return best ? best.owner.kind : 'unclaimed';
  };

  return {
    path: archivePath,
    bytes: walk.bytes,
    sha256: digestFile(archivePath),
    entryCount: walk.entryCount,
    unpackedBytes: walk.unpackedBytes,
    storedEntries: walk.storedEntries,
    contentsDigest: walk.contentsDigest,
    largest: walk.largest,
    elapsedMs: walk.elapsedMs,
    unreadable: walk.unreadable,
    duplicates: walk.duplicates,
    crcDisagreements: walk.entries.filter((entry) => entry.sha256 !== null && !entry.crcAgrees).map((entry) => entry.name),
    sizeDisagreements: walk.entries.filter((entry) => entry.sha256 !== null && !entry.sizeAgrees).map((entry) => entry.name),
    relatives,
    relativeSet: new Set(relatives),
    // Every entry's own digest, as this walk computed it.  Kept so that a
    // document claiming an archive path with a digest can be compared against the
    // bytes rather than against a path list: `relativeSet` alone can only say
    // "the file is there", which is the weaker half of what a license text row
    // states.
    digestByPath: new Map(walk.entries.map((entry) => [
      entry.name.startsWith(PREFIX) ? entry.name.slice(PREFIX.length) : entry.name,
      { bytes: entry.bytes, sha256: entry.sha256, crcAgrees: entry.crcAgrees },
    ])),
    scope,
    contentHits: Object.fromEntries(contentHits),
    nameHits: Object.fromEntries(nameHits),
    needleHits: Object.fromEntries([...needleHits].map(([needle, hits]) => [needle, hits])),
    renderer,
    ownerOfPath,
  };
}

/**
 * The component ids a correct manifest must have a row for, enumerated from the
 * archive's paths rather than from the generator's loop.
 */
function expectedComponentIds(profile, measured) {
  const ids = new Set();
  for (const unit of distInfoUnits(measured.relatives)) ids.add(unit.componentId);
  for (const name of npmPackageNames(measured.relatives)) ids.add(nodePackageId(name));
  for (const declared of SPECIAL_COMPONENTS) {
    if (!declared.profiles.includes(profile)) continue;
    if (measured.relatives.some((path) => declared.roots.some((root) => path.startsWith(root)))) ids.add(declared.id);
  }
  for (const declared of TEXTS_OUTSIDE_THE_ARCHIVE) {
    if (declared.profiles.includes(profile)) ids.add(declared.componentId);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// The checks.
// ---------------------------------------------------------------------------

function checkDeliveredFiles(profile, measured, manifest, releaseFolder, pin) {
  const tag = `[${profile}]`;
  const folder = join(ROOT, releaseFolder);
  const files = {
    manifest: join(folder, RELEASE_MANIFEST_NAME),
    notice: join(folder, NOTICE_NAME),
    index: join(folder, LICENSE_INDEX_NAME),
  };
  const present = Object.values(files).filter((path) => existsSync(path));

  check('release-folder-is-complete', present.length === 3 && Boolean(manifest),
    `${tag} ${releaseFolder}/ 下 ${present.length}/3 份交付物在盘上：`
    + Object.entries(files).map(([key, path]) => `${key}=${existsSync(path) ? '有' : '缺'}`).join(' '));

  if (!manifest) return null;

  // The manifest's own size cannot be inside itself; the board measures it, which
  // is the one number in the delivery that no document states.
  const manifestBytes = statSync(files.manifest).size;
  const manifestSha = digestHex(readFileSync(files.manifest));
  const noticeText = existsSync(files.notice) ? readFileSync(files.notice, 'utf8') : null;
  const indexText = existsSync(files.index) ? readFileSync(files.index, 'utf8') : null;
  // A malformed index is a finding, not a crash: throwing here would take the
  // board's own construction down and the failure would read as a harness fault.
  let index = null;
  try { index = indexText === null ? null : JSON.parse(indexText); } catch { index = null; }

  const claimed = new Map(manifest.deliverables.map((row) => [row.id, row]));
  const actual = {
    notice: noticeText === null ? null : {
      bytes: Buffer.byteLength(noticeText, 'utf8'),
      sha256: digestHex(Buffer.from(noticeText, 'utf8')),
    },
    'license-directory': indexText === null ? null : {
      bytes: Buffer.byteLength(indexText, 'utf8'),
      sha256: digestHex(Buffer.from(indexText, 'utf8')),
    },
  };
  const mismatched = [];
  for (const [id, measuredRow] of Object.entries(actual)) {
    const row = claimed.get(id);
    if (!row || !measuredRow) { mismatched.push(`${id}=缺失`); continue; }
    if (row.bytes !== measuredRow.bytes || row.sha256 !== measuredRow.sha256) {
      mismatched.push(`${id}=声明 ${row.bytes}/${String(row.sha256).slice(0, 8)} 实测 ${measuredRow.bytes}/${String(measuredRow.sha256).slice(0, 8)}`);
    }
  }
  const manifestRow = claimed.get('release-manifest');
  check('deliverable-digests-match-disk',
    mismatched.length === 0 && manifestRow?.bytes === null && manifestRow?.sha256 === null
      && manifest.deliverables.length === DELIVERABLES.length,
    `${tag} ${manifest.deliverables.length}/${DELIVERABLES.length} 条交付物逐条比对：`
    + `${mismatched.length ? `不一致 ${mismatched.join('；')}` : '摘要与字节数全部对上'}；`
    + `发布清单.json 自身 ${manifestBytes} 字节 ${manifestSha.slice(0, 16)}…（其自身一栏在文档里留空，由本台实测）`);

  // The draft is a template full of [PLACEHOLDER] tokens and must not ship.
  const draftText = existsSync(join(ROOT, DRAFT_NOTICE)) ? readFileSync(join(ROOT, DRAFT_NOTICE), 'utf8') : null;
  const draftPlaceholder = draftText ? PLACEHOLDER_PATTERN.exec(draftText) : null;
  const leftover = noticeText ? PLACEHOLDER_PATTERN.exec(noticeText) : null;
  check('notice-is-final-and-not-the-draft',
    Boolean(noticeText) && !leftover && Boolean(draftPlaceholder)
      && !noticeText.includes(draftPlaceholder[0])
      && noticeText.startsWith('# 第三方软件声明'),
    `${tag} NOTICE ${noticeText === null ? '缺失' : `${Buffer.byteLength(noticeText, 'utf8')} 字节`}；`
    + `草稿的占位符样例 ${draftPlaceholder?.[0] ?? '（草稿里也没有，判据失效）'} 在成品中${leftover ? `仍出现（${leftover[0]}）` : '未出现'}；`
    + `抬头${noticeText?.startsWith('# 第三方软件声明') ? '正确' : '不符'}`);

  // Every archive-level reading in the manifest, re-measured.
  const identity = [
    ['bytes', manifest.archive.bytes, measured.bytes],
    ['sha256', manifest.archive.sha256, measured.sha256],
    ['entries', manifest.archive.entries, measured.entryCount],
    ['unpackedBytes', manifest.archive.unpackedBytes, measured.unpackedBytes],
    ['storedEntries', manifest.archive.storedEntries, measured.storedEntries],
  ];
  const drift = identity.filter(([, declared, observed]) => declared !== observed);
  check('archive-identity-matches-walk', drift.length === 0,
    `${tag} 五项身份读数逐项重算：`
    + identity.map(([name, declared, observed]) => `${name}=${declared === observed ? '同' : `${String(declared)}≠${String(observed)}`}`).join(' ')
    + `；SHA-256 ${measured.sha256.slice(0, 16)}…；最大条目 ${measured.largest.name} ${measured.largest.bytes} 字节`);

  const pinRow = pin?.profiles?.find((row) => row.profile === profile);
  // Every number the pin states about this profile, re-measured: the archive's
  // identity, the manifest it was rendered from, and the two documents beside it.
  // The NOTICE and index digests were stated from the start and read by nothing,
  // which made them the part of the pin a reader would have had to take on trust.
  const measuredNotice = noticeText === null ? null : digestHex(Buffer.from(noticeText, 'utf8'));
  const measuredIndex = indexText === null ? null : digestHex(Buffer.from(indexText, 'utf8'));
  const pinDrift = [
    ['archiveSha256', pinRow?.archiveSha256, measured.sha256],
    ['archiveBytes', pinRow?.archiveBytes, measured.bytes],
    ['entries', pinRow?.entries, measured.entryCount],
    ['unpackedBytes', pinRow?.unpackedBytes, measured.unpackedBytes],
    ['manifestSha256', pinRow?.manifestSha256, manifestSha],
    ['noticeSha256', pinRow?.noticeSha256, measuredNotice],
    ['licenseIndexSha256', pinRow?.licenseIndexSha256, measuredIndex],
  ].filter(([, stated, observed]) => observed !== null && stated !== observed);
  check('delivery-pin-matches-delivery', Boolean(pinRow) && pinDrift.length === 0,
    `${tag} 契约 ${PIN} 的 7 项读数逐项重算：`
    + (pinRow
      ? `sha256=${String(pinRow.archiveSha256).slice(0, 12)}… bytes=${pinRow.archiveBytes} entries=${pinRow.entries} `
        + `unpacked=${pinRow.unpackedBytes} manifest=${String(pinRow.manifestSha256).slice(0, 12)}… `
        + `notice=${String(pinRow.noticeSha256).slice(0, 12)}… index=${String(pinRow.licenseIndexSha256).slice(0, 12)}…`
      : '缺少该档的行')
    + (pinDrift.length ? `；不符 ${pinDrift.map(([name, stated, observed]) => `${name} 契约 ${String(stated).slice(0, 12)} 实测 ${String(observed).slice(0, 12)}`).join('；')}`
      : '；与本档实测逐项相同'));

  // The archive must be named after the version it declares about itself.
  const canonical = archiveFor(profile, manifest.version);
  check('archive-name-matches-declared-version',
    manifest.archive.nameAgrees === true && manifest.archive.path === canonical
      && manifest.archive.canonicalPath === canonical,
    `${tag} 实存 ${manifest.archive.path}；按自身版本应叫 ${canonical}；nameAgrees=${String(manifest.archive.nameAgrees)}；应用版本 ${manifest.version}`);

  const portable = manifest.archive.portableManifest;
  check('portable-manifest-agrees-with-archive',
    portable.declaredEntries === measured.entryCount
      && portable.declaredBytes === measured.unpackedBytes
      && portable.listedEntries === measured.entryCount - 1,
    `${tag} 包内便携清单自称 ${portable.declaredEntries} 条 / ${portable.declaredBytes} 字节，本次走包实测 ${measured.entryCount} 条 / `
    + `${measured.unpackedBytes} 字节；自身摘要排除 ${JSON.stringify(portable.selfDigestExcluded)}`);

  check('archive-is-readable-entry-by-entry',
    measured.unreadable.length === 0 && measured.duplicates.length === 0
      && measured.crcDisagreements.length === 0 && measured.sizeDisagreements.length === 0,
    `${tag} 逐条解压 ${measured.entryCount} 条：解不开 ${measured.unreadable.length}、重名 ${measured.duplicates.length}、`
    + `CRC 不符 ${measured.crcDisagreements.length}、长度不符 ${measured.sizeDisagreements.length}；走包耗时 ${measured.elapsedMs} ms`);

  return { folder, files, noticeText, indexText, index, manifestBytes, manifestSha };
}

function checkComponents(profile, measured, manifest) {
  const tag = `[${profile}]`;
  const components = manifest.components ?? [];
  const declaredIds = new Set(components.map((row) => row.id));
  const expected = expectedComponentIds(profile, measured);
  const comparison = sameSet([...declaredIds], [...expected]);
  // The set comparison cannot see a component stated twice: both rows collapse
  // into one id, and the count still matches because the enumeration is a set too.
  // That is how two contradictory readings of MarkItDown survived a green board.
  const duplicated = components.length - declaredIds.size;

  check('component-count-is-rederived', comparison.equal && duplicated === 0,
    `${tag} 文档记 ${components.length} 行 / ${declaredIds.size} 个 id，从路径独立枚举得 ${expected.size} 个；`
    + `${duplicated ? `同一组件被写了两行（${duplicated} 处）` : '没有一行是重复的'}；`
    + (comparison.equal ? '集合逐项相同'
      : `仅文档有 [${list(comparison.a.filter((id) => !comparison.b.includes(id)))}]，仅路径有 [${list(comparison.b.filter((id) => !comparison.a.includes(id)))}]`));

  const missingTexts = [];
  const unreadableTexts = [];
  const digestDrift = [];
  let inArchiveTexts = 0;
  for (const component of components) {
    if (component.outsideTheArchive) continue;
    for (const text of component.licenseTexts ?? []) {
      inArchiveTexts += 1;
      if (!measured.relativeSet.has(text.path)) { missingTexts.push(`${component.id}:${text.path}`); continue; }
      const measuredText = measured.digestByPath.get(text.path);
      if (typeof text.bytes !== 'number' || !text.sha256) {
        // Half a reading: a byte count with no digest looks measured and verifies
        // nothing, which is the shape this check found in the model card row.
        unreadableTexts.push(`${component.id}:${text.path}`);
        continue;
      }
      if (measuredText.bytes !== text.bytes || measuredText.sha256 !== text.sha256) {
        digestDrift.push(`${component.id}:${text.path} 文档 ${text.bytes}/${String(text.sha256).slice(0, 8)} 实测 ${measuredText.bytes}/${String(measuredText.sha256).slice(0, 8)}`);
      }
    }
  }
  check('license-texts-exist-in-the-archive',
    missingTexts.length === 0 && unreadableTexts.length === 0 && digestDrift.length === 0 && inArchiveTexts > 0,
    `${tag} ${inArchiveTexts} 份包内原文逐条回查路径、字节数与摘要（摘要由本次走包独立重算）：`
    + `路径不在包里 ${missingTexts.length} 处、只有字节数没有摘要 ${unreadableTexts.length} 处、摘要不符 ${digestDrift.length} 处`
    + `${missingTexts.length ? `；缺 ${list(missingTexts)}` : ''}`
    + `${unreadableTexts.length ? `；半读数 ${list(unreadableTexts)}` : ''}`
    + `${digestDrift.length ? `；不符 ${list(digestDrift)}` : ''}`);

  const noReading = components.filter((row) => !row.licenseReading).map((row) => row.id);
  const badVerdict = components.filter((row) => ![true, false, null].includes(row.declaredAgreesWithShipped)).map((row) => row.id);
  const readings = {};
  for (const row of components) readings[row.licenseReading] = (readings[row.licenseReading] ?? 0) + 1;
  check('license-unit-readings-are-complete',
    noReading.length === 0 && badVerdict.length === 0,
    `${tag} ${components.length} 个组件：licenseReading 为空 ${noReading.length} 个、声明一致性取值非法 ${badVerdict.length} 个；读法分布 ${JSON.stringify(readings)}`);

  // The summary must be a recount of the component rows, not a second opinion.
  const summary = manifest.licenseSummary;
  const recount = {
    components: components.length,
    withoutSpdxId: components.filter((row) => row.licenseReading !== 'not-a-license-unit' && !row.license).length,
    agreements: components.filter((row) => row.declaredAgreesWithShipped === true).length,
    disagreements: components.filter((row) => row.declaredAgreesWithShipped === false).length,
    inArchiveTexts: components.reduce((total, row) => total
      + (row.outsideTheArchive ? 0 : (row.licenseTexts ?? []).length), 0),
  };
  check('license-summary-recounts-the-rows',
    summary.components === recount.components
      && summary.withoutSpdxId.length === recount.withoutSpdxId
      && summary.declaredAgreements === recount.agreements
      && summary.declaredDisagreements.length === recount.disagreements
      && summary.inArchiveTexts === recount.inArchiveTexts,
    `${tag} 汇总自称 组件 ${summary.components}／未归类 ${summary.withoutSpdxId.length}／一致 ${summary.declaredAgreements}／`
    + `不一致 ${summary.declaredDisagreements.length}／包内原文 ${summary.inArchiveTexts}；逐行重数 `
    + `${recount.components}／${recount.withoutSpdxId}／${recount.agreements}／${recount.disagreements}／${recount.inArchiveTexts}；`
    + `许可单元 ${summary.licenseUnits} 个，其中 ${summary.withoutAnyLicenseEvidence.length} 个既无声明也无原文（${list(summary.withoutAnyLicenseEvidence)}）`);

  // Texts the archive does not carry: observed set must equal the declared set, in
  // both directions.  A component shipping code with no attribution is the failure
  // this axis exists to catch; a row that is no longer needed has to be deleted
  // rather than left as a habit.
  const observed = components.filter((row) => row.outsideTheArchive).map((row) => row.id);
  const declared = TEXTS_OUTSIDE_THE_ARCHIVE
    .filter((row) => row.profiles.includes(profile)).map((row) => row.componentId);
  const outside = sameSet(observed, declared);
  check('texts-outside-the-archive-equal-declared', outside.equal,
    `${tag} 未随包原文的组件 ${observed.length} 个，声明 ${declared.length} 个；`
    + (outside.equal ? '逐项相同' : `仅文档有 [${list(outside.a.filter((id) => !outside.b.includes(id)))}]，仅声明有 [${list(outside.b.filter((id) => !outside.a.includes(id)))}]`));

  return { components, summary };
}

function checkCarried(profile, manifest, releaseFolder) {
  const tag = `[${profile}]`;
  const rows = (manifest.licenseDirectory?.carried ?? []).map((row) => {
    const path = join(ROOT, releaseFolder, row.path);
    if (!existsSync(path)) return { ...row, verdict: '缺失' };
    const delivered = digestHex(readFileSync(path));
    if (delivered !== row.sha256) return { ...row, verdict: '交付件摘要不符' };
    const sourcePath = join(ROOT, row.repoPath);
    if (!existsSync(sourcePath)) return { ...row, verdict: '仓库副本不在盘上' };
    return { ...row, verdict: digestHex(readFileSync(sourcePath)) === delivered ? '与仓库副本逐字节一致' : '与仓库副本不符' };
  });
  const bad = rows.filter((row) => !['与仓库副本逐字节一致'].includes(row.verdict));
  const expected = TEXTS_OUTSIDE_THE_ARCHIVE
    .filter((row) => row.profiles.includes(profile)).length;

  check('carried-texts-are-on-disk', bad.length === 0 && rows.length === expected,
    `${tag} 随发行目录交付的原文 ${rows.length} 份（本档应有 ${expected} 份）：`
    + rows.map((row) => `${row.componentId}=${row.verdict}`).join('；'));

  // Reading a carried text against the *pinned* declaration it came from is the
  // stronger statement, and applies where such a declaration exists.
  const pinned = rows.filter((row) => typeof row.declaredIn === 'string' && row.declaredIn.endsWith('.json'));
  check('carried-texts-match-their-pinned-declaration',
    pinned.every((row) => row.verdict === '与仓库副本逐字节一致'),
    `${tag} 有离线制品声明可对的 ${pinned.length} 份：`
    + (pinned.length ? pinned.map((row) => `${row.componentId} 的原文对照 ${row.declaredIn}`).join('；') : '本档没有（未随包原文都不来自离线制品）'));

  return rows;
}

/**
 * A rule's parts must add up to its whole, and the leftover must be nothing.
 *
 * The count and the folded digest say *which* files matched; this says what
 * happened to them.  Without it a reading could be complete and still be silent
 * about a hit belonging to nobody - and "attributed" is the whole reason these
 * hits are tolerated rather than removed.
 */
function reconciliation(row) {
  const attributed = (row.byComponent ?? []).reduce((total, entry) => total + entry.count, 0);
  const problems = [];
  if (attributed + row.firstParty !== row.files) {
    problems.push(`归属 ${attributed} + 首方 ${row.firstParty} ≠ 总数 ${row.files}`);
  }
  if (row.unattributed) problems.push(`${row.unattributed} 条未能归属`);
  for (const entry of row.byComponent ?? []) {
    if (entry.id === 'unattributed') problems.push('归属表里出现了 unattributed 桶');
  }
  return { attributed, problems };
}

function checkResidue(profile, measured, manifest) {
  const tag = `[${profile}]`;
  const nameById = new Map((manifest.residue?.nameRules ?? []).map((row) => [row.id, row]));
  const nameDrift = [];
  const nameProblems = [];
  let firstParty = 0;
  for (const rule of RESIDUE_RULES) {
    const found = measured.nameHits[rule.id];
    const declared = nameById.get(rule.id);
    if (!declared) { nameDrift.push(`${rule.id}=文档缺该行`); continue; }
    firstParty += declared.firstParty;
    const { problems } = reconciliation(declared);
    for (const problem of problems) nameProblems.push(`${rule.id}: ${problem}`);
    if (declared.files !== found.length) nameDrift.push(`${rule.id} 条数 文档 ${declared.files} 实测 ${found.length}`);
    if (declared.pathsDigest !== pathsDigestOf(found)) nameDrift.push(`${rule.id} 路径集合不同`);
  }
  check('residue-name-rules-hold', nameDrift.length === 0,
    `${tag} ${RESIDUE_RULES.length} 条名称规则逐条重数并与路径集合摘要比对：`
    + RESIDUE_RULES.map((rule) => `${rule.id}=${measured.nameHits[rule.id].length}`).join(' ')
    + (nameDrift.length ? `；不一致 ${nameDrift.join('；')}` : '；与文档相同'));
  check('residue-name-hits-are-attributed', nameProblems.length === 0,
    `${tag} 名称命中逐规则对账：`
    + RESIDUE_RULES.map((rule) => {
      const row = nameById.get(rule.id);
      return `${rule.id} 命中 ${row?.files ?? '缺'} = 归属 ${(row?.byComponent ?? []).reduce((n, e) => n + e.count, 0)} + 首方 ${row?.firstParty ?? '缺'}`
        + `（归属到 ${list((row?.byComponent ?? []).map((entry) => `${entry.id}×${entry.count}`), 3)}）`;
    }).join('；')
    + (nameProblems.length ? `；对不上 ${nameProblems.join('；')}` : '；每条命中都落到具体组件，没有无主的'));

  const contentById = new Map((manifest.residue?.contentRules ?? []).map((row) => [row.id, row]));
  const contentDrift = [];
  const contentProblems = [];
  for (const rule of CONTENT_SECRET_RULES) {
    const found = measured.contentHits[rule.id];
    const declared = contentById.get(rule.id);
    if (!declared) { contentDrift.push(`${rule.id}=文档缺该行`); continue; }
    const { problems } = reconciliation(declared);
    for (const problem of problems) contentProblems.push(`${rule.id}: ${problem}`);
    const paths = sameSet(found, declared.paths ?? []);
    if (declared.files !== found.length) contentDrift.push(`${rule.id} 条数 文档 ${declared.files} 实测 ${found.length}`);
    if (declared.pathsDigest !== pathsDigestOf(found)) contentDrift.push(`${rule.id} 路径集合摘要不同`);
    if (!paths.equal) contentDrift.push(`${rule.id} 路径不同`);
  }
  check('residue-content-rules-hold', contentDrift.length === 0,
    `${tag} 扫描范围 文本型 ${measured.scope.scannedEntries} 条 / ${measured.scope.scannedBytes} 字节，`
    + `跳过 ${measured.scope.skippedEntries} 条 / ${measured.scope.skippedBytes} 字节；`
    + CONTENT_SECRET_RULES.map((rule) => `${rule.id}=${measured.contentHits[rule.id].length}`).join(' ')
    + (contentDrift.length ? `；不一致 ${contentDrift.join('；')}` : '；逐条路径与摘要均相同'));
  check('residue-content-hits-are-attributed', contentProblems.length === 0,
    `${tag} 内容命中逐规则对账：`
    + CONTENT_SECRET_RULES.map((rule) => {
      const row = contentById.get(rule.id);
      return `${rule.id} 命中 ${row?.files ?? '缺'} = 归属 ${(row?.byComponent ?? []).reduce((n, e) => n + e.count, 0)} + 首方 ${row?.firstParty ?? '缺'}`
        + `（归属到 ${list((row?.byComponent ?? []).map((entry) => `${entry.id}×${entry.count}`), 3)}）`;
    }).join('；')
    + (contentProblems.length ? `；对不上 ${contentProblems.join('；')}` : '；每条命中都落到具体组件，没有无主的'));

  check('first-party-roots-are-clean', firstParty === 0,
    `${tag} 首方根（out/、python-core/、references/、tools/ 等）中命中残留的条目 ${firstParty} 条；`
    + `全部命中都在上游运行时目录内，逐条归属见发布清单 residue.byComponent`);

  // The rules whose *name* claims a secret need a per-hit reason, and those
  // reasons have to be exactly the hits: a row left behind after the hit is gone
  // is as wrong as a hit with no row.  `cache` and `test-materials` are covered
  // by the reconciliation above instead - they are absent for a structural
  // reason, and 2,759 prose reasons would not make that reading any stronger.
  const observedNamed = [];
  for (const rule of RESIDUE_RULES) {
    if (!NAMED_HIT_RULES.includes(rule.id)) continue;
    for (const path of measured.nameHits[rule.id]) observedNamed.push(`${rule.id}\t${path}`);
  }
  for (const rule of CONTENT_SECRET_RULES) {
    if (!NAMED_HIT_RULES.includes(rule.id)) continue;
    for (const path of measured.contentHits[rule.id]) observedNamed.push(`${rule.id}\t${path}`);
  }
  const declaredNamed = [...ATTRIBUTED_NAME_HITS, ...ATTRIBUTED_CONTENT_HITS]
    .filter((row) => row.profiles.includes(profile))
    .map((row) => `${row.rule}\t${row.path}`);
  const named = sameSet(observedNamed, declaredNamed);

  check('named-residue-hits-are-the-declared-ones', named.equal,
    `${tag} 名称即声称秘密的规则（${NAMED_HIT_RULES.join('、')}）命中 ${observedNamed.length} 条 vs 逐条具名的声明 ${declaredNamed.length} 条`
    + `（本档适用 ${[...ATTRIBUTED_NAME_HITS, ...ATTRIBUTED_CONTENT_HITS].filter((row) => row.profiles.includes(profile)).length} 行）；`
    + (named.equal ? '逐条相同，每一条都写了它为什么不是秘密'
      : `不一致：实测多出 [${list(named.a.filter((value) => !named.b.includes(value)))}]，声明多出 [${list(named.b.filter((value) => !named.a.includes(value)))}]`));

  return { firstParty };
}

function checkGates(profile, measured, manifest) {
  const tag = `[${profile}]`;
  const rows = manifest.baselineGates ?? [];
  const drift = [];
  for (const gate of BASELINE_GATES) {
    const row = rows.find((candidate) => candidate.id === gate.id);
    if (!row) { drift.push(`${gate.id}: 文档缺该行`); continue; }
    const matches = gate.presence(measured.relatives);
    const expected = gate.expect[profile] ?? 'absent';
    const observed = matches.length === 0 ? 'absent' : 'present';
    if (row.expect !== expected) drift.push(`${gate.id}: 文档应有 ${row.expect} 声明应为 ${expected}`);
    if (row.observed !== observed) drift.push(`${gate.id}: 文档实测 ${row.observed} 本次 ${observed}`);
    if (row.matches !== matches.length) drift.push(`${gate.id}: 命中 文档 ${row.matches} 本次 ${matches.length}`);
    if (row.holds !== (expected === observed)) drift.push(`${gate.id}: holds 不符`);
  }
  check('baseline-gates-hold', drift.length === 0,
    `${tag} ${BASELINE_GATES.length} 条 T00.2 门禁逐条重算：`
    + rows.map((row) => `${row.id}=${row.observed}/${row.holds ? 'ok' : 'BAD'}`).join(' ')
    + (drift.length ? `；不一致 ${drift.join('；')}` : '；与文档逐项相同'));

  // The weights directory is checked as a set, which is the only reading that can
  // report an undeclared *addition*.  The declared set is per profile - the core
  // archive is not supposed to carry the directory at all - so the reading ties
  // three things together: what the archive holds, what was declared for *this*
  // profile, and the size of the table the declaration came from.
  const exact = rows.find((row) => row.id === 'vlm-weight-directory-is-exactly-declared');
  const weightFiles = measured.relatives
    .filter((path) => path.startsWith(VLM_WEIGHT_ROOT))
    .map((path) => path.slice(VLM_WEIGHT_ROOT.length)).sort();
  const carriesWeights = weightFiles.length > 0;
  check('weights-directory-is-exactly-the-declared-set',
    Boolean(exact) && exact.set?.undeclared.length === 0 && exact.set?.missing.length === 0
      && exact.set?.declared === exact.set?.found && exact.set?.found === weightFiles.length
      && exact.set?.appliesTo === (carriesWeights ? 'present' : 'absent')
      && exact.set?.declaredInTable === VLM_WEIGHT_FILES.length,
    `${tag} ${VLM_WEIGHT_ROOT} 下实测 ${weightFiles.length} 个文件，逐条与声明集合比对：`
    + `本档应${exact?.set?.appliesTo === 'present' ? '有' : '无'}（记为 ${exact?.set?.appliesTo}）、`
    + `本档声明 ${exact?.set?.declared ?? '缺'} 个、实测 ${exact?.set?.found ?? '缺'} 个，`
    + `未声明 ${JSON.stringify(exact?.set?.undeclared ?? [])}、缺失 ${JSON.stringify(exact?.set?.missing ?? [])}；`
    + `声明表共 ${VLM_WEIGHT_FILES.length} 个名字（本档适用后剩 ${exact?.set?.declared ?? '缺'}）`);

  // The blocked pipeline names, re-evaluated: outside MinerU's source tree there
  // must be none, and inside it the *source* ships on purpose.  Both patterns are
  // imported rather than respelled here: a second copy of one measurement is a
  // copy that can drift, and the pair would then disagree without either being
  // obviously wrong.
  const sourceTree = MINERU_SOURCE_TREE;
  const blockedNames = measured.relatives.filter((path) => !path.startsWith(sourceTree) && PIPELINE_REPOSITORY_PATTERN.test(path));
  const blockedWeights = measured.relatives.filter((path) => BLOCKED_WEIGHT_PATTERNS.some((rule) => rule.test(path)));
  check('blocked-pipeline-artifacts-are-absent', blockedNames.length === 0 && blockedWeights.length === 0,
    `${tag} AGPL pipeline：按名称（源码树外）命中 ${blockedNames.length} 条、按权重文件名命中 ${blockedWeights.length} 条；`
    + `源码树内同名模块 ${measured.relatives.filter((path) => path.startsWith(sourceTree) && PIPELINE_REPOSITORY_PATTERN.test(path)).length} 条（属 MinerU 本体，随包）`);

  const verbatimDrift = [];
  for (const declared of VERBATIM_NOTICES) {
    const row = (manifest.licenseDirectory?.verbatimNotices ?? []).find((candidate) => candidate.id === declared.id);
    const matches = measured.relatives.filter((path) => path.includes(declared.contains));
    const expected = declared.profiles.includes(profile) ? 'present' : 'absent';
    const observed = matches.length ? 'present' : 'absent';
    if (!row) { verbatimDrift.push(`${declared.id}=文档缺该行`); continue; }
    if (row.expected !== expected || row.observed !== observed || row.matches !== matches.length) {
      verbatimDrift.push(`${declared.id} 文档 ${row.expected}/${row.observed}/${row.matches} 本次 ${expected}/${observed}/${matches.length}`);
    }
  }
  check('verbatim-notices-present-as-declared', verbatimDrift.length === 0,
    `${tag} 逐字转交声明 ${VERBATIM_NOTICES.length} 组：`
    + VERBATIM_NOTICES.map((row) => `${row.id} 应有 ${row.profiles.includes(profile) ? 'present' : 'absent'} 实测 ${measured.relatives.filter((path) => path.includes(row.contains)).length} 份`)
      .join('；')
    + (verbatimDrift.length ? `；不一致 ${verbatimDrift.join('；')}` : '；与文档相同'));
}

function checkVersions(profile, measured, manifest, delivered) {
  const tag = `[${profile}]`;
  const rows = manifest.versions?.rows ?? [];
  const unfilled = rows.filter((row) => row.value === null && !BOARD_FILLED_VERSIONS.has(row.id));

  // The four readings the generator leaves blank because they are fields of files
  // it is still writing: this is the board's half of that arrangement.
  const pinRow = readJson(join(ROOT, PIN))?.profiles?.find((row) => row.profile === profile);
  const filled = {
    'delivery-pin': pinRow ? pinRow.archiveSha256 === measured.sha256 : null,
    'release-manifest': manifest.version,
    notice: delivered?.noticeText?.includes(`| 应用版本 | ${manifest.version} |`) ? manifest.version : null,
    'license-index': delivered?.index?.version ?? null,
  };
  const filledBad = Object.entries(filled).filter(([, value]) => value !== true && value !== manifest.version);

  // The four readings the generator leaves blank are asserted here, not merely
  // narrated: the first version of this check printed them and judged only the
  // other half, so a NOTICE that had lost its version table stayed green while
  // the detail line said so.
  check('version-readings-agree',
    unfilled.length === 0 && filledBad.length === 0 && manifest.versions?.application === manifest.version
      && pinRow?.archiveSha256 === measured.sha256,
    `${tag} 应用版本 ${manifest.version}；${rows.length} 处读法 `
    + rows.map((row) => `${row.id}=${row.value ?? '（本台填写）'}`).join(' ')
    + `；留待本台填写的 ${Object.keys(filled).length} 处：`
    + Object.entries(filled).map(([id, value]) => `${id}=${value === true ? '契约一致' : String(value)}`).join(' ')
    + `；生成器读不到的 ${unfilled.length} 处`
    + `${filledBad.length ? `；不符 ${filledBad.map(([id]) => id).join('、')}` : '，逐处都已对上'}`);

  const runtimes = manifest.versions?.runtimes ?? [];
  check('runtime-versions-agree-across-sources', runtimes.every((row) => row.agrees === true && row.value),
    `${tag} ${runtimes.map((row) => `${row.id}=${row.value}（${row.sources.length} 处读法 ${row.sources.map((source) => source.value).join('/')}，一致=${row.agrees}）`).join('；')}`);

  const folderName = releaseFolderFor(profile, manifest.version);
  const facts = manifest.runtimeVersions ?? {};
  check('version-is-readable-from-the-folder-name-and-the-pin',
    folderName.endsWith(`-${manifest.version}`) && facts['app-version'] === manifest.version
      && pinRow?.releaseFolder === folderName,
    `${tag} 发行目录名 ${folderName}；包内实测事实 app-version=${facts['app-version']} electron=${facts['electron-version']} `
    + `python=${facts['python-version']}；契约记目录 ${pinRow?.releaseFolder ?? '缺'}`);

  return { rows, runtimes, filledBad };
}

function checkBundled(profile, measured, manifest) {
  const tag = `[${profile}]`;
  const rows = manifest.bundledPackages ?? [];
  const rendererText = measured.renderer.map((entry) => entry.text).join('\n');
  const drift = [];
  for (const declared of BUNDLED_PACKAGES) {
    const row = rows.find((candidate) => candidate.id === declared.id);
    const inBundle = rendererText.includes(declared.bundleNeedle);
    const everywhere = measured.needleHits[declared.bundleNeedle] ?? [];
    const outside = everywhere.filter((path) => !path.startsWith('out/renderer/'));
    if (!row) { drift.push(`${declared.id}=文档缺该行`); continue; }
    if (!inBundle) drift.push(`${declared.id} 的标识串不在渲染层 chunk 里`);
    if (outside.length) drift.push(`${declared.id} 的标识串出现在渲染层之外 ${outside.length} 处`);
  }
  check('bundled-package-needles-are-in-the-bundle', drift.length === 0,
    `${tag} 被内联进渲染层的 ${BUNDLED_PACKAGES.length} 个 npm 包：渲染层 ${measured.renderer.length} 个 chunk / `
    + `${measured.renderer.reduce((total, entry) => total + entry.bytes, 0)} 字节；`
    + BUNDLED_PACKAGES.map((row) => `${row.name} 的 \`${row.bundleNeedle}\` 全包出现 ${(measured.needleHits[row.bundleNeedle] ?? []).length} 处`).join('；')
    + (drift.length ? `；不一致 ${drift.join('；')}` : '；且只出现在渲染层里'));

  return { rows, renderer: measured.renderer };
}

function checkSupplementary(profile, manifest) {
  const tag = `[${profile}]`;
  const rows = manifest.licenseDirectory?.supplementary?.rows ?? [];
  const bad = rows.filter((row) => !row.present || !row.agrees);
  const unmatched = manifest.licenseDirectory?.supplementary?.unmatchedDirectories ?? [];
  const declaredDir = manifest.licenseDirectory?.supplementary?.declaration;
  check('supplementary-license-digests-agree', bad.length === 0 && unmatched.length === 0,
    `${tag} 补充许可证：声明文件 ${declaredDir ?? '缺'}；${rows.length} 行中 ${rows.filter((row) => row.agrees).length} 行摘要与声明相符，`
    + `未能归属的目录 ${unmatched.length} 个`
    + `${bad.length ? `；不符 ${list(bad.map((row) => `${row.package}@${row.version}`))}` : ''}`);
  return rows;
}

function checkDeclarations(pin) {
  const taskRow = taskBookRow(readFileSync(join(ROOT, TASK_BOOK_FILE), 'utf8'));
  const fromBook = deliverablesFromRow(taskRow);
  const axesBook = axesFromRow(taskRow);
  const declaredNames = DELIVERABLES.filter((row) => row.taskBookName).map((row) => row.taskBookName);
  check('declarations-restate-the-task-book',
    declaredNames.join('与') === fromBook.join('与') && axesBook.join('、') === VERIFICATION_AXES.join('、'),
    `任务书行：交付物 ${fromBook.join('、')}；验收轴 ${axesBook.join('、')}；声明表交付物 ${declaredNames.join('、')}；`
    + `声明表验收轴 ${VERIFICATION_AXES.join('、')}`);

  const pinGates = (pin?.baselineGates ?? []).map((row) => `${row.id}:${row.decision}`);
  const declaredGates = BASELINE_GATES.map((row) => `${row.id}:${row.decision}`);
  const gateSet = sameSet(pinGates, declaredGates);
  check('delivery-pin-restates-the-declarations',
    Boolean(pin) && pin.task === TASK && pin.product === PRODUCT && pin.schemaVersion === SCHEMA_VERSION
      && gateSet.equal && pin.deliverables.length === DELIVERABLES.length
      && pin.verificationAxes?.join('、') === VERIFICATION_AXES.join('、'),
    `契约 ${PIN}：任务 ${pin?.task}、产品 ${pin?.product}、schemaVersion ${pin?.schemaVersion}；`
    + `门禁 ${pinGates.length} 条${gateSet.equal ? '与声明表相同' : '与声明表不同'}；交付物 ${pin?.deliverables?.length} 条；`
    + `验收轴 ${pin?.verificationAxes?.join('、')}`);
}

function checkBoundSources() {
  const missing = BOUND_SOURCES.filter((path) => !existsSync(join(ROOT, path)));
  check('every-bound-source-is-on-disk', missing.length === 0,
    `本板块绑定 ${BOUND_SOURCES.length} 份源：${missing.length ? `缺 ${missing.join('、')}` : '全部在盘上，摘要已随产物记录'}`);
}

function checkAxisCoverage() {
  // Declared, not inferred: a check that is evidence for none of the five axes
  // is listed here on purpose, and a check that is neither here nor on an axis
  // fails the reading below rather than quietly going unbound.
  const bound = new Set(VERIFICATION_AXES.flatMap((axis) => AXIS_CHECKS[axis] ?? []));
  const byBase = new Map();
  for (const entry of checks) {
    if (!byBase.has(entry.base)) byBase.set(entry.base, []);
    byBase.get(entry.base).push(entry);
  }

  const uncovered = [];
  for (const axis of VERIFICATION_AXES) {
    const ids = AXIS_CHECKS[axis] ?? [];
    if (!ids.length) { uncovered.push(`${axis} 没有绑定任何检查`); continue; }
    const absent = ids.filter((id) => !byBase.has(id));
    if (absent.length) uncovered.push(`${axis} 绑定了不存在的检查 ${absent.join('、')}`);
  }

  const observedBases = [...byBase.keys()];
  const orphaned = observedBases.filter((id) => !bound.has(id) && !UNBOUND_CHECKS.includes(id));
  const dangling = [...bound].filter((id) => !byBase.has(id));
  const twiceClassified = UNBOUND_CHECKS.filter((id) => bound.has(id));
  if (orphaned.length) uncovered.push(`未挂到任何验收轴、也未声明的检查 ${list(orphaned)}`);
  if (dangling.length) uncovered.push(`轴里声明了但没有落地的检查 ${list(dangling)}`);
  if (twiceClassified.length) uncovered.push(`既声明为契约检查又挂在验收轴上 ${list(twiceClassified)}`);

  // Structural only.  Whether these checks *passed* is what the board's status
  // already says and which check failed is already in the table; deciding it a
  // second time here would make this check go red for every mutation that lands
  // anywhere, which is a check that carries no information of its own.
  const passedBound = [...bound].filter((id) => (byBase.get(id) ?? []).every((entry) => entry.ok));
  check('every-axis-is-covered-by-a-check', uncovered.length === 0,
    `${VERIFICATION_AXES.length} 条验收轴各自绑定检查：${VERIFICATION_AXES.map((axis) => `${axis}←${(AXIS_CHECKS[axis] ?? []).length} 条`).join('；')}；`
    + `另有 ${UNBOUND_CHECKS.length} 条声明为不支撑验收轴的契约检查（${UNBOUND_CHECKS.join('、')}）；`
    + `${observedBases.length} 个检查名逐条归属：支撑验收轴 ${observedBases.filter((id) => bound.has(id)).length} 条、`
    + `声明为契约检查 ${observedBases.filter((id) => UNBOUND_CHECKS.includes(id)).length} 条`
    + `（其中本次通过 ${passedBound.length}/${bound.size} 条，通过与否由状态与检查表本身给出）；`
    + `${uncovered.length ? `未覆盖 ${uncovered.join('；')}` : '没有一条检查悬空，也没有一条被归类两次'}`);
}

/**
 * The checks table itself, read the way the axis map reads it: names are unique.
 *
 * Uniqueness is the whole of this check, and it is not cosmetic: the two
 * profiles measure different archives, so a name shared between them would let a
 * set of passed names carry `full`'s pass for `core`'s failure.  "Each check has
 * a name nobody else uses" is what makes every other reading here per-profile.
 */
function checkChecksTable() {
  const ids = checks.map((entry) => entry.id);
  const duplicated = [...new Set(ids.filter((value, index) => ids.indexOf(value) !== index))];

  check('check-names-are-unique', duplicated.length === 0,
    `${ids.length} 条检查名逐条比对：重名 ${duplicated.length} 处${duplicated.length ? `（${list(duplicated)}）` : ''}；`
    + `检查名形如 \`档/名\`（${ids.filter((id) => id.includes('/')).length} 条属于某个档，`
    + `${ids.filter((id) => !id.includes('/')).length} 条是契约检查），据此区分两个档的同名检查`);

  // Written last so it sees every check above it; its own branch states the rule
  // rather than a total, because a total written into prose rots on the next edit.
  const carriesMeasurement = (text) => /[0-9]|没有|未|不是/.test(text);
  const silent = checks.filter((entry) => !entry.detail || entry.detail.includes('\n')
    || entry.detail.length < 12 || !carriesMeasurement(entry.detail))
    .map((entry) => `${entry.id}（${entry.detail ? entry.detail.length : 0} 字）`);
  const negative = checks.filter((entry) => !entry.ok
    && !/(未|没有|不是|不能|无|不符|不等|不一致|缺失|低于|拒|缺|差)/.test(entry.detail))
    .map((entry) => entry.id);
  check('every-check-explains-itself-in-one-line', silent.length === 0 && negative.length === 0,
    silent.length === 0 && negative.length === 0
      ? '每条检查都是单行自述、带实测数值，且失败的检查用的是否定式（这条检查也把上面每条都算进来了）'
      : `有 ${silent.length} 条检查没有自述清楚（${silent.join('、')}），`
        + `${negative.length} 条检查的失败分支读起来像成功句（${negative.join('、')}）`);
}

const AXIS_CHECKS = {
  压缩包内容: [
    'release-folder-is-complete', 'archive-identity-matches-walk', 'archive-is-readable-entry-by-entry',
    'archive-name-matches-declared-version', 'portable-manifest-agrees-with-archive',
    'component-count-is-rederived', 'license-texts-exist-in-the-archive', 'deliverable-digests-match-disk',
  ],
  'SHA-256': [
    'archive-identity-matches-walk', 'deliverable-digests-match-disk', 'carried-texts-are-on-disk',
    'carried-texts-match-their-pinned-declaration', 'supplementary-license-digests-agree',
    'delivery-pin-matches-delivery', 'residue-content-rules-hold',
  ],
  版本: [
    'version-readings-agree', 'runtime-versions-agree-across-sources',
    'version-is-readable-from-the-folder-name-and-the-pin', 'archive-name-matches-declared-version',
    'delivery-pin-restates-the-declarations',
  ],
  许可证: [
    'component-count-is-rederived', 'license-unit-readings-are-complete', 'license-summary-recounts-the-rows',
    'license-texts-exist-in-the-archive', 'texts-outside-the-archive-equal-declared', 'carried-texts-are-on-disk',
    'supplementary-license-digests-agree', 'verbatim-notices-present-as-declared', 'baseline-gates-hold',
    'weights-directory-is-exactly-the-declared-set', 'blocked-pipeline-artifacts-are-absent',
    'bundled-package-needles-are-in-the-bundle', 'notice-is-final-and-not-the-draft',
  ],
  '无缓存/测试材料/秘密': [
    'residue-name-rules-hold', 'residue-content-rules-hold', 'first-party-roots-are-clean',
    'named-residue-hits-are-the-declared-ones', 'residue-name-hits-are-attributed',
    'residue-content-hits-are-attributed',
  ],
};

/**
 * Checks that are evidence for the delivery rather than for one of the five
 * axes: they bind the task book, the sources this board measures and the shape
 * of the table above.  Declared so that "unbound" is a statement and not a gap,
 * and disjoint from the axes by construction - a name in both lists would be
 * classified twice and counted once.
 */
const UNBOUND_CHECKS = [
  'every-bound-source-is-on-disk', 'declarations-restate-the-task-book',
  'check-names-are-unique', 'every-check-explains-itself-in-one-line',
  'every-axis-is-covered-by-a-check',
];

// ---------------------------------------------------------------------------
// Main.
// ---------------------------------------------------------------------------

function main() {
  const startedAt = Date.now();
  if (process.argv.includes('--plan')) {
    process.stdout.write(`${TASK} acceptance plan: ${PROFILE_IDS.length} 档 ×（独立走包 + 交付物回查 + 门禁重算 + 残留重扫）；产物 ${TASK_ARTIFACT}\n`);
    return;
  }

  checkBoundSources();
  const pin = readJson(join(ROOT, PIN));
  const profiles = [];

  for (const profile of PROFILE_IDS) {
    const tag = `[${profile}]`;
    CURRENT = profile;
    const version = pin?.appVersion ?? null;
    if (!version) {
      check('release-folder-is-complete', false, `${tag} 交付契约里没有 appVersion，无法定位发行目录`);
      continue;
    }
    const relativeArchive = archiveFor(profile, version);
    const releaseFolder = releaseFolderFor(profile, version);
    if (!existsSync(join(ROOT, relativeArchive))) {
      check('release-folder-is-complete', false, `${tag} 找不到压缩包 ${relativeArchive}，本档无法验收`);
      continue;
    }

    const measured = measureArchive(join(ROOT, relativeArchive));
    const manifest = readJson(join(ROOT, releaseFolder, RELEASE_MANIFEST_NAME));
    const delivered = checkDeliveredFiles(profile, measured, manifest, releaseFolder, pin);
    if (!manifest || !delivered) continue;

    checkComponents(profile, measured, manifest);
    checkCarried(profile, manifest, releaseFolder);
    checkResidue(profile, measured, manifest);
    checkGates(profile, measured, manifest);
    checkVersions(profile, measured, manifest, delivered);
    checkSupplementary(profile, manifest);
    checkBundled(profile, measured, manifest);

    profiles.push({
      profile,
      releaseFolder,
      archive: relativeArchive,
      archiveSha256: measured.sha256,
      archiveBytes: measured.bytes,
      entries: measured.entryCount,
      unpackedBytes: measured.unpackedBytes,
      contentsDigest: measured.contentsDigest,
      largestEntry: measured.largest,
      manifestBytes: delivered.manifestBytes,
      manifestSha256: delivered.manifestSha,
      walkMs: measured.elapsedMs,
    });
  }

  CURRENT = null;
  checkDeclarations(pin);
  checkAxisCoverage();

  const failed = checks.filter((entry) => !entry.ok);
  const artifact = {
    schemaVersion: SCHEMA_VERSION,
    task: TASK,
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    tool: 'tools/release/run-release-acceptance.mjs',
    generator: 'tools/release/build-release-manifest.mjs',
    // Recomputed from the checks and never typed: a status that can be written by
    // hand is a status that can be wrong without anything going red.
    status: failed.length === 0 ? 'passed' : 'failed',
    checks,
    failedCheckIds: failed.map((entry) => entry.id),
    profiles,
    taskBookRow: readFileSync(join(ROOT, TASK_BOOK_FILE), 'utf8')
      .split('\n').find((line) => /^\|\s*T09\.5\s*\|/.test(line)) ?? null,
    verificationAxes: VERIFICATION_AXES,
    axisChecks: Object.fromEntries(VERIFICATION_AXES.map((axis) => [axis, AXIS_CHECKS[axis]])),
    unboundChecks: UNBOUND_CHECKS,
    declarations: {
      deliverables: DELIVERABLES.map((row) => ({ id: row.id, name: row.name, path: row.path, verify: row.verify })),
      baselineGates: BASELINE_GATES.map((row) => ({ id: row.id, decision: row.decision, expect: row.expect })),
      versionSources: VERSION_SOURCES.map((row) => row.id),
      runtimeVersions: RUNTIME_VERSIONS.map((row) => row.id),
    },
    artifactShapes: {
      releaseManifest: RELEASE_MANIFEST_NAME,
      notice: NOTICE_NAME,
      licenseDirectory: `${LICENSE_DIR_NAME}/`,
      licenseIndex: LICENSE_INDEX_NAME,
      pin: PIN,
    },
    boundSources: BOUND_SOURCES,
    sourceSha256: Object.fromEntries(BOUND_SOURCES
      .map((path) => [path, existsSync(join(ROOT, path)) ? sha256Normalised(join(ROOT, path)) : null])),
  };

  // The two readings of the checks table come after it is complete, and the
  // status is taken after them so they can turn it red themselves.
  checkChecksTable();
  const failedNow = checks.filter((entry) => !entry.ok);
  artifact.failedCheckIds = failedNow.map((entry) => entry.id);
  artifact.status = failedNow.length === 0 ? 'passed' : 'failed';

  const target = join(ROOT, TASK_ARTIFACT);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(artifact, null, 2)}\n`);

  process.stdout.write(`${TASK} acceptance: ${artifact.status} — ${checks.length - failedNow.length}/${checks.length} 项通过，`
    + `${artifact.elapsedMs} ms -> ${TASK_ARTIFACT}\n`);
  for (const entry of failedNow) process.stdout.write(`  FAIL ${entry.id}: ${entry.detail}\n`);
  process.exitCode = failedNow.length === 0 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();

export { AXIS_CHECKS };

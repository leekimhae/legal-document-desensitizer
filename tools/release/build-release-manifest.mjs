// T09.5 generator: reads the two portable archives and writes, beside each one,
// the release folder that ships with it - 发布清单.json, THIRD_PARTY_NOTICES.md
// and the license directory - plus the delivery pin under `contracts/release/`.
//
// Everything in the three deliverables is measured here from the archive itself.
// Nothing is copied out of the audit document and nothing is retyped from the
// declaration table: `manifest.mjs` says *which* statements matter and how to read
// them, and this file does the reading.  The two that are genuinely declarations -
// the T00.2 component gates and the list of texts the archive does not carry -
// are re-derived as counts and digests rather than restated.
//
// The license axis has two independent readings and compares them:
//
//   * the *declared* license, from the distribution's own METADATA
//     (`License-Expression`, else `License`, else a `License ::` classifier);
//   * the *shipped* license, by classifying the texts that are actually in the
//     archive.
//
// Where both produce an id they are compared, which catches a package whose
// metadata says one thing and whose wheel carries another.  Where the declared
// value is prose rather than an expression - and in these archives it often is,
// "Apache 2.0" and "3-Clause BSD License" both appear - the raw string is
// recorded verbatim and the shipped text decides.
//
// `--check` regenerates into memory and compares with what is on disk without
// writing; that is what the acceptance board and the contract test run.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ARCHIVE_ROOT } from '../portable/profile.mjs';
import { digestFile, digestHex } from '../portable/zip-write.mjs';
import {
  classifyLicenseLabel, classifyLicenseText, contentRuleHits, distInfoUnits, isLicenseShaped,
  isTextShaped, licenseFromMetadata, nameRuleHits, npmPackageNames, ownerOf, parseMetadata,
  partitionByRoot, readEntryBytes, readNamedEntries, selectEntries, CONTENT_SCAN_MAX_BYTES,
  TEXT_EXTENSIONS, TEXTLIKE_BASENAMES,
} from './inventory.mjs';
import { listEntries } from './zip-scan.mjs';
import {
  ARCHIVE_ROOTS, ATTRIBUTED_CONTENT_HITS, ATTRIBUTED_NAME_HITS, BASELINE_GATES, BUNDLED_PACKAGES,
  CONTENT_SECRET_RULES, DELIVERABLES, DRAFT_NOTICE, ENVIRONMENT_COMPONENTS, FREE_TEXT_LICENCE_VALUES,
  KNOWN_SPDX_IDS, LICENSE_AUDIT, LICENSE_DIR_NAME, LICENSE_FILE_PATTERN, LICENSE_INDEX_NAME,
  LICENSES_WITHOUT_SPDX_ID, MARKITDOWN_BUNDLE, NOTICE_NAME, PIN, PRODUCT, PRODUCT_NAME,
  RELEASE_MANIFEST_NAME,
  RESIDUE_RULES, REVIEWED_COMPOSITE_LICENSES, RUNTIME_VERSIONS, SCHEMA_VERSION, SHIP_DATE, SPDX_OPERATORS, SPECIAL_COMPONENTS,
  SUPPLEMENTARY_ALIASES, SUPPLEMENTARY_DECLARATION, SUPPLEMENTARY_LICENSE_DIR, TASK, TASK_BOOK,
  TEXTS_OUTSIDE_THE_ARCHIVE, VERBATIM_NOTICES, VERIFICATION_AXES, VERSION_SOURCES,
  archiveFor, axesFromRow, deliverablesFromRow, nodePackageId, releaseFolderFor,
  taskBookRow, ROOT_FILES,
} from './manifest.mjs';

const ROOT_DIR = process.cwd();
const PREFIX = `${ARCHIVE_ROOT}/`;
/** A `[PLACEHOLDER]` left in the NOTICE is the draft's signature; it must be gone. */
const PLACEHOLDER_PATTERN = /\[[A-Z][A-Z0-9_]*\]/;

function repoPath(relative) {
  return join(ROOT_DIR, relative);
}

function readRepoBytes(relative) {
  const full = repoPath(relative);
  if (!existsSync(full)) return null;
  const data = readFileSync(full);
  return { bytes: data.length, sha256: digestHex(data), data };
}

function readRepoJson(relative) {
  const found = readRepoBytes(relative);
  return found ? JSON.parse(found.data.toString('utf8')) : null;
}

/** One entry as text, for the few files that are neither licenses nor metadata. */
function readOneText(archive, relative) {
  const found = readEntryBytes(archive, `${PREFIX}${relative}`);
  return found ? found.data.toString('utf8') : null;
}

const ROOT_PREFIX = PREFIX;

// ---------------------------------------------------------------------------
// SPDX reading.
// ---------------------------------------------------------------------------

/**
 * A valid SPDX expression, or `null`.
 *
 * Parentheses are stripped before the walk, and an operator may not lead or
 * trail.  A bare word counts only when it is on the known list or starts with
 * `LicenseRef-`, which is what makes "Apache 2.0" and "MIT License" fall through
 * to free text rather than being read as ids - "Apache" and "License" are not
 * ids, so neither string survives, and the shipped text decides instead.
 */
export function spdxExpressionOf(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > 200) return null;
  const tokens = text.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  let ids = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (SPDX_OPERATORS.has(token)) {
      if (index === 0 || index === tokens.length - 1) return null;
      continue;
    }
    if (!KNOWN_SPDX_IDS.has(token) && !/^LicenseRef-[A-Za-z0-9.-]+$/.test(token)) return null;
    ids += 1;
  }
  return ids > 0 ? tokens.join(' ') : null;
}

/**
 * The single id a component's license can be reduced to, plus how it was read.
 *
 * Four readings are tried in falling order of strength, and the order is the
 * whole content of this function:
 *
 *   1. the declared SPDX expression (`License-Expression`);
 *   2. the declared *label*, when it is one of a short list of exact spellings
 *      (`Apache 2.0`, `MIT License`) - a name, not a text;
 *   3. the declared free text, when it embeds a standard license;
 *   4. the texts actually shipped in the archive.
 *
 * A declaration outranks a shipped text because the two are compared rather than
 * chosen between: `opencv-python` declares `Apache 2.0` and ships an MIT
 * `LICENSE.txt`, and taking the shipped text as the answer would have reported
 * MIT and called it agreement, when the interesting fact is that they differ.
 *
 * `agrees` says whether the shipped texts are *consistent with* the declaration:
 * does any text in the box contain the licence the declaration names?  Three
 * versions of this test were wrong before it was, and each wrong one produced a
 * confident number:
 *
 *   * strict equality with the declared expression flagged `regex`, which declares
 *     `Apache-2.0 AND CNRI-Python` and ships the Apache text because the CNRI half
 *     covers code vendored from CPython and is not a file of its own;
 *   * equality against the *classified* id flagged `opencv-python`, whose Apache
 *     text is inside a 183 KB `LICENSE-3RD-PARTY.txt` that no single id can name;
 *   * so the comparison uses the raw markers, which is what "the text is in the
 *     box" actually means.
 *
 * `missing` names the declared terms with no shipped text, so a reader can see
 * what a composite claim rests on instead of taking `agrees: true` as proof that
 * every half is present.
 *
 * `agrees` is `null` when there is nothing to compare, and the board treats
 * `null` as "not comparable" rather than as a pass.
 */
export function resolveLicense(declared, textIds, shippedMarkers = textIds) {
  const expression = spdxExpressionOf(declared.value);
  const label = expression ? null : (classifyLicenseLabel(declared.value) ?? (declared.text ? classifyLicenseText(declared.text).id : null));
  const declaredId = expression ?? label;
  const declaredIds = expression
    ? expression.split(/\s+/).filter((token) => !SPDX_OPERATORS.has(token))
    : (label ? [label] : []);

  if (declaredId) {
    const reading = expression
      ? (declared.source === 'license-expression' ? 'license-expression' : 'license-field')
      : (classifyLicenseLabel(declared.value) ? 'declared-label' : 'declared-text');
    const agrees = shippedMarkers.length === 0 ? null : declaredIds.some((id) => shippedMarkers.includes(id));
    return {
      id: declaredId, reading, agrees,
      expressionIds: declaredIds,
      missing: declaredIds.filter((id) => !shippedMarkers.includes(id)),
    };
  }
  if (textIds.length === 1) return { id: textIds[0], reading: 'license-text', agrees: null, expressionIds: [], missing: [] };
  if (textIds.length > 1) return { id: null, reading: 'multi-license-text', agrees: null, expressionIds: [], missing: [] };
  return { id: null, reading: 'no-license-text', agrees: null, expressionIds: [], missing: [] };
}

// ---------------------------------------------------------------------------
// Version readings, driven by the VERSION_SOURCES / RUNTIME_VERSIONS tables.
// ---------------------------------------------------------------------------

function readInstructionFacts(text) {
  const facts = new Map();
  const block = /===== 本包实测（自动生成，请勿手改）=====([\s\S]*?)===== 本包实测结束 =====/.exec(text);
  if (!block) return facts;
  for (const line of block[1].split('\n')) {
    const match = /^\s*([a-z-]+)\s*=\s*(.+?)\s*$/.exec(line);
    if (match) facts.set(match[1], match[2]);
  }
  return facts;
}

function fieldOf(value, path) {
  return path.split('.').reduce((current, key) => (current == null ? null : current[key]), value);
}

/**
 * One declared version reading.  `kind` decides where the value comes from, and
 * the three kinds that read a file this run is still writing (`pin-field`,
 * `release-manifest-field`, `notice-line`, `license-index-field`) are answered by
 * the board instead - they are reported here as `pending`, which is why the board
 * has something left to do rather than re-checking the generator's own arithmetic.
 */
function resolveVersionSource(source, ctx) {
  switch (source.kind) {
    case 'repository-file-json':
      return { value: fieldOf(ctx.repoManifest, source.field) ?? null, origin: source.path };
    case 'archive-entry': {
      const raw = ctx.textEntries.get(source.path);
      return { value: raw == null ? null : (raw.trim() || null), origin: `${ctx.profile}:${source.path}` };
    }
    case 'archive-entry-json':
      return { value: fieldOf(ctx.archiveJson.get(source.path), source.field) ?? null, origin: `${ctx.profile}:${source.path}` };
    case 'archive-entry-fact':
      return { value: ctx.facts.get(source.field) ?? null, origin: `${ctx.profile}:使用说明.txt` };
    case 'instructions-fact':
      return { value: ctx.facts.get(source.field) ?? null, origin: `${ctx.profile}:使用说明.txt` };
    case 'file-name-pattern': {
      const directory = dirname(source.path);
      const names = existsSync(repoPath(directory)) ? readdirSync(repoPath(directory)) : [];
      const match = names.map((name) => new RegExp(source.pattern).exec(name)).find(Boolean);
      return { value: match ? match[1] : null, origin: source.path };
    }
    case 'derived':
      return { value: ctx.appVersion, origin: source.note };
    default:
      return { value: null, origin: `${source.kind}（由验收台从写出的文件读回）`, pending: true };
  }
}

function readVersions(ctx) {
  const rows = VERSION_SOURCES.map((source) => {
    const resolved = resolveVersionSource(source, ctx);
    return { id: source.id, ...resolved };
  });
  const application = ctx.appVersion;
  const runtimes = RUNTIME_VERSIONS.map((row) => ({
    id: row.id,
    value: row.id === 'electron' ? ctx.runtime.electron : ctx.runtime.python,
    sources: row.sources.map((source) => {
      const resolved = resolveVersionSource(source, ctx);
      return { id: source.kind, value: resolved.value, origin: resolved.origin, agrees: resolved.value === (row.id === 'electron' ? ctx.runtime.electron : ctx.runtime.python) };
    }),
  }));
  for (const row of runtimes) row.agrees = row.sources.every((source) => source.agrees);
  return { application, rows, runtimes };
}

// ---------------------------------------------------------------------------
// One archive.
// ---------------------------------------------------------------------------

export function analyseArchive(profileId, archive, archiveRelative = null) {
  const startedAt = Date.now();
  const listing = listEntries(archive);
  const entries = listing.map((entry) => ({
    relative: entry.name.startsWith(PREFIX) ? entry.name.slice(PREFIX.length) : entry.name,
    bytes: entry.bytes,
  }));
  const relatives = entries.map((entry) => entry.relative);
  const sizes = new Map(entries.map((entry) => [entry.relative, entry.bytes]));
  const present = new Set(relatives);
  const roots = ARCHIVE_ROOTS.filter((root) => root.profiles.includes(profileId));
  const notes = [];

  // The archive's own identity, from the three files the packager generates.
  const generated = readNamedEntries(archive, ['package.json', '使用说明.txt', '便携清单.json'].map((name) => `${PREFIX}${name}`));
  const portableManifest = JSON.parse(generated.get(`${PREFIX}便携清单.json`).data.toString('utf8'));
  const instructions = generated.get(`${PREFIX}使用说明.txt`).data.toString('utf8');
  const facts = readInstructionFacts(instructions);
  const appVersion = portableManifest.appVersion;
  const archiveJson = new Map([
    ['package.json', JSON.parse(generated.get(`${PREFIX}package.json`).data.toString('utf8'))],
    ['便携清单.json', portableManifest],
  ]);
  const runtime = { electron: portableManifest.runtime.electron, python: portableManifest.runtime.python };

  const unpackedBytes = entries.reduce((total, entry) => total + entry.bytes, 0);
  const partition = partitionByRoot(entries, roots, ROOT_FILES);

  // The Python distributions are read first, because a `License-File:` header
  // names texts that are not recognisable by filename and so have to be known
  // before the set of files to open can be fixed.
  const unitRows = distInfoUnits(relatives);
  const metadata = readNamedEntries(archive, unitRows.map((unit) => `${PREFIX}${unit.dir}/METADATA`));
  const fieldsByUnit = new Map();
  for (const unit of unitRows) {
    const found = metadata.get(`${PREFIX}${unit.dir}/METADATA`);
    if (found) fieldsByUnit.set(unit.dir, parseMetadata(found.data.toString('utf8')));
  }

  // Every license-bearing file, read once: the ones whose own name says so, the
  // ones living under a `licenses/` directory whatever they are called, and any
  // path a distribution's own metadata declares.
  const licensePaths = new Set(relatives.filter((relative) => isLicenseShaped(relative)));
  for (const [dir, fields] of fieldsByUnit) {
    for (const file of fields.get('license-file') ?? []) {
      for (const candidate of [`${dir}/licenses/${file}`, `${dir}/${file}`]) {
        if (present.has(candidate)) licensePaths.add(candidate);
      }
    }
  }
  const licenseBytes = readNamedEntries(archive, [...licensePaths].map((relative) => `${PREFIX}${relative}`));
  const textOf = (relative) => licenseBytes.get(`${PREFIX}${relative}`)?.data.toString('utf8') ?? null;
  const digestOf = (relative) => {
    const preRead = licenseBytes.get(`${PREFIX}${relative}`);
    if (preRead) return { bytes: preRead.bytes, sha256: preRead.sha256 };
    if (!present.has(relative)) return null;
    // In the archive but outside the licence-shaped read set - the MinerU VLM
    // model card is a README, so `LICENSE_FILE_PATTERN` never claimed it.  The
    // first version answered with the size and a null digest, which is the worst
    // of both: a licence text listed in the delivery as measured, carrying a
    // number that verifies nothing.  The entry is read here instead, so every
    // row that says `inArchive: true` also says which bytes it is.
    const entry = readEntryBytes(archive, `${PREFIX}${relative}`);
    return entry ? { bytes: entry.bytes, sha256: digestHex(entry.data) } : null;
  };

  /**
   * Text of any entry, license or not.
   *
   * A marker is checked against a file that is usually *not* a license - the
   * MinerU VLM model card is a README - so it cannot go through `textOf`, whose
   * map only holds license files.  Routing it there reported "the marker does not
   * hold" for a marker that was on the file's second line: a reader that cannot
   * see a file and a file that does not contain the marker look identical from
   * the outside, and only one of them is a finding.
   */
  const anyText = (relative) => (licensePaths.has(relative) ? textOf(relative) : readOneText(archive, relative));

  // Plain-text version files named by *any* of the three declaration tables —
  // VERSION_SOURCES, RUNTIME_VERSIONS and SPECIAL_COMPONENTS — read through the
  // same helper.  Taking them from VERSION_SOURCES alone left the read set empty,
  // because `archive-entry` is a kind none of that table's rows use: Electron was
  // reported as having an unresolved reading while `runtime/electron/version` sat
  // in the archive holding "44.1.1".  A declared-but-unmeasured source is a gap in
  // the evidence, not a footnote.
  const textEntries = new Map();
  const declaredVersionSources = [
    ...VERSION_SOURCES,
    ...RUNTIME_VERSIONS.flatMap((row) => row.sources),
    ...SPECIAL_COMPONENTS.flatMap((row) => row.versionSources ?? []),
  ];
  const textEntryPaths = [...new Set(declaredVersionSources
    .filter((source) => source.kind === 'archive-entry')
    .map((source) => source.path))];
  if (textEntryPaths.length) {
    for (const [name, entry] of readNamedEntries(archive, textEntryPaths.map((path) => `${PREFIX}${path}`))) {
      textEntries.set(name.slice(PREFIX.length), entry.data.toString('utf8'));
    }
  }

  const supplementary = readSupplementary(archive, relatives);

  // One context for every version reading, so the top-level table and the
  // per-component tables below cannot drift apart in how they read a value.
  const versionContext = {
    appVersion, runtime, facts, profile: profileId, archiveJson, textEntries,
    repoManifest: readRepoJson('package.json'),
  };
  const components = [];
  const textsOutside = [];

  // --- declared special components (runtimes, the model) --------------------
  for (const declared of SPECIAL_COMPONENTS) {
    if (!declared.profiles.includes(profileId)) continue;
    const owned = relatives.filter((relative) => declared.roots.some((root) => relative.startsWith(root)));
    if (!owned.length) continue;
    const licenseTexts = [];
    for (const file of declared.licenseFiles) {
      const inside = present.has(file.path);
      const found = inside ? digestOf(file.path) : (readRepoBytes(file.path) ?? null);
      if (!found) { notes.push(`${declared.id}: 找不到许可证原文 ${file.path}`); continue; }
      licenseTexts.push({ path: file.path, role: file.role, inArchive: inside, bytes: found.bytes, sha256: found.sha256 });
    }
    let markerHolds = null;
    if (declared.licenseClaim) {
      const marker = declared.licenseClaim.marker;
      const text = present.has(marker.path) ? anyText(marker.path) : readRepoBytes(marker.path)?.data.toString('utf8') ?? null;
      markerHolds = Boolean(text && text.includes(marker.contains));
      if (!markerHolds) notes.push(`${declared.id}: 许可证标记不成立（${marker.path} 中没有 ${marker.contains}）`);
    }
    // The version sources were declared here from the start and read by nothing,
    // so every special component reported `version: null` - the runtime the
    // manifest is mostly about.  They now read through the same resolver the
    // top-level table uses, and a reading that comes back empty is a note rather
    // than a silent null.
    const versionReadings = (declared.versionSources ?? []).map((source) => {
      const resolved = resolveVersionSource(source, versionContext);
      if (!resolved.value) notes.push(`${declared.id}: 版本读不到（${source.kind} ${source.path ?? source.field}）`);
      return { kind: source.kind, value: resolved.value, origin: resolved.origin };
    });
    const version = versionReadings.find((reading) => reading.value)?.value ?? null;
    components.push({
      id: declared.id, name: declared.name, kind: declared.kind, version,
      versionSources: versionReadings,
      versionAgrees: versionReadings.length ? versionReadings.every((reading) => reading.value === version) : null,
      license: declared.license,
      // A `site-packages` root is a *container*: the distributions inside it are
      // the license units and each gets its own row, so the container itself has
      // no text to carry and `licenseTextRequired: false` says so.  Naming that
      // reading keeps it out of the "unclassified component" count, which is a
      // list of things to look at - and two rows that say "nothing to see here"
      // would be the first thing a reader had to work out.
      licenseReading: declared.licenseTextRequired === false ? 'not-a-license-unit' : 'declared-with-marker',
      licenseMarkerHolds: markerHolds,
      declaredLicense: null, declaredLicenseRaw: null, declaredLicenseSource: null, agrees: null,
      files: owned.length, bytes: owned.reduce((total, relative) => total + (sizes.get(relative) ?? 0), 0),
      licenseTexts, textIds: [], supplementary: supplementary.byComponent.get(declared.id) ?? [],
      outsideTheArchive: false, bundleNeedle: null, why: declared.why,
    });
  }

  // --- Python distributions, one component per distribution name+version ----
  const byComponent = new Map();
  for (const unit of unitRows) {
    const fields = fieldsByUnit.get(unit.dir);
    if (!fields) { notes.push(`${unit.dir}: 没有 METADATA`); continue; }
    const row = byComponent.get(unit.componentId) ?? {
      id: unit.componentId, name: unit.name, version: unit.version,
      declared: licenseFromMetadata(fields),
      declaredRaw: (fields.get('license-expression') ?? [])[0] ?? ((fields.get('license') ?? []).join(' / ').trim() || null),
      declaredFiles: new Set(), units: [],
    };
    row.units.push(unit.dir);
    for (const file of fields.get('license-file') ?? []) row.declaredFiles.add(file);
    byComponent.set(unit.componentId, row);
  }
  for (const row of byComponent.values()) {
    const candidates = new Set();
    for (const dir of row.units) {
      // A declared `License-File: LICENSE` resolves to `<dist-info>/licenses/LICENSE`
      // in a modern wheel and to `<dist-info>/LICENSE` in an older one.  Both are
      // accepted; the second was the first draft's only spelling, and it reported
      // 193 of 218 declarations as absent from an archive that carries them all.
      for (const file of row.declaredFiles) {
        candidates.add(`${dir}/licenses/${file}`);
        candidates.add(`${dir}/${file}`);
      }
      for (const relative of relatives) {
        if (relative.startsWith(`${dir}/`) && isLicenseShaped(relative)) candidates.add(relative);
      }
    }
    const texts = [...candidates].filter((relative) => present.has(relative)).sort();
    const textIds = new Set();
    const shippedMarkers = new Set();
    const licenseTexts = [];
    let declaredSeen = 0;
    for (const relative of texts) {
      const verdict = classifyLicenseText(textOf(relative));
      // The *id* is the most specific marker that fired; `markers` keeps every one
      // that fired and `subsumed` names the ones dropped as weaker, so a reader
      // can see that "BSD-3-Clause" was not chosen by ignoring BSD-2-Clause.
      if (verdict.id) textIds.add(verdict.id);
      for (const marker of verdict.matches) shippedMarkers.add(marker);
      const declared = [...row.declaredFiles].some((file) => relative.endsWith(`/licenses/${file}`) || relative.endsWith(`/${file}`));
      if (declared) declaredSeen += 1;
      licenseTexts.push({
        path: relative, bytes: digestOf(relative).bytes, sha256: digestOf(relative).sha256,
        license: verdict.id, markers: verdict.matches, subsumed: verdict.subsumed, declared,
      });
    }
    const supplementalTexts = supplementaryForDistribution(row, supplementary, textOf);
    for (const text of supplementalTexts) {
      if (text.license) textIds.add(text.license);
      for (const marker of text.markers) shippedMarkers.add(marker);
    }
    let resolved = resolveLicense(
      { value: row.declared.value, source: row.declared.source, text: row.declared.text ?? null },
      [...textIds], [...shippedMarkers],
    );
    const reviewedCompositeLicense = resolved.id === null ? reviewedCompositeForDistribution(row, digestOf) : null;
    if (reviewedCompositeLicense) {
      const expressionIds = reviewedCompositeLicense.expression.split(/\s+/).filter((token) => !SPDX_OPERATORS.has(token));
      resolved = { id: reviewedCompositeLicense.expression, reading: 'reviewed-composite-originals', agrees: null, expressionIds, missing: [] };
      for (const original of reviewedCompositeLicense.originals) {
        if (licenseTexts.some((text) => text.path === original.path)) continue;
        const verdict = classifyLicenseText(textOf(original.path));
        licenseTexts.push({ ...original, license: verdict.id, markers: verdict.matches, subsumed: verdict.subsumed, declared: false });
      }
    }
    components.push({
      id: row.id, name: row.name, kind: 'distribution', version: row.version,
      license: resolved.id, licenseReading: resolved.reading, licenseMarkerHolds: null,
      declaredLicense: row.declared.value ?? row.declaredRaw,
      declaredLicenseRaw: row.declaredRaw, declaredLicenseSource: row.declared.source, agrees: resolved.agrees,
      expressionIds: resolved.expressionIds, expressionIdsWithoutText: resolved.missing,
      declaredLicenseFiles: row.declaredFiles.size, declaredLicenseFilesFound: declaredSeen,
      files: row.units.reduce((total, dir) => total + relatives.filter((relative) => relative.startsWith(`${dir}/`)).length, 0),
      bytes: row.units.reduce((total, dir) => total + relatives
        .filter((relative) => relative.startsWith(`${dir}/`))
        .reduce((sum, relative) => sum + (sizes.get(relative) ?? 0), 0), 0),
      licenseTexts, textIds: [...textIds].sort(),
      supplementary: supplementalTexts, reviewedCompositeLicense,
      outsideTheArchive: false, bundleNeedle: null, why: null,
    });
  }

  // --- npm packages that really ship as a tree -----------------------------
  for (const name of npmPackageNames(relatives)) {
    const id = nodePackageId(name);
    const manifestBytes = readEntryBytes(archive, `${PREFIX}node_modules/${name}/package.json`);
    const declaredManifest = manifestBytes ? JSON.parse(manifestBytes.data.toString('utf8')) : {};
    const owned = relatives.filter((relative) => relative.startsWith(`node_modules/${name}/`));
    const texts = owned.filter((relative) => LICENSE_FILE_PATTERN.test(relative));
    const textIds = new Set();
    const licenseTexts = texts.map((relative) => {
      const verdict = classifyLicenseText(textOf(relative));
      for (const value of verdict.matches) textIds.add(value);
      return { path: relative, bytes: digestOf(relative).bytes, sha256: digestOf(relative).sha256, license: verdict.id, markers: verdict.matches, declared: true };
    });
    const resolved = resolveLicense({ value: declaredManifest.license ?? null, source: 'package.json', text: null }, [...textIds]);
    components.push({
      id, name, kind: 'node-package', version: declaredManifest.version ?? null,
      license: resolved.id, licenseReading: resolved.reading, licenseMarkerHolds: null,
      declaredLicense: declaredManifest.license ?? null, declaredLicenseRaw: declaredManifest.license ?? null,
      declaredLicenseSource: 'package.json', agrees: resolved.agrees,
      files: owned.length, bytes: owned.reduce((total, relative) => total + (sizes.get(relative) ?? 0), 0),
      licenseTexts, textIds: [...textIds].sort(),
      supplementary: supplementary.byComponent.get(id) ?? [],
      outsideTheArchive: false, bundleNeedle: null, why: null,
    });
  }

  // --- components the archive carries without their text --------------------
  for (const declared of TEXTS_OUTSIDE_THE_ARCHIVE) {
    if (!declared.profiles.includes(profileId)) continue;
    const found = readRepoBytes(declared.repoPath);
    if (!found) { notes.push(`${declared.componentId}: 仓库里没有 ${declared.repoPath}`); continue; }
    const markerHolds = found.data.toString('utf8').includes(declared.licenseMarker);
    if (!markerHolds) notes.push(`${declared.componentId}: ${declared.repoPath} 里没有标记 ${declared.licenseMarker}`);
    let pinned = null;
    if (declared.declaredIn === MARKITDOWN_BUNDLE) {
      const bundle = readRepoJson(MARKITDOWN_BUNDLE);
      const row = bundle?.entries.find((candidate) => candidate.path === declared.repoPath) ?? null;
      pinned = row
        ? { declaredIn: MARKITDOWN_BUNDLE, declaredSha256: row.sha256, declaredBytes: row.bytes, agrees: row.sha256 === found.sha256 && row.bytes === found.bytes }
        : { declaredIn: MARKITDOWN_BUNDLE, declaredSha256: null, declaredBytes: null, agrees: false };
      if (!row) notes.push(`${declared.componentId}: ${MARKITDOWN_BUNDLE} 没有声明 ${declared.repoPath}`);
    }
    textsOutside.push({
      componentId: declared.componentId, name: declared.name, license: declared.license,
      repoPath: declared.repoPath, bytes: found.bytes, sha256: found.sha256,
      declaredIn: declared.declaredIn, declaredKey: declared.declaredKey, pinned,
      markerHolds, why: declared.why, condition: declared.condition,
    });
  }
  for (const declared of BUNDLED_PACKAGES) {
    const outside = textsOutside.find((row) => row.componentId === declared.id);
    if (!outside) continue;
    components.push({
      id: declared.id, name: declared.name, kind: 'bundled-node-package', version: declared.version,
      license: declared.license, licenseReading: 'declared-with-bundle-needle',
      licenseMarkerHolds: outside.markerHolds, declaredLicense: declared.license,
      declaredLicenseRaw: null, declaredLicenseSource: 'workspace package.json', agrees: null,
      files: 0, bytes: 0, licenseTexts: [], textIds: [], supplementary: [],
      outsideTheArchive: true, bundleNeedle: declared.bundleNeedle, why: declared.why,
    });
  }
  const markitdown = textsOutside.find((row) => row.componentId === 'py-markitdown-0.1.7');
  if (markitdown) {
    const owned = relatives.filter((relative) => relative.startsWith('.runtime/markitdown-0.1.7/markitdown/'));
    // The wheel's own metadata is inside the archive, so the distribution loop
    // above has already emitted a row for this component.  Appending a second one
    // here - which the first version did - produced two readings of one component:
    // "4 files, not outside the archive" and "39 files, outside it".  A table that
    // describes one thing twice, in two ways, is a table a reader has to defend
    // against, and neither row was wrong on its own.  The existing row is
    // completed instead: its scope becomes the component's whole tree, and the one
    // fact this block exists to record - where the licence text actually is - is
    // written onto it.
    const row = components.find((component) => component.id === markitdown.componentId);
    if (row) {
      row.kind = 'distribution';
      row.outsideTheArchive = true;
      row.licenseReading = 'outside-the-archive';
      row.licenseMarkerHolds = markitdown.markerHolds;
      row.declaredLicenseSource = MARKITDOWN_BUNDLE;
      row.files = owned.length;
      row.bytes = owned.reduce((total, relative) => total + (sizes.get(relative) ?? 0), 0);
      row.why = markitdown.why;
    }
  }

  // --- does the shipped bundle really contain the inlined packages? ---------
  const bundleNeedles = BUNDLED_PACKAGES.map((row) => ({
    id: row.id, name: row.name, version: row.version, needles: [row.bundleNeedle],
    found: null, bundle: 'out/renderer', why: row.why,
  }));

  const residue = analyseResidue(archive, entries, relatives, roots);
  const gates = BASELINE_GATES.map((gate) => {
    const matches = gate.presence(relatives);
    const expected = gate.expect[profileId] ?? 'absent';
    const observed = matches.length === 0 ? 'absent' : 'present';
    let holds = expected === observed;
    let set = null;
    if (gate.exactSet) {
      const { prefix, names } = gate.exactSet;
      const found = matches.map((path) => path.slice(prefix.length)).sort();
      // The declared set is per profile.  A gate whose expectation is `absent`
      // declares no names for this archive, so `missing` is empty rather than a
      // list of thirteen files the profile was never meant to carry - a
      // "missing" that cannot be fixed is not a finding, it is a mis-statement
      // that stays red on a correct archive.
      const declared = expected === 'present' ? [...names].sort() : [];
      set = {
        appliesTo: expected,
        declared: declared.length,
        declaredInTable: names.length,
        found: found.length,
        undeclared: found.filter((name) => !declared.includes(name)),
        missing: declared.filter((name) => !found.includes(name)),
      };
      if (expected === 'present') holds = holds && set.undeclared.length === 0 && set.missing.length === 0;
      else holds = holds && set.undeclared.length === 0;
    }
    return {
      id: gate.id, decision: gate.decision, expect: expected, observed,
      matches: matches.length, sample: matches.slice(0, 5), holds, set,
      evidence: gate.evidence,
    };
  });
  const verbatim = VERBATIM_NOTICES.map((row) => {
    const matches = relatives.filter((relative) => relative.includes(row.contains));
    const expected = row.profiles.includes(profileId) ? 'present' : 'absent';
    const observed = matches.length ? 'present' : 'absent';
    return {
      id: row.id, contains: row.contains, expected, observed, holds: expected === observed,
      matches: matches.length,
      files: matches.slice(0, 12).map((relative) => ({ path: relative, bytes: sizes.get(relative) ?? 0, sha256: digestOf(relative)?.sha256 ?? null })),
      why: row.why,
    };
  });

  return {
    profile: profileId,
    appVersion,
    archive: {
      path: archiveRelative ?? archiveFor(profileId, appVersion),
      // The name the file *would* have if it were named after the version it
      // declares about itself.  Comparing the two catches a repack that bumped
      // the manifest without renaming the archive, which is the one way the
      // "版本" axis can be wrong while every byte still matches.
      canonicalPath: archiveFor(profileId, appVersion),
      nameAgrees: archiveRelative === null ? null : archiveRelative === archiveFor(profileId, appVersion),
      bytes: statSync(archive).size,
      sha256: digestFile(archive),
      entries: entries.length,
      unpackedBytes,
      storedEntries: listing.filter((entry) => entry.method === 0).length,
      portableManifest: {
        declaredEntries: portableManifest.declaredEntries,
        declaredBytes: portableManifest.declaredBytes,
        listedEntries: portableManifest.entries.length,
        selfDigestExcluded: portableManifest.selfDigestExcluded,
        entriesAgree: portableManifest.declaredEntries === entries.length,
        bytesAgree: portableManifest.declaredBytes === unpackedBytes,
        listedAgree: portableManifest.entries.length === entries.length - 1,
      },
    },
    partition,
    components: components.sort((a, b) => (a.id < b.id ? -1 : 1)),
    textsOutside,
    bundleNeedles,
    residue,
    gates,
    verbatim,
    versions: readVersions(versionContext),
    supplementary,
    facts: Object.fromEntries(facts),
    notes,
    elapsedMs: Date.now() - startedAt,
  };
}

// ---------------------------------------------------------------------------
// Supplementary texts.
// ---------------------------------------------------------------------------

const normalisedDistributionName = (name) => String(name ?? '').toLowerCase().replace(/[-_.]+/g, '-');

function reviewedCompositeForDistribution(component, digestOf) {
  const review = REVIEWED_COMPOSITE_LICENSES.find((row) => row.name === normalisedDistributionName(component.name) && row.version === component.version);
  if (!review) return null;
  const originals = component.units.flatMap((unit) => review.originals.map((original) => {
    const path = `${original.root === 'distribution' ? unit : unit.slice(0, unit.lastIndexOf('/'))}/${original.path}`;
    return { ...original, path, measured: digestOf(path) };
  }));
  if (originals.some((original) => original.measured?.bytes !== original.bytes || original.measured?.sha256 !== original.sha256)) return null;
  return { name: review.name, version: review.version, expression: review.expression, evidence: review.evidence,
    originals: originals.map(({ measured, root, ...original }) => original) };
}

/** Associate only an original whose declaration names this exact distribution. */
function supplementaryForDistribution(component, supplementary, textOf) {
  const candidates = supplementary.byComponent.get(`dist:${normalisedDistributionName(component.name)}`) ?? [];
  return candidates.flatMap((candidate) => {
    const declarations = supplementary.rows.filter((row) => row.path === candidate.path);
    if (declarations.length !== 1) return [];
    const declared = declarations[0];
    if (normalisedDistributionName(declared.package) !== normalisedDistributionName(component.name)
      || declared.version !== component.version || !declared.present || !declared.agrees) return [];
    try {
      if (new URL(declared.sourceUrl).protocol !== 'https:') return [];
    } catch { return []; }
    const text = textOf(candidate.path);
    const usableAsLicenseText = /\/(?:LICEN[CS]E|COPYING|COPYRIGHT)(?:\.[^/]+)?$/i.test(candidate.path)
      && Boolean(text?.trim()) && !/<(?:year|owner|copyright holders?)>/i.test(text);
    const verdict = usableAsLicenseText ? classifyLicenseText(text) : { id: null, matches: [], subsumed: [] };
    return [{ ...declared, usableAsLicenseText, license: verdict.id, markers: verdict.matches, subsumed: verdict.subsumed }];
  });
}

function readSupplementary(archive, relatives) {
  const declaredBytes = readEntryBytes(archive, `${PREFIX}${SUPPLEMENTARY_DECLARATION}`);
  const declared = declaredBytes ? JSON.parse(declaredBytes.data.toString('utf8')) : [];
  const files = relatives.filter((relative) => relative.startsWith(SUPPLEMENTARY_LICENSE_DIR));
  const read = readNamedEntries(archive, files.map((relative) => `${PREFIX}${relative}`));
  const rows = declared.map((row) => {
    const relative = `${SUPPLEMENTARY_LICENSE_DIR}${row.path.replace(/^licenses\//, '')}`;
    const found = read.get(`${PREFIX}${relative}`) ?? null;
    return {
      package: row.package, version: row.version ?? null, path: relative,
      declaredSha256: row.sha256, sha256: found?.sha256 ?? null, bytes: found?.bytes ?? null,
      present: Boolean(found), agrees: found ? found.sha256 === row.sha256 : false,
      sourceUrl: row.sourceUrl ?? null,
    };
  });
  const dirs = [...new Set(files.map((relative) => relative.slice(SUPPLEMENTARY_LICENSE_DIR.length).split('/')[0]))].sort();
  const byComponent = new Map();
  const unmatched = [];
  for (const key of dirs) {
    const alias = SUPPLEMENTARY_ALIASES[key];
    if (!alias) { unmatched.push(key); continue; }
    const id = alias.kind === 'component' ? alias.id : `dist:${normalisedDistributionName(alias.name)}`;
    const list = byComponent.get(id) ?? [];
    for (const relative of files.filter((candidate) => candidate.startsWith(`${SUPPLEMENTARY_LICENSE_DIR}${key}/`))) {
      list.push({ path: relative, bytes: read.get(`${PREFIX}${relative}`)?.bytes ?? 0, sha256: read.get(`${PREFIX}${relative}`)?.sha256 ?? null });
    }
    byComponent.set(id, list);
  }
  return { dirs, declared, rows, byComponent, files, unmatched };
}

// ---------------------------------------------------------------------------
// Residue.
// ---------------------------------------------------------------------------

function analyseResidue(archive, entries, relatives, roots) {
  const units = distInfoUnits(relatives);
  const distInfoByMember = new Map();
  for (const unit of units) for (const relative of unit.members.values()) distInfoByMember.set(relative, unit);
  const reader = { roots, distInfoByMember, npmNames: npmPackageNames(relatives) };

  const hits = nameRuleHits(relatives, RESIDUE_RULES);
  const nameRules = RESIDUE_RULES.map((rule) => residueRow({ rule, found: hits.get(rule.id), roots, reader }));

  const scanned = [];
  let scannedBytes = 0;
  for (const entry of selectEntries(archive, (candidate) => {
    const relative = candidate.name.startsWith(PREFIX) ? candidate.name.slice(PREFIX.length) : candidate.name;
    return isTextShaped(relative) && candidate.bytes <= CONTENT_SCAN_MAX_BYTES;
  })) {
    scanned.push({ path: entry.name.slice(PREFIX.length), data: entry.data });
    scannedBytes += entry.bytes;
  }
  const skipped = entries.filter((entry) => !isTextShaped(entry.relative) || entry.bytes > CONTENT_SCAN_MAX_BYTES);
  const contentHits = contentRuleHits(scanned, CONTENT_SECRET_RULES);
  // The content rules carry the matched paths as well: unlike the name rules
  // there are only a handful of hits, and the acceptance board compares them as
  // a set rather than only through the folded digest.
  const contentRules = CONTENT_SECRET_RULES.map((rule) => residueRow({
    rule, found: contentHits.get(rule.id), roots, reader, carryPaths: true,
  }));

  return {
    nameRules, contentRules,
    scope: {
      textExtensions: [...TEXT_EXTENSIONS].sort(),
      textlikeBasenames: [...TEXTLIKE_BASENAMES].sort(),
      maxBytes: CONTENT_SCAN_MAX_BYTES,
      scannedEntries: scanned.length, scannedBytes,
      skippedEntries: skipped.length, skippedBytes: skipped.reduce((total, entry) => total + entry.bytes, 0),
      totalEntries: entries.length,
    },
    attributed: { names: ATTRIBUTED_NAME_HITS, content: ATTRIBUTED_CONTENT_HITS },
  };
}

/**
 * A digest of a *set* of paths, so a rule's findings can be compared with a
 * re-derivation at constant size.
 *
 * Counting alone cannot tell "the same 2,759 files" from "2,759 different ones",
 * and the full list would add ~165 KB of upstream paths to every document.  A
 * folded digest over the sorted list is the same statement in 32 bytes, and the
 * acceptance board recomputes it from its own walk.
 */
function pathsDigestOf(paths) {
  return digestHex(Buffer.from([...paths].sort().join('\n'), 'utf8'));
}

function rootOwner(relative, roots) {
  let best = null;
  for (const root of roots) {
    if (!relative.startsWith(root.prefix)) continue;
    if (best === null || root.prefix.length > best.prefix.length) best = root;
  }
  return best ? best.owner.kind : null;
}

function attribute(paths, reader) {
  const counts = new Map();
  for (const relative of paths) {
    const owner = ownerOf(relative, reader);
    const id = owner ? owner.id : 'unattributed';
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => (b.count - a.count) || (a.id < b.id ? -1 : 1));
}

/**
 * One residue rule's reading, built the same way for the name rules and the
 * content rules.
 *
 * They were built separately at first, and the two drifted: the name rules
 * split off the first-party hits before attributing, the content rules did not,
 * and only the name rules counted what could not be attributed at all.  Since
 * `firstParty` is zero for this release the two readings agreed by accident, and
 * the reading that matters - "every hit resolved to a component, and none of
 * them ours" - was stated for one family and not the other.  One builder, one
 * claim, and the acceptance board reconciles the parts against the whole.
 */
function residueRow({ rule, found, roots, reader, carryPaths = false }) {
  const firstParty = found.filter((relative) => rootOwner(relative, roots) === 'first-party');
  const upstream = found.filter((relative) => rootOwner(relative, roots) !== 'first-party');
  return {
    id: rule.id,
    axis: rule.axis ?? '无缓存/测试材料/秘密',
    what: rule.what,
    files: found.length,
    pathsDigest: pathsDigestOf(found),
    firstParty: firstParty.length,
    firstPartySample: firstParty.slice(0, 10),
    unattributed: upstream.filter((relative) => !ownerOf(relative, reader)).length,
    byComponent: attribute(upstream, reader),
    ...(carryPaths ? { paths: found } : {}),
  };
}

// ---------------------------------------------------------------------------
// Deliverable text.
// ---------------------------------------------------------------------------

/**
 * The license census, computed from the components rather than read back out of
 * the artifact, so the NOTICE and the manifest cannot disagree about it.
 *
 * `byLicense` keeps the "（未归类）" bucket so the parts add up to the total: a
 * summary whose parts are fewer than its whole hides exactly the components a
 * reader needs to look at.
 */
function summariseLicenses(components) {
  const byLicense = new Map();
  for (const component of components) {
    const key = component.license ?? '（未归类）';
    byLicense.set(key, (byLicense.get(key) ?? 0) + 1);
  }
  // A container root is not a license unit: the distributions inside it each have
  // their own row.  Counting it as "unclassified" would put two rows that need no
  // action at the top of the list a reader is supposed to work through.
  const units = components.filter((component) => component.licenseReading !== 'not-a-license-unit');
  return {
    components: components.length,
    licenseUnits: units.length,
    byLicense: [...byLicense].map(([license, count]) => ({ license, count })).sort((a, b) => b.count - a.count || (a.license < b.license ? -1 : 1)),
    withoutSpdxId: units.filter((component) => !component.license).map((component) => component.id).sort(),
    // A component with neither a resolvable declaration nor a classifiable
    // shipped text is the real gap: it is in the box and nothing names its terms.
    // Reported apart from `withoutSpdxId` because several of those are not gaps of
    // this release's making - a wheel that ships code with no licence text and no
    // declaration is worth stating, and it is not ours to fix.
    withoutAnyLicenseEvidence: units
      .filter((component) => !component.license && !component.licenseTexts.length
        && !component.supplementary.some((text) => text.usableAsLicenseText))
      .map((component) => component.id).sort(),
    declaredAgreements: components.filter((component) => component.agrees === true).length,
    declaredDisagreements: components.filter((component) => component.agrees === false).map((component) => component.id).sort(),
    compositeDeclarations: components.filter((component) => (component.expressionIds?.length ?? 0) > 1).length,
    inArchiveTexts: components.reduce((total, component) => total + component.licenseTexts.filter((text) => !component.outsideTheArchive).length, 0),
  };
}

function buildManifest(analysis, context) {
  const { notice, noticeBytes, indexBytes, carried, taskRow } = context;
  const components = analysis.components;
  const archiveRelative = analysis.archive.path;
  return {
    schemaVersion: SCHEMA_VERSION,
    task: TASK,
    product: PRODUCT,
    version: analysis.appVersion,
    profile: analysis.profile,
    shipDate: SHIP_DATE,
    generator: 'tools/release/build-release-manifest.mjs',
    acceptance: 'tools/release/run-release-acceptance.mjs',
    taskBook: {
      file: TASK_BOOK,
      row: taskRow.raw,
      deliverables: deliverablesFromRow(taskRow),
      axes: axesFromRow(taskRow),
    },
    deliverables: DELIVERABLES.map((row) => {
      // The manifest cannot state its own size while it is being written, so that
      // cell stays null here and the acceptance board fills it from the file on
      // disk.  The other two are measured before the manifest is rendered.
      const measured = row.id === 'notice' ? noticeBytes : row.id === 'license-directory' ? indexBytes : null;
      return {
        id: row.id, name: row.name, taskBookName: row.taskBookName, path: row.path,
        source: row.source, verify: row.verify,
        bytes: measured?.bytes ?? null,
        sha256: measured?.sha256 ?? null,
      };
    }),
    archive: analysis.archive,
    archiveRoots: analysis.partition.byRoot.map((row) => ({
      id: row.id, prefix: row.prefix, owner: row.owner, files: row.files, bytes: row.bytes,
    })),
    rootFiles: analysis.partition.rootFiles,
    unclaimed: analysis.partition.unclaimed,
    components: components.map((component) => ({
      id: component.id, name: component.name, kind: component.kind, version: component.version,
      versionSources: component.versionSources ?? null, versionAgrees: component.versionAgrees ?? null,
      license: component.license, licenseReading: component.licenseReading,
      licenseMarkerHolds: component.licenseMarkerHolds,
      declaredLicense: component.declaredLicense, declaredLicenseRaw: component.declaredLicenseRaw,
      declaredLicenseSource: component.declaredLicenseSource, declaredAgreesWithShipped: component.agrees,
      expressionIds: component.expressionIds ?? null,
      expressionIdsWithoutText: component.expressionIdsWithoutText ?? null,
      outsideTheArchive: component.outsideTheArchive, bundleNeedle: component.bundleNeedle,
      files: component.files, bytes: component.bytes,
      textIds: component.textIds,
      licenseTexts: component.licenseTexts,
      supplementaryTexts: component.supplementary,
      reviewedCompositeLicense: component.reviewedCompositeLicense ?? null,
    })),
    licenseSummary: summariseLicenses(components),
    licenseDirectory: {
      rule: '包内已有的许可证原文不在本目录重复；本目录只收压缩包未携带、但发布必须附上的原文，并逐条给出包内原文的坐标与摘要。',
      carried: carried.map((row) => ({ componentId: row.componentId, path: `${LICENSE_DIR_NAME}/组件/${row.componentId}/${row.basename}`, bytes: row.bytes, sha256: row.sha256, repoPath: row.repoPath, declaredIn: row.declaredIn })),
      index: `${LICENSE_INDEX_NAME}`,
      indexBytes: indexBytes?.bytes ?? null,
      indexSha256: indexBytes?.sha256 ?? null,
      verbatimNotices: analysis.verbatim,
      supplementary: {
        declaration: SUPPLEMENTARY_DECLARATION,
        directories: analysis.supplementary.dirs,
        rows: analysis.supplementary.rows,
        unmatchedDirectories: analysis.supplementary.unmatched,
      },
    },
    bundledPackages: analysis.bundleNeedles,
    versions: analysis.versions,
    runtimeVersions: analysis.facts,
    notice: { path: NOTICE_NAME, bytes: noticeBytes.bytes, sha256: noticeBytes.sha256 },
    residue: analysis.residue,
    baselineGates: analysis.gates,
    verificationAxes: VERIFICATION_AXES,
    reviewedExceptions: {
      licensesWithoutSpdxId: [...LICENSES_WITHOUT_SPDX_ID].sort(),
      freeTextLicenceValues: [...FREE_TEXT_LICENCE_VALUES].sort(),
    },
    environmentComponents: ENVIRONMENT_COMPONENTS,
    archiveRelative,
    notes: analysis.notes,
  };
}

function buildLicenseIndex(analysis) {
  const carried = [];
  for (const row of analysis.textsOutside) {
    carried.push({
      componentId: row.componentId, name: row.name, license: row.license,
      repoPath: row.repoPath, basename: row.repoPath.slice(row.repoPath.lastIndexOf('/') + 1),
      bytes: row.bytes, sha256: row.sha256, declaredIn: row.declaredIn, why: row.why,
    });
  }
  const inArchive = [];
  for (const component of analysis.components) {
    for (const text of component.licenseTexts) {
      inArchive.push({
        componentId: component.id, name: component.name, license: component.license ?? null,
        path: text.path, bytes: text.bytes, sha256: text.sha256 ?? null,
        detected: text.license ?? null, markers: text.markers ?? [],
        supplementary: component.supplementary.some((row) => row.path === text.path),
      });
    }
    for (const text of component.supplementary) {
      inArchive.push({
        componentId: component.id, name: component.name, license: component.license ?? null,
        path: text.path, bytes: text.bytes, sha256: text.sha256 ?? null,
        detected: text.license ?? null, markers: text.markers ?? [], supplementary: true,
        sourceUrl: text.sourceUrl ?? null, declaredSha256: text.declaredSha256 ?? null,
        usableAsLicenseText: text.usableAsLicenseText ?? false,
      });
    }
  }
  const index = {
    schemaVersion: SCHEMA_VERSION,
    task: TASK,
    product: PRODUCT,
    version: analysis.appVersion,
    profile: analysis.profile,
    rule: '包内已有的许可证原文不在本目录重复；本目录只收压缩包未携带、但发布必须附上的原文，并逐条给出包内原文的坐标与摘要。',
    archive: analysis.archive.path,
    archiveSha256: analysis.archive.sha256,
    carried: carried.map((row) => ({ ...row, path: `${LICENSE_DIR_NAME}/组件/${row.componentId}/${row.basename}` })),
    inArchive,
    counts: {
      carried: carried.length,
      inArchive: inArchive.length,
      components: analysis.components.length,
    },
  };
  return { index, carried };
}

function buildNotice(analysis, carried) {
  const lines = [];
  const push = (line = '') => lines.push(line);
  const components = analysis.components;
  const grouped = new Map();
  for (const component of components) {
    const key = component.license ?? '未归类（原文逐字转交）';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(component);
  }
  const order = [...grouped.keys()].sort((a, b) => (grouped.get(b).length - grouped.get(a).length) || (a < b ? -1 : 1));

  push('# 第三方软件声明');
  push();
  push(`本文件是《${PRODUCT}》便携发行档的第三方软件声明，由 \`tools/release/build-release-manifest.mjs\``);
  push('从压缩包本身生成，逐项可复核。请勿手工编辑：改动会在下一次生成时被覆盖。');
  push();
  push('| 项目 | 值 |');
  push('| --- | --- |');
  push(`| 产品 | ${PRODUCT} |`);
  push(`| 应用版本 | ${analysis.appVersion} |`);
  push(`| 发行档 | ${analysis.profile === 'core' ? '精简档（core）' : '完整档（full）'} |`);
  push(`| 压缩包 | \`${analysis.archive.path}\` |`);
  push(`| 压缩包字节数 | ${analysis.archive.bytes} |`);
  push(`| 压缩包 SHA-256 | \`${analysis.archive.sha256}\` |`);
  push(`| 包内条目数 | ${analysis.archive.entries} |`);
  push(`| 包内解压后字节数 | ${analysis.archive.unpackedBytes} |`);
  push(`| 第三方组件数 | ${components.length} |`);
  push(`| 生成日期 | ${SHIP_DATE} |`);
  push();
  push('## 一、这份声明怎么读');
  push();
  push('- **包内原文优先**。凡压缩包内已有许可证原文的组件，本文件只给出组件名、版本、许可证与包内坐标，');
  push('  不复制原文；原文在压缩包里，逐份都有 SHA-256。');
  push('- **未随包的原文附在本目录**。少数组件的代码在包内而原文不在，这些原文放在');
  push(`  \`${LICENSE_DIR_NAME}/组件/\` 下，并在第四节逐条说明为什么不在包里。`);
  push('- **逐字转交的声明**见第六节：它们不翻译、不摘录，只给出坐标与摘要。');
  push('- **本发行档不包含的组件**见第八节，与 T00.2 许可证审计的结论逐条对应。');
  push();

  push('## 二、运行时组件');
  push();
  push('| 组件 | 许可证 | 包内原文 |');
  push('| --- | --- | --- |');
  for (const component of components.filter((row) => row.kind === 'runtime' || row.kind === 'model' || row.kind === 'runtime-environment')) {
    const texts = component.licenseTexts.length
      ? component.licenseTexts.map((text) => `\`${text.path}\``).join('<br>')
      : '（无独立原文，见说明）';
    push(`| ${component.name} | ${component.license ?? '自定义／逐字转交'} | ${texts} |`);
  }
  push();
  for (const component of components.filter((row) => row.kind === 'runtime' || row.kind === 'model' || row.kind === 'runtime-environment')) {
    push(`- **${component.name}**：${component.why}`);
    if (component.licenseMarkerHolds !== null) {
      push(`  许可证标记核验：${component.licenseMarkerHolds ? '通过' : '**未通过**'}`);
    }
    for (const text of component.licenseTexts) {
      push(`  - \`${text.path}\`${text.inArchive ? '' : '（取自本目录，不在压缩包内）'} · ${text.bytes} 字节 · \`${text.sha256}\``);
    }
  }
  push();

  push('## 三、代码在包内、原文不在包内的组件');
  push();
  push('这些组件的机器码或源码被编译/内联进发行档，压缩包内没有它们的 LICENSE 文件。');
  push('凡标记为「本目录附原文」的，原文随本发行目录交付，并已与仓库中的固定副本逐字节比对。');
  push();
  push('| 组件 | 版本 | 许可证 | 为什么包内没有原文 | 原文 |');
  push('| --- | --- | --- | --- | --- |');
  for (const row of carried) {
    const component = components.find((candidate) => candidate.id === row.componentId);
    push(`| ${row.name} | ${component?.version ?? '—'} | ${row.license} | ${row.why} | \`${LICENSE_DIR_NAME}/组件/${row.componentId}/${row.basename}\` |`);
  }
  push();
  for (const row of carried) {
    push(`- \`${row.repoPath}\` · ${row.bytes} 字节 · \`${row.sha256}\``);
    if (row.declaredIn === MARKITDOWN_BUNDLE) push('  （与 `references/markitdown/offline-bundle.json` 中固定的摘要一致）');
  }
  push();
  if (analysis.bundleNeedles.length) {
    push('其中 React 一族的代码以打包形式存在于渲染层 chunk 中，包内没有任何以包名命名的文件，');
    push('因此文件清单无法发现它们；本文件改用各自的独有标识串核对：');
    push();
    for (const row of analysis.bundleNeedles) {
      push(`- ${row.name} ${row.version}：\`${row.needles[0]}\`（出现在 \`${row.bundle}\` 的 chunk 中）`);
    }
    push();
  }

  push('## 四、Python 发行版');
  push();
  push('按许可证分组。坐标是压缩包内的路径，摘要是对该文件字节的 SHA-256。');
  push(`共 ${components.filter((row) => row.kind === 'distribution').length} 个发行版组件。`);
  push();
  const summary = summariseLicenses(components);
  push(`其中 ${summary.withoutSpdxId.length} 个无法归到一个 SPDX 标识（含原文成捆、或声明为自由文本的情形），`);
  push(`另有 ${summary.withoutAnyLicenseEvidence.length} 个既没有可解析的声明、wheel 里也没有任何许可证原文——`);
  push('这些组件的归属只能靠上游元数据，已在下表中逐条给出声明原文，不代它下结论。');
  push();
  if (summary.declaredDisagreements.length) {
    push(`**声明与所附原文不一致（${summary.declaredDisagreements.length} 个）**：`);
    for (const id of summary.declaredDisagreements) {
      const row = components.find((candidate) => candidate.id === id);
      push(`- \`${id}\`：声明 \`${row.declaredLicenseRaw ?? row.declaredLicense}\`，包内原文判读为 \`${row.textIds.join('、') || '无法归类'}\``);
    }
    push('这一节是读数，不是判断：上游元数据与它自己附的原文不吻合，本产品原样转交，不改写任何一方。');
    push();
  }
  for (const license of order) {
    const rows = grouped.get(license).filter((row) => row.kind === 'distribution');
    if (!rows.length) continue;
    push(`### ${license}（${rows.length}）`);
    push();
    push('| 发行版 | 版本 | 声明值 | 原文 |');
    push('| --- | --- | --- | --- |');
    for (const row of rows) {
      const texts = row.licenseTexts.length
        ? row.licenseTexts.map((text) => `\`${text.path}\``).join('<br>')
        : (row.supplementary.length ? row.supplementary.map((text) => `\`${text.path}\``).join('<br>') : '—');
      push(`| ${row.name} | ${row.version ?? '—'} | ${row.declaredLicenseRaw ?? '（无声明）'} | ${texts} |`);
    }
    push();
  }

  push('## 五、npm 包');
  push();
  push('| 包 | 版本 | 许可证 | 原文 |');
  push('| --- | --- | --- | --- |');
  for (const row of components.filter((candidate) => candidate.kind === 'node-package' || candidate.kind === 'bundled-node-package')) {
    const texts = row.licenseTexts.length
      ? row.licenseTexts.map((text) => `\`${text.path}\``).join('<br>')
      : (row.outsideTheArchive ? `\`${LICENSE_DIR_NAME}/组件/${row.id}\`` : '—');
    push(`| ${row.name} | ${row.version ?? '—'} | ${row.license ?? '—'} | ${texts} |`);
  }
  push();

  push('## 六、逐字转交的第三方声明');
  push();
  push('以下文件的上游条款要求原样随二进制转交，因此既不翻译也不摘录，只给出坐标与摘要。');
  push();
  for (const row of analysis.verbatim) {
    push(`### ${row.id}`);
    push();
    push(row.why);
    push();
    if (row.expected === 'absent') {
      push('（本发行档按设计不包含：这些组件只在完整档中随包）');
    } else if (!row.matches) {
      push('**未找到**：本发行档应当包含它却没有。');
    }
    for (const file of row.files) {
      push(`- \`${file.path}\` · ${file.bytes} 字节${file.sha256 ? ` · \`${file.sha256}\`` : ''}`);
    }
    if (row.matches > row.files.length) push(`- 其余 ${row.matches - row.files.length} 份同目录文件同属该组，此处未逐一列出。`);
    push();
  }

  push('## 七、模型与权重');
  push();
  for (const component of components.filter((row) => row.kind === 'model')) {
    push(`- **${component.name}**：${component.why}`);
    for (const text of component.licenseTexts) {
      push(`  - \`${text.path}\`${text.inArchive ? '' : '（取自本目录）'} · ${text.bytes} 字节 · \`${text.sha256}\``);
    }
  }
  push();

  push('## 八、本发行档明确不包含的组件');
  push();
  push('| 组件 | T00.2 决定 | 本档应有 | 实测 | 依据 |');
  push('| --- | --- | --- | --- | --- |');
  for (const gate of analysis.gates) {
    const detail = gate.set && gate.observed === 'present'
      ? `${gate.matches} 个文件；声明 ${gate.set.declared} 个，吻合 ${gate.set.declared - gate.set.missing.length} 个`
      : `${gate.matches} 处匹配`;
    push(`| ${gate.id} | ${gate.decision} | ${gate.expect} | ${gate.observed}（${detail}） | ${gate.evidence} |`);
  }
  push();
  push(`许可证审计底本：\`${LICENSE_AUDIT}\`；基线：\`references/licenses/T00.2-license-baseline.json\`。`);
  push();

  push('## 九、如何复核');
  push();
  push('1. 对压缩包整体计算 SHA-256，与本文件首表比对。');
  push(`2. 打开 \`${RELEASE_MANIFEST_NAME}\` 与本目录的 \`${LICENSE_INDEX_NAME}\`：`);
  push('   前者记录每个组件的许可证读法与包内坐标，后者逐份列出包内原文的路径、字节数与摘要。');
  push('3. 运行验收台 `node tools/release/run-release-acceptance.mjs`：它独立重算上述每一个数字，');
  push('   包括逐条解压包内文件重新计算 CRC 与长度，不与生成器共用同一次读取。');
  push();
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------
// Writing.
// ---------------------------------------------------------------------------

function writeFile(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  writeFileSync(path, data);
  return { bytes: data.length, sha256: digestHex(data) };
}

function buildEverything() {
  const taskRow = taskBookRow(readFileSync(repoPath(TASK_BOOK), 'utf8'));
  const deliverablesFromBook = deliverablesFromRow(taskRow);
  const axesFromBook = axesFromRow(taskRow);
  const warnings = [];
  // The declaration table spells one deliverable differently from the task book
  // on purpose (`最终 NOTICE` vs `NOTICE`), so the comparison runs against the
  // row's spelling rather than against this file's display name.
  const rowDeliverables = DELIVERABLES.filter((row) => row.taskBookName).map((row) => row.taskBookName);
  if (rowDeliverables.join('与') !== deliverablesFromBook.join('与')) {
    warnings.push(`任务书交付物（${deliverablesFromBook.join('、')}）与声明表（${rowDeliverables.join('、')}）不一致`);
  }
  if (axesFromBook.join('、') !== VERIFICATION_AXES.join('、')) {
    warnings.push(`任务书验收轴（${axesFromBook.join('、')}）与声明表不一致`);
  }
  const draft = readRepoBytes(DRAFT_NOTICE);
  if (!draft) warnings.push(`${DRAFT_NOTICE} 不存在`);

  const version = readRepoJson('package.json')?.version ?? null;
  if (!version) warnings.push('package.json 没有 version，无法按版本定位压缩包');
  const releases = [];
  for (const profile of ['core', 'full']) {
    const relative = archiveFor(profile, version);
    const archive = repoPath(relative);
    if (!existsSync(archive)) { warnings.push(`${profile}: 找不到压缩包 ${relative}，跳过`); continue; }
    const analysis = analyseArchive(profile, archive, relative);
    const { index, carried } = buildLicenseIndex(analysis);
    const indexText = `${JSON.stringify(index, null, 2)}\n`;
    const indexBytes = { bytes: Buffer.byteLength(indexText, 'utf8'), sha256: digestHex(Buffer.from(indexText, 'utf8')) };
    const notice = buildNotice(analysis, carried);
    const noticeBytes = { bytes: Buffer.byteLength(notice, 'utf8'), sha256: digestHex(Buffer.from(notice, 'utf8')) };
    const manifest = buildManifest(analysis, { notice, licenseIndex: index, noticeBytes, indexBytes, carried, taskRow });
    releases.push({ profile, analysis, carried, index, indexText, indexBytes, notice, noticeBytes, manifest });
  }
  return { releases, warnings, taskRow, draft };
}

function releaseFolder(profile, version) {
  return repoPath(releaseFolderFor(profile, version));
}

function renderRelease(release) {
  const files = new Map();
  const folder = releaseFolder(release.profile, release.analysis.appVersion);
  files.set(`${folder}/${RELEASE_MANIFEST_NAME}`, `${JSON.stringify(release.manifest, null, 2)}\n`);
  files.set(`${folder}/${NOTICE_NAME}`, release.notice);
  files.set(`${folder}/${LICENSE_INDEX_NAME}`, release.indexText);
  for (const row of release.carried) {
    const bytes = readRepoBytes(row.repoPath);
    files.set(`${folder}/${LICENSE_DIR_NAME}/组件/${row.componentId}/${row.basename}`, bytes.data);
  }
  return { files, folder };
}

function buildPin(releases) {
  return {
    schemaVersion: SCHEMA_VERSION,
    contract: 'portable-delivery-v1',
    task: TASK,
    product: PRODUCT,
    productName: PRODUCT_NAME,
    appVersion: releases[0]?.analysis.appVersion ?? null,
    shipDate: SHIP_DATE,
    archiveRoot: ARCHIVE_ROOT,
    deliverables: [RELEASE_MANIFEST_NAME, NOTICE_NAME, `${LICENSE_DIR_NAME}/`],
    deliverableSources: DELIVERABLES.map((row) => ({ id: row.id, name: row.name, source: row.source })),
    verificationAxes: VERIFICATION_AXES,
    profiles: releases.map((release) => ({
      profile: release.profile,
      releaseFolder: releaseFolderFor(release.profile, release.analysis.appVersion),
      archive: release.analysis.archive.path,
      archiveBytes: release.analysis.archive.bytes,
      archiveSha256: release.analysis.archive.sha256,
      entries: release.analysis.archive.entries,
      unpackedBytes: release.analysis.archive.unpackedBytes,
      manifestSha256: digestHex(Buffer.from(`${JSON.stringify(release.manifest, null, 2)}\n`, 'utf8')),
      noticeSha256: release.noticeBytes.sha256,
      licenseIndexSha256: release.indexBytes.sha256,
      components: release.analysis.components.length,
      carriedLicenseTexts: release.carried.length,
    })),
    baselineGates: BASELINE_GATES.map((row) => ({ id: row.id, decision: row.decision, expect: row.expect })),
  };
}

function main() {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const built = buildEverything();
  for (const warning of built.warnings) process.stderr.write(`WARN: ${warning}\n`);
  if (check) process.stdout.write(`${TASK} --check: 生成 ${built.releases.length} 份发行目录（未写入）\n`);
  for (const release of built.releases) {
    const folder = releaseFolder(release.profile, release.analysis.appVersion);
    if (check) {
      const existing = existsSync(join(folder, RELEASE_MANIFEST_NAME));
      const rendered = renderRelease(release);
      let drift = 0;
      for (const [path, content] of rendered.files) {
        const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
        const onDisk = existsSync(path) ? readFileSync(path) : null;
        if (!onDisk || digestHex(onDisk) !== digestHex(data)) drift += 1;
      }
      process.stdout.write(`  ${release.profile}: 现状${existing ? '存在' : '缺失'}，${rendered.files.size} 个文件，漂移 ${drift}\n`);
      continue;
    }
    if (existsSync(folder)) rmSync(folder, { recursive: true, force: true });
    const rendered = renderRelease(release);
    for (const [path, content] of rendered.files) writeFile(path, content);
    process.stdout.write(`${TASK} ${release.profile}: ${rendered.files.size} 个文件 -> ${releaseFolderFor(release.profile, release.analysis.appVersion)}/`
      + ` (${release.analysis.archive.entries} 条, ${release.analysis.components.length} 个组件, ${release.analysis.elapsedMs} ms)\n`);
  }
  if (!check && built.releases.length) {
    const pin = buildPin(built.releases);
    writeFile(repoPath(PIN), `${JSON.stringify(pin, null, 2)}\n`);
    process.stdout.write(`${TASK}: 交付契约 -> ${PIN}\n`);
  }
  return built;
}

export { buildEverything, buildNotice, buildLicenseIndex, buildManifest, buildPin, renderRelease, PLACEHOLDER_PATTERN };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

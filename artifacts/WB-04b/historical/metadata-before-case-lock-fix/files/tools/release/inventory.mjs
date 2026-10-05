// T09.5 inventory: pure functions that turn an archive *listing* into the
// statements a release manifest and a NOTICE have to make, plus one batched
// reader for the few entries whose bytes are needed.
//
// Why the listing is enough for most of it.  "压缩包内容" is answered by names,
// counts and declared sizes - which root owns which entry, which Python
// distributions are present, which npm packages, which residue-shaped names -
// and every one of those is visible in the central directory.  Inflating 3.8 GiB
// to re-derive them would buy nothing and cost minutes, so only the entries whose
// *text* is quoted (license files, METADATA, package.json, the two generated
// documents, and the text-shaped subset the secret scan covers) are ever read,
// and `selectEntries` reads exactly those in a single pass.
//
// Why the reader is written here rather than borrowed.  `zip-scan.walkArchive`
// inflates everything; `zip-read.readEntry` re-parses the central directory per
// call, so reading 1,500 license files through it would parse a 30,435-entry
// directory 1,500 times.  This module parses once and inflates the selected
// entries.  It is a third implementation of the same format, which is the
// project's usual arrangement: the release manifest is generated through it and
// the acceptance re-derives the same numbers through `zip-scan.walkArchive`
// (which inflates everything and recomputes CRC and size), so the two disagree
// loudly if either is wrong.

import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

import { digestHex } from '../portable/zip-write.mjs';
import { LICENSE_FILE_PATTERN, componentIdFor, nodePackageId } from './manifest.mjs';
import { listEntries } from './zip-scan.mjs';

const LOCAL_SIGNATURE = 0x04034b50;

function readRange(fd, offset, length) {
  const buffer = Buffer.allocUnsafe(length);
  const read = readSync(fd, buffer, 0, length, offset);
  return buffer.subarray(0, read);
}

/** Every entry `want` accepts, inflated once, in central-directory order. */
export function* selectEntries(path, want) {
  const listing = listEntries(path);
  const fd = openSync(path, 'r');
  try {
    for (const entry of listing) {
      if (!want(entry)) continue;
      const header = readRange(fd, entry.localOffset, 30);
      if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) {
        throw Error(`T09.5 inventory: ${entry.name} does not point at a local header`);
      }
      const start = entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      const raw = readRange(fd, start, entry.compressedBytes);
      if (raw.length !== entry.compressedBytes) {
        throw Error(`T09.5 inventory: ${entry.name} is truncated`);
      }
      const data = entry.method === 8 ? inflateRawSync(raw) : raw;
      yield { name: entry.name, declaredBytes: entry.bytes, bytes: data.length, data };
    }
  } finally {
    closeSync(fd);
  }
}

/** The named entries, as `Map<name, {bytes, sha256, data}>`. */
export function readNamedEntries(path, names) {
  const wanted = new Set(names);
  const found = new Map();
  for (const entry of selectEntries(path, (candidate) => wanted.has(candidate.name))) {
    found.set(entry.name, { bytes: entry.bytes, sha256: digestHex(entry.data), data: entry.data });
  }
  return found;
}

/** One entry's bytes, or `null` when the archive does not carry it. */
export function readEntryBytes(path, name) {
  for (const entry of selectEntries(path, (candidate) => candidate.name === name)) return entry;
  return null;
}

/**
 * Text-shaped entries, which is the scope the content scan covers.
 *
 * `LICENSES.chromium.html` is 20 MB and is scanned; `model.safetensors` is
 * 2.3 GB and is not.  The set is declared rather than inferred because a scan
 * whose coverage cannot be stated cannot be checked; the board reports how many
 * entries and bytes it actually read, so an unread hole is a number in the
 * artifact instead of a promise in a comment.
 */
export const TEXT_EXTENSIONS = new Set([
  '.c', '.cfg', '.cmd', '.conf', '.cpp', '.cs', '.css', '.csv', '.env', '.go',
  '.h', '.hpp', '.html', '.htm', '.ini', '.in', '.java', '.js', '.json', '.json5',
  '.jsx', '.lock', '.log', '.md', '.mjs', '.ps1', '.py', '.pyi', '.qml', '.rb',
  '.rst', '.rs', '.sh', '.sql', '.toml', '.ts', '.tsx', '.txt', '.ui', '.vue',
  '.xml', '.yaml', '.yml',
]);

/** Files with no extension that are text (LICENSE, NOTICE, METADATA, ...). */
export const TEXTLIKE_BASENAMES = new Set([
  'LICENSE', 'LICENCE', 'COPYING', 'NOTICE', 'NOTICE.txt', 'METADATA', 'PKG-INFO',
  'AUTHORS', 'AUTHORS.txt', 'README', 'entry_points.txt', 'top_level.txt',
  'WHEEL', 'RECORD', 'SOURCES.txt', 'dependency_links.txt', 'direct_url.json',
  'requested', 'INSTALLER', 'namespace_packages.txt', 'zip-safe', 'not-zip-safe',
]);

/** The largest entry the content scan will read, so one big file cannot stall it. */
export const CONTENT_SCAN_MAX_BYTES = 64 * 1024 * 1024;

export function isTextShaped(name) {
  const base = name.slice(name.lastIndexOf('/') + 1);
  if (base.includes('.')) {
    const extension = base.slice(base.lastIndexOf('.')).toLowerCase();
    if (TEXT_EXTENSIONS.has(extension)) return true;
  }
  return TEXTLIKE_BASENAMES.has(base);
}

/**
 * Whether a path is license-bearing.
 *
 * `LICENSE_FILE_PATTERN` reads the *basename*, which is the scope of "a file this
 * release carries verbatim".  That is the wrong scope for "a file whose text is
 * classified", because a modern wheel puts its texts in a directory and gives
 * them their own names: pypdfium2 ships `dist-info/licenses/LICENSES/Apache-2.0.txt`
 * and `dist-info/licenses/BUILD_LICENSES/abseil.txt`, and pypdfium2's *is* the
 * name of neither.  Reading only the pattern's matches meant those files were
 * listed as evidence while their bytes were never opened, so 50 texts came back
 * with no markers and two components were reported as carrying nothing.
 *
 * A file inside a directory called `licenses` is license-bearing whatever it is
 * named, so that is the second clause.  The two readings have different jobs -
 * one decides what is carried, this one decides what is classified - and the
 * board reports both counts separately rather than pretending one covers both.
 */
export function isLicenseShaped(relative) {
  return LICENSE_FILE_PATTERN.test(relative) || /(^|\/)licen[cs]es?\//i.test(relative);
}

// ---------------------------------------------------------------------------
// Pure functions over relative paths.
// ---------------------------------------------------------------------------

/**
 * The archive root that owns a path.
 *
 * Longest prefix wins, so `.runtime/mineru-3.4.5-cpu/python/` is not swallowed
 * by `.runtime/python/`.  The roots are declared as a partition and the board
 * checks that every entry found a home, so an unowned path is a finding.
 */
export function rootFor(relative, roots) {
  let best = null;
  for (const root of roots) {
    if (!relative.startsWith(root.prefix)) continue;
    if (best === null || root.prefix.length > best.prefix.length) best = root;
  }
  return best;
}

/**
 * The per-root census: files, bytes, and the entries nobody claimed.
 *
 * `rootFiles` are matched exactly rather than by prefix, so a *new* file at the
 * archive root has to be declared here before it can be counted.
 */
export function partitionByRoot(entries, roots, rootFiles) {
  const byRoot = new Map(roots.map((root) => [root.id, { id: root.id, prefix: root.prefix, owner: root.owner, files: 0, bytes: 0 }]));
  const seenRootFiles = new Map(rootFiles.map((name) => [name, { name, files: 0, bytes: 0 }]));
  const claimed = new Set();
  const unclaimed = [];
  for (const { relative, bytes } of entries) {
    const root = rootFor(relative, roots);
    if (root) {
      const bucket = byRoot.get(root.id);
      bucket.files += 1;
      bucket.bytes += bytes;
      claimed.add(relative);
      continue;
    }
    if (seenRootFiles.has(relative)) {
      const bucket = seenRootFiles.get(relative);
      bucket.files += 1;
      bucket.bytes += bytes;
      claimed.add(relative);
      continue;
    }
    if (!relative.includes('/')) {
      const bucket = { name: relative, files: 1, bytes };
      seenRootFiles.set(relative, bucket);
      claimed.add(relative);
      continue;
    }
    unclaimed.push(relative);
  }
  const rootFileRows = [...seenRootFiles.values()].map((row) => ({
    ...row, declared: rootFiles.includes(row.name),
  }));
  return {
    byRoot: [...byRoot.values()].filter((row) => row.files > 0),
    rootFiles: rootFileRows,
    missingRootFiles: rootFiles.filter((name) => (seenRootFiles.get(name)?.files ?? 0) === 0),
    unclaimed,
    claimed: claimed.size,
  };
}

/**
 * `node_modules/<name>/` directories, one level deep, `@scope/name` kept whole.
 *
 * The archive ships exactly one of these (`zod`); the point of enumerating rather
 * than declaring is that a second one appearing without a license row is a red
 * check rather than a silent omission.
 */
export function npmPackageNames(relatives) {
  const names = new Set();
  for (const relative of relatives) {
    const match = /^node_modules\/(.+)$/.exec(relative);
    if (!match) continue;
    const segments = match[1].split('/');
    names.add(segments[0].startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]);
  }
  return [...names].sort();
}

/**
 * The `*.dist-info` directories and their member paths.
 *
 * These are the license-bearing units of a Python runtime: everything else in
 * `.runtime/**` is either a member of one of them or an interpreter/platform file
 * that belongs to the runtime component as a whole.  Keyed by full directory path
 * so the same distribution appearing in both runtimes stays two units and one
 * component.
 */
export function distInfoUnits(relatives) {
  const units = new Map();
  for (const relative of relatives) {
    const match = /^(.*?\.dist-info)\/(.+)$/.exec(relative);
    if (!match) continue;
    const [, dir, member] = match;
    const unit = units.get(dir) ?? { dir, members: new Map() };
    unit.members.set(member, relative);
    units.set(dir, unit);
  }
  return [...units.values()].map((unit) => {
    const base = unit.dir.slice(unit.dir.lastIndexOf('/') + 1);
    const name = base.slice(0, base.length - '.dist-info'.length);
    const cut = name.lastIndexOf('-');
    const plainName = cut > 0 ? name.slice(0, cut) : name;
    const version = cut > 0 ? name.slice(cut + 1) : null;
    return {
      dir: unit.dir,
      base,
      name: plainName,
      version,
      componentId: componentIdFor(plainName, version),
      members: unit.members,
    };
  }).sort((a, b) => (a.dir < b.dir ? -1 : 1));
}

/** Which of the residue rules a relative path matches, by rule id. */
export function nameRuleHits(relatives, rules) {
  const hits = new Map(rules.map((rule) => [rule.id, []]));
  for (const relative of relatives) {
    for (const rule of rules) {
      if (rule.pattern.test(relative)) hits.get(rule.id).push(relative);
    }
  }
  return hits;
}

/** Which content rules a scanned sample matches, by rule id. */
export function contentRuleHits(samples, rules) {
  const hits = new Map(rules.map((rule) => [rule.id, []]));
  for (const sample of samples) {
    const text = sample.data.toString('utf8');
    for (const rule of rules) {
      if (rule.pattern.test(text)) hits.get(rule.id).push(sample.path);
    }
  }
  return hits;
}

/**
 * The component that owns a path, used to attribute an upstream hit.
 *
 * A hit inside a `node_modules/<name>/` tree is attributed to that package; a hit
 * inside a `.dist-info` tree to that distribution; otherwise to the root's
 * declared component.  Returning `null` means "no component owns this", which is
 * how an unattributable hit becomes a finding instead of a footnote.
 */
export function ownerOf(relative, { roots, distInfoByMember, npmNames }) {
  const root = rootFor(relative, roots);
  if (!root) return null;
  if (root.owner.kind === 'first-party') return { id: 'first-party', kind: 'first-party' };
  if (root.owner.kind === 'component') return { id: root.owner.componentId, kind: 'component' };
  if (root.owner.kind === 'node-package') {
    const match = /^node_modules\/(.+)$/.exec(relative);
    if (!match) return null;
    const segments = match[1].split('/');
    const name = segments[0].startsWith('@') ? segments.slice(0, 2).join('/') : segments[0];
    return npmNames.includes(name) ? { id: nodePackageId(name), kind: 'node-package', name } : null;
  }
  const unit = distInfoByMember.get(relative);
  if (unit) return { id: unit.componentId, kind: 'distribution', name: unit.name, version: unit.version };
  return { id: root.owner.componentId, kind: 'component' };
}

// ---------------------------------------------------------------------------
// Metadata.
// ---------------------------------------------------------------------------

/**
 * The RFC822 header block of a `METADATA` file, lowercased, first blank line ends
 * it.  The body is the long description and is never needed; stopping there also
 * stops the description's own `Key: value`-shaped lines from being read as
 * metadata.
 */
export function parseMetadata(text) {
  const fields = new Map();
  let key = null;
  for (const line of text.split('\n')) {
    if (line.trim() === '') break;
    if (/^[ \t]/.test(line)) {
      if (key) {
        const values = fields.get(key);
        values[values.length - 1] += ` ${line.trim()}`;
      }
      continue;
    }
    const index = line.indexOf(':');
    if (index < 0) continue;
    key = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    if (!fields.has(key)) fields.set(key, []);
    fields.get(key).push(value);
  }
  return fields;
}

/**
 * A license identifier out of a Python distribution's metadata.
 *
 * `License-Expression` is the modern, machine-readable field and is taken as
 * written when it looks like an SPDX expression.  `License` is the legacy field
 * and frequently holds a whole license text instead of an id, in which case it is
 * classified like any other text - and `License :: OSI Approved :: X` classifiers
 * are the third and weakest reading, used only when the first two say nothing.
 */
export function licenseFromMetadata(fields) {
  const expression = (fields.get('license-expression') ?? [])[0];
  if (expression && /^[A-Za-z0-9.+-]+( |$)/.test(expression) && expression.length <= 120) {
    return { value: expression, source: 'license-expression' };
  }
  const legacy = (fields.get('license') ?? []).join(' ').trim();
  if (legacy && legacy.length <= 120 && /\b(?:MIT|Apache|BSD|ISC|MPL|GPL|LGPL|PSF|Python|Unlicense|Zlib|CC0|CC-BY|BSL)\b/i.test(legacy)) {
    return { value: legacy, source: 'license-field' };
  }
  const classifier = (fields.get('classifier') ?? [])
    .map((value) => /^License\s*::\s*(.+?)\s*(?:::.*)?$/.exec(value))
    .filter(Boolean)
    .map((match) => match[1].trim())
    .filter((value) => value !== 'OSI Approved');
  if (classifier.length) return { value: classifier[0], source: 'classifier' };
  if (legacy) return { value: null, source: 'license-field-is-text', text: legacy };
  return { value: null, source: 'absent' };
}

/**
 * Ordered, distinctive markers for the standard texts this release carries.
 *
 * **Every literal space is written `\s+`.**  Not "wherever a line break may fall" -
 * that judgement is the bug.  A marker that keeps one literal space silently stops
 * matching on a file that happens to wrap there, and the two cases measured here
 * wrapped in different places: Electron's `LICENSE` breaks between "obtaining" and
 * "a copy", while `et_xmlfile`'s `LICENCE.rst` breaks between "a" and "copy" and
 * therefore stayed unclassified even after the first one was fixed.  Making the
 * rule mechanical is what stops a third wrapping from becoming a third bug.
 *
 * `subsumes` names the markers whose text this one *contains*.  BSD-3-Clause is
 * BSD-2-Clause plus a third clause, so every BSD-3 file also matches the
 * BSD-2 pattern; the relation is declared rather than hidden in the order of the
 * list, because order alone cannot express "drop the weaker match" without also
 * dropping a genuinely different second license.
 *
 * The two readings are kept apart on purpose:
 *   * `id` is the most specific match, and is what a single-license file is;
 *   * `matches` is every marker that fired, which is the evidence.
 *
 * When two *unrelated* licenses match - CPython's `LICENSE.txt` is a 36 KB bundle
 * holding the Apache-2.0 text verbatim beside the PSF one - no id is claimed,
 * because calling that file "Apache-2.0" would be a wrong answer stated
 * confidently.  That is the difference between a bundle and a subsumption, and
 * conflating the two is what made nine BSD-3-Clause wheels read as bundles.
 */
const LICENSE_MARKERS = [
  { id: 'Apache-2.0', pattern: /Apache\s+License\s+Version\s+2\.0,\s+January\s+2004/ },
  { id: 'AGPL-3.0', pattern: /GNU\s+AFFERO\s+GENERAL\s+PUBLIC\s+LICENSE\s+Version\s+3/ },
  { id: 'LGPL-3.0', pattern: /GNU\s+LESSER\s+GENERAL\s+PUBLIC\s+LICENSE\s+Version\s+3/ },
  { id: 'LGPL-2.1', pattern: /GNU\s+LESSER\s+GENERAL\s+PUBLIC\s+LICENSE\s+Version\s+2\.1/ },
  { id: 'GPL-3.0', pattern: /GNU\s+GENERAL\s+PUBLIC\s+LICENSE\s+Version\s+3/ },
  { id: 'GPL-2.0', pattern: /GNU\s+GENERAL\s+PUBLIC\s+LICENSE\s+Version\s+2/ },
  { id: 'MPL-2.0', pattern: /Mozilla\s+Public\s+License\s+Version\s+2\.0/ },
  { id: 'PSF-2.0', pattern: /PYTHON\s+SOFTWARE\s+FOUNDATION\s+LICENSE\s+VERSION\s+2/ },
  { id: 'CC-BY-4.0', pattern: /Creative\s+Commons\s+Attribution\s+4\.0/ },
  { id: 'CC0-1.0', pattern: /CC0\s+1\.0\s+Universal/ },
  { id: 'BSL-1.0', pattern: /Boost\s+Software\s+License\s+-\s+Version\s+1\.0/ },
  // BSD-3-Clause has two attested wordings for its third clause, and the rule
  // accepts either.  The common one says "Neither the name of <org> nor the names
  // of its contributors may be used to endorse or promote products derived from
  // this software"; pypdf's says "The name of the author may not be used to
  // endorse or promote products derived from this software".  Matching only the
  // first reported pypdf as shipping a BSD-2 text while declaring BSD-3 - a false
  // disagreement, which is the more expensive kind, because it makes a reader go
  // and check a wheel that was correct.
  { id: 'BSD-3-Clause', pattern: /Redistribution\s+and\s+use\s+in\s+source\s+and\s+binary\s+forms[\s\S]{0,2200}?(?:Neither\s+the\s+name\s+of|used\s+to\s+endorse\s+or\s+promote)/, subsumes: ['BSD-2-Clause'] },
  { id: 'BSD-2-Clause', pattern: /Redistribution\s+and\s+use\s+in\s+source\s+and\s+binary\s+forms/ },
  { id: 'ISC', pattern: /Permission\s+to\s+use,\s+copy,\s+modify,\s+and(\/or)?\s+distribute\s+this\s+software\s+for\s+any\s+purpose/ },
  // MIT-0 and MIT-CMU are both MIT-shaped and contain the MIT grant sentence, so
  // their own markers have to be tried as *subsuming* MIT rather than beside it:
  // cffi's text says "MIT No Attribution" and then the grant, and classifying it
  // as plain MIT turned a correct declaration into a disagreement.
  { id: 'MIT-0', pattern: /MIT\s+No\s+Attribution/, subsumes: ['MIT'] },
  { id: 'MIT-CMU', pattern: /MIT-CMU\s+License/ },
  { id: 'MIT', pattern: /Permission\s+is\s+hereby\s+granted,\s+free\s+of\s+charge,\s+to\s+any\s+person\s+obtaining\s+a\s+copy/ },
  { id: 'Zlib', pattern: /This\s+software\s+is\s+provided\s+'as-is',\s+without\s+any\s+express\s+or\s+implied\s+warranty/ },
  { id: 'Unlicense', pattern: /This\s+is\s+free\s+and\s+unencumbered\s+software\s+released\s+into\s+the\s+public\s+domain/ },
  { id: 'PostgreSQL', pattern: /PostgreSQL\s+License|PostgreSQL\s+Database\s+Management\s+System/ },
];

export function classifyLicenseText(text) {
  if (typeof text !== 'string' || !text) return { id: null, matches: [], subsumed: [] };
  const matched = LICENSE_MARKERS.filter((marker) => marker.pattern.test(text));
  const subsumed = new Set(matched.flatMap((marker) => marker.subsumes ?? []));
  const specific = matched.map((marker) => marker.id).filter((id) => !subsumed.has(id));
  return {
    id: specific.length === 1 ? specific[0] : null,
    matches: matched.map((marker) => marker.id),
    subsumed: [...subsumed].filter((id) => !specific.includes(id)),
  };
}

/**
 * Exact licence *labels* seen in Python metadata `License:` fields, where the
 * value is a name rather than an SPDX expression.
 *
 * The lookup is an equality test on a normalised string - lowercased, punctuation
 * between words collapsed to single spaces.  Nothing is inferred: `Apache 2.0` is
 * on the list because that spelling is unambiguous, while bare `BSD` is not, so it
 * stays unmatched and the component is reported as unclassified with its raw
 * declared string beside it.  A table that guessed would be worse than no table,
 * because the whole point of this axis is to keep measured and assumed apart.
 */
const LICENSE_LABELS = new Map([
  ['mit', 'MIT'],
  ['mit license', 'MIT'],
  ['the mit license', 'MIT'],
  ['mit licence', 'MIT'],
  ['apache 2 0', 'Apache-2.0'],
  ['apache 2.0', 'Apache-2.0'],
  ['apache license 2 0', 'Apache-2.0'],
  ['apache license 2.0', 'Apache-2.0'],
  ['apache software license', 'Apache-2.0'],
  ['apache license version 2 0', 'Apache-2.0'],
  ['bsd 2 clause', 'BSD-2-Clause'],
  ['bsd 2 clause license', 'BSD-2-Clause'],
  ['2 clause bsd license', 'BSD-2-Clause'],
  ['bsd 3 clause', 'BSD-3-Clause'],
  ['bsd 3 clause license', 'BSD-3-Clause'],
  ['3 clause bsd license', 'BSD-3-Clause'],
  ['isc', 'ISC'],
  ['isc license', 'ISC'],
  ['mozilla public license 2 0', 'MPL-2.0'],
  ['mpl 2 0', 'MPL-2.0'],
  ['the unlicense', 'Unlicense'],
  ['unlicense', 'Unlicense'],
  ['zlib', 'Zlib'],
  ['zlib license', 'Zlib'],
  ['boost software license 1 0', 'BSL-1.0'],
  ['cc0 1 0', 'CC0-1.0'],
  ['python software foundation license', 'PSF-2.0'],
]);

export function classifyLicenseLabel(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase().replace(/[^a-z0-9.]+/g, ' ').replace(/\s+/g, ' ').trim();
  return LICENSE_LABELS.get(key) ?? null;
}

/**
 * The SPDX id a license *file name* suggests.
 *
 * This is the weakest of the three readings - text, package metadata, file name -
 * and it exists only so that a file like `LICENSE.APACHE`, whose body is the
 * standard text but whose classifier was not run, is not left unattributed.  The
 * manifest records which reading produced an id, so a name-derived one is visible
 * as the weaker evidence it is.
 */
const NAME_HINTS = [
  [/^APACHE/i, 'Apache-2.0'],
  [/^MIT/i, 'MIT'],
  [/^BSD-?3/i, 'BSD-3-Clause'],
  [/^BSD-?2/i, 'BSD-2-Clause'],
  [/^ISC/i, 'ISC'],
  [/^ZLIB/i, 'Zlib'],
  [/^MPL/i, 'MPL-2.0'],
  [/^LGPL/i, 'LGPL'],
  [/^AGPL/i, 'AGPL-3.0'],
  [/^GPL/i, 'GPL'],
  [/^PSF/i, 'PSF-2.0'],
  [/^CC0/i, 'CC0-1.0'],
];

export function classifyLicenseName(name) {
  const base = name.slice(name.lastIndexOf('/') + 1);
  const match = /^(?:LICENSE|LICENCE|COPYING)[.-](.+?)(?:\.txt|\.md|\.rst)?$/i.exec(base);
  if (!match) return null;
  for (const [pattern, id] of NAME_HINTS) {
    if (pattern.test(match[1])) return id;
  }
  return null;
}

/** The archive's own byte size, for a manifest row. */
export function fileBytes(path) {
  return statSync(path).size;
}

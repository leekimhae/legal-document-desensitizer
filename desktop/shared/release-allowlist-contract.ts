// The allowlist a release is rebuilt from, as the renderer reads it
// (`release-allowlist-v1`, T07.3).
//
// The engine in `python-core/desensitizer_core/publish/release_allowlist.py`
// decides what crosses into a release.  This file is the second implementation
// of the *rule* - not of the filesystem work, which the renderer must never do -
// so that "the two languages read one name the same way" is something the
// acceptance can measure instead of assume.  A rule that lived in one language
// would be believed; a rule that lives in two is compared.
//
// Three of these rules a language could get wrong quietly, so all three are
// printed in the contract rather than left to whichever library was to hand:
//
//   * the fold is `NFKC` and then `A`-`Z` *only*.  Python's `casefold` and
//     JavaScript's `toLowerCase` disagree about `ß`, `İ` and `Σ` - each right by
//     its own table - so a fold that used either would be two rules that agree
//     until the day they do not.
//   * an ASCII marker has to be a *whole word*: `raw` marks a name and
//     `withdrawal` does not, and a substring test would refuse `drawing.png` -
//     honest material refused is a failure nobody can work around.
//   * a Chinese marker is a substring, because Chinese gives no word boundary to
//     test against; the vocabulary is correspondingly narrow.
import { z } from 'zod';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES } from './publication-limits.ts';

export const RELEASE_ALLOWLIST_VERSION = 'release-allowlist-v1';

export const RELEASE_STOP_CODES = [
  'SENSITIVE_RELEASE_PLAN_INVALID',
  'SENSITIVE_RELEASE_SOURCE_INVALID',
  'SENSITIVE_RELEASE_TARGET_INVALID',
  'SENSITIVE_RELEASE_TARGET_NOT_EMPTY',
  'SENSITIVE_RELEASE_PLAN_STALE',
  'SENSITIVE_RELEASE_SOURCE_IS_A_LINK',
  'SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK',
  'SENSITIVE_RELEASE_ENTRY_TOO_LARGE',
  'SENSITIVE_RELEASE_TOO_MANY_ENTRIES',
] as const;

export const RELEASE_EXCLUSION_CODES = [
  'SENSITIVE_RELEASE_NAME_IS_PRIVATE',
  'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED',
  'SENSITIVE_RELEASE_MISPLACED_MATERIAL',
  'SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED',
  'SENSITIVE_RELEASE_ENTRY_NOT_A_FILE',
] as const;

export const RELEASE_GUARD_CODES = [
  'SENSITIVE_RELEASE_COPY_CHANGED',
  'SENSITIVE_RELEASE_RECORD_DRIFT',
] as const;

export const RELEASE_REFUSAL_CODES = [...RELEASE_STOP_CODES, ...RELEASE_EXCLUSION_CODES];
export const RELEASE_CODES = [...RELEASE_REFUSAL_CODES, ...RELEASE_GUARD_CODES];

// The two stages a caller can be refused at.  A guard is deliberately not on
// this list: it says this layer contradicted itself, which is never something a
// caller did, so a reader is never sent looking for it in their own directory.
export const RELEASE_STAGES = ['stop', 'exclusion'] as const;

export type ReleaseRefusalCode =
  | (typeof RELEASE_STOP_CODES)[number]
  | (typeof RELEASE_EXCLUSION_CODES)[number];

export type ReleaseGuardCode = (typeof RELEASE_GUARD_CODES)[number];

const MESSAGES: Record<string, string> = {
  SENSITIVE_RELEASE_PLAN_INVALID: '请求不是本层认识的一次构建',
  SENSITIVE_RELEASE_SOURCE_INVALID: '源目录不存在或不是目录',
  SENSITIVE_RELEASE_TARGET_INVALID: '目标目录与源目录重了，或落在源目录里面',
  SENSITIVE_RELEASE_TARGET_NOT_EMPTY: '目标目录里已经有东西，重建既不合并也不清空',
  SENSITIVE_RELEASE_PLAN_STALE: '计划算出来之后源变了，这次构建对着的不是那个计划',
  SENSITIVE_RELEASE_SOURCE_IS_A_LINK: '这个路径不是字节所在的地方',
  SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK: '这份字节还有别的名字，而本层看不到是哪一个',
  SENSITIVE_RELEASE_ENTRY_TOO_LARGE: '单份文件超过字节上限',
  SENSITIVE_RELEASE_TOO_MANY_ENTRIES: '条目数超过上限',
  SENSITIVE_RELEASE_NAME_IS_PRIVATE: '这个名字本身是私密记号',
  SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED: '这个扩展名不在允许列表里',
  SENSITIVE_RELEASE_MISPLACED_MATERIAL: '扩展名允许，但不允许放在这个目录',
  SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED: '源目录第一层出现了布局之外的目录',
  SENSITIVE_RELEASE_ENTRY_NOT_A_FILE: '材料目录里出现了一个目录',
  SENSITIVE_RELEASE_COPY_CHANGED: '写出去的字节与读到的字节不同',
  SENSITIVE_RELEASE_RECORD_DRIFT: '记录说的与它自己回读出来的不一致',
};

export const RELEASE_LAYOUT = [
  { directory: 'documents', extensions: ['.md'] },
  { directory: 'tables', extensions: ['.json'] },
  { directory: 'assets', extensions: ['.png'] },
] as const;

// The union of the layout's extensions, sorted - which is how the engine derives
// the same list (`tuple(sorted({...}))` over its own layout).  Written out rather
// than computed, and compared with the engine's in the pin, because a list derived
// on both sides from two layouts could agree while both layouts were wrong.
export const RELEASE_ALLOWED_EXTENSIONS = ['.json', '.md', '.png'] as const;

export const RELEASE_PRIVATE_TOKENS = [
  'backup', 'confidential', 'draft', 'internal', 'original', 'private', 'raw',
  'scratch', 'secret', 'source', 'temp', 'todo', 'unredacted',
] as const;

export const RELEASE_PRIVATE_PARTS = [
  '内部', '私密', '机密', '秘密', '底稿', '草稿', '原始', '未脱敏', '当事人',
  '身份', '费用', '报价', '名单', '通讯录',
] as const;

export const RELEASE_PRIVATE_PREFIXES = ['.', '~$'] as const;
export const RELEASE_PRIVATE_SUFFIXES = ['.bak', '.lnk', '.lock', '.orig', '.swp', '.tmp'] as const;

export const RELEASE_PLAN_KEYS = [
  'schemaVersion', 'allowlistVersion', 'planDigest', 'copies', 'refused', 'counts',
] as const;
export const RELEASE_COPY_KEYS = ['path', 'kind', 'byteSize', 'digest'] as const;
export const RELEASE_REFUSED_KEYS = ['path', 'code'] as const;
export const RELEASE_COUNT_KEYS = [
  'copyCount', 'documentCount', 'tableCount', 'assetCount', 'refusedCount', 'byteCount',
] as const;
export const RELEASE_RECORD_KEYS = [
  'schemaVersion', 'allowlistVersion', 'planDigest', 'copied', 'refused', 'counts',
  'targetEntryCount', 'targetDigest',
] as const;

export const RELEASE_MAX_ENTRIES = PUBLISH_MAX_ENTRIES;
export const RELEASE_MAX_FILE_BYTES = PUBLISH_MAX_FILE_BYTES;
export const RELEASE_DIGEST_LENGTH = 64;

// ---------------------------------------------------------------------------
// The name rule, second implementation
// ---------------------------------------------------------------------------
/** `A`-`Z` only, by hand, so both languages state one rule rather than two. */
export function foldAscii(text: string): string {
  return text.replace(/[A-Z]/g, character => String.fromCharCode(character.charCodeAt(0) + 32));
}

/** The form a name is compared in. */
export function foldReleaseName(name: string): string {
  return foldAscii(name.normalize('NFKC'));
}

/** The ASCII words in a name: runs of letters and digits. */
export function releaseNameTokens(folded: string): string[] {
  return folded.split(/[^0-9a-z]+/).filter(token => token.length > 0);
}

/**
 * Every marker in the vocabulary this name holds, in the order they are asked.
 *
 * All of them, not the first one, because a vocabulary where twelve of thirteen
 * words never answer is a vocabulary held up by one word: a test can only say
 * "this word is load-bearing" if it can see that *this* word is the one that
 * fired, and a word that only ever fires alongside another is decoration.
 */
export function releaseMatchingMarkers(name: string): string[] {
  const folded = foldReleaseName(name);
  const found: string[] = [];
  const record = (marker: string) => {
    if (!found.includes(marker)) found.push(marker);
  };
  for (const prefix of RELEASE_PRIVATE_PREFIXES) {
    if (folded.startsWith(foldReleaseName(prefix))) record(prefix);
  }
  for (const suffix of RELEASE_PRIVATE_SUFFIXES) {
    if (folded.endsWith(foldReleaseName(suffix))) record(suffix);
  }
  for (const token of releaseNameTokens(folded)) {
    if ((RELEASE_PRIVATE_TOKENS as readonly string[]).includes(token)) record(token);
  }
  for (const part of RELEASE_PRIVATE_PARTS) {
    if (folded.includes(part)) record(part);
  }
  return found;
}

/**
 * The marker that makes a name private, or `null`.
 *
 * The same order the engine asks in - prefixes, then suffixes, then ASCII words,
 * then Chinese substrings - because which marker answers is part of the answer.
 */
export function releasePrivateMarker(name: string): string | null {
  const found = releaseMatchingMarkers(name);
  return found.length > 0 ? found[0] : null;
}

/** The extension: everything after the last dot, folded. */
export function releaseExtensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return '';
  return `.${foldReleaseName(name.slice(dot + 1))}`;
}

/** Where an entry belongs, by the folded name of its directory. */
export function releasePlacement(directory: string): readonly string[] | null {
  const folded = foldReleaseName(directory);
  for (const entry of RELEASE_LAYOUT) {
    if (foldReleaseName(entry.directory) === folded) return entry.extensions;
  }
  return null;
}

/** Whether one entry would cross, as the two languages must agree it does. */
export interface ReleaseNameVerdict {
  readonly marker: string | null;
  readonly extension: string;
  readonly code: ReleaseRefusalCode | null;
}

/**
 * The verdict on one name, given where it sits.
 *
 * Only the entry-level rules are answered here - the filesystem questions (where
 * a path lands, how many names its bytes have, how large it is) need a disk the
 * renderer does not have, and answering a question this file cannot answer would
 * be worse than not answering it.  `candidates` is what the engine said about
 * the same name, so the acceptance can compare the two rather than print one.
 */
export function releaseNameVerdict(name: string, directory: string): ReleaseNameVerdict {
  const marker = releasePrivateMarker(name);
  const extension = releaseExtensionOf(name);
  if (marker !== null) {
    return { marker, extension, code: 'SENSITIVE_RELEASE_NAME_IS_PRIVATE' };
  }
  if (!(RELEASE_ALLOWED_EXTENSIONS as readonly string[]).includes(extension)) {
    return { marker, extension, code: 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED' };
  }
  const placement = releasePlacement(directory);
  if (placement === null) {
    return { marker, extension, code: 'SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED' };
  }
  if (!placement.includes(extension)) {
    return { marker, extension, code: 'SENSITIVE_RELEASE_MISPLACED_MATERIAL' };
  }
  return { marker, extension, code: null };
}

// ---------------------------------------------------------------------------
// The shapes
// ---------------------------------------------------------------------------
const SHA256_HEX = z.string().regex(/^[0-9a-f]{64}$/);

/** A release-relative path: layout directory, one segment, no padding. */
const releasePath = z.string().superRefine((value, context) => {
  const segments = value.split('/');
  if (segments.length !== 2) {
    context.addIssue({ code: 'custom', message: `${value} is not exactly two segments` });
    return;
  }
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      context.addIssue({ code: 'custom', message: `${value} has an empty or dotted segment` });
    }
    if (segment !== segment.trim()) {
      context.addIssue({ code: 'custom', message: `${value} has a padded segment` });
    }
  }
  if (releasePlacement(segments[0]) === null) {
    context.addIssue({ code: 'custom', message: `${value} is not in the layout` });
  }
});

// One kind per laid-out directory, in the order the engine states them: the
// layout and the kinds are one vocabulary, and a kind no directory produces is a
// name nothing can have.  A row of a version is a `table` rather than a second
// kind of document, because a reader asks for it by a different name.
export const RELEASE_ENTRY_KINDS = ['document', 'table', 'asset'] as const;

const copySchema = z.strictObject({
  path: releasePath,
  kind: z.enum(RELEASE_ENTRY_KINDS),
  byteSize: z.int().nonnegative().max(RELEASE_MAX_FILE_BYTES),
  digest: SHA256_HEX,
});

const refusedSchema = z.strictObject({
  path: z.string().min(1),
  // A plan can only ever carry an exclusion: a stop stops the build, so it never
  // reaches a plan - and a plan that named a stop would be describing a build
  // that cannot happen, with a reason a caller would go looking for in their own
  // directory.
  code: z.enum(RELEASE_EXCLUSION_CODES),
});

const countsSchema = z.strictObject({
  copyCount: z.int().nonnegative(),
  documentCount: z.int().nonnegative(),
  tableCount: z.int().nonnegative(),
  assetCount: z.int().nonnegative(),
  refusedCount: z.int().nonnegative(),
  byteCount: z.int().nonnegative(),
});

const ordered = (paths: readonly string[]) => {
  const sorted = [...paths].sort((left, right) =>
    Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8')));
  return paths.every((path, index) => path === sorted[index]);
};

export const releasePlanSchema = z.strictObject({
  schemaVersion: z.literal(1),
  allowlistVersion: z.literal(RELEASE_ALLOWLIST_VERSION),
  planDigest: SHA256_HEX,
  copies: z.array(copySchema),
  refused: z.array(refusedSchema),
  counts: countsSchema,
}).superRefine((plan, context) => {
  const paths = plan.copies.map(entry => entry.path);
  if (new Set(paths).size !== paths.length) {
    context.addIssue({ code: 'custom', message: 'a path is named twice' });
  }
  if (!ordered(paths)) {
    context.addIssue({ code: 'custom', message: 'copies are not in the bytes-of-the-path order' });
  }
  const refusedPaths = plan.refused.map(entry => entry.path);
  if (new Set(refusedPaths.map((path, index) => `${path}:${plan.refused[index].code}`)).size
    !== refusedPaths.length) {
    context.addIssue({ code: 'custom', message: 'a refusal is recorded twice' });
  }
  const counts = plan.counts;
  if (counts.copyCount !== plan.copies.length
    || counts.refusedCount !== plan.refused.length
    || counts.documentCount !== plan.copies.filter(entry => entry.kind === 'document').length
    || counts.tableCount !== plan.copies.filter(entry => entry.kind === 'table').length
    || counts.assetCount !== plan.copies.filter(entry => entry.kind === 'asset').length
    || counts.byteCount !== plan.copies.reduce((total, entry) => total + entry.byteSize, 0)) {
    context.addIssue({ code: 'custom', message: 'the counts are not what they count' });
  }
  for (const entry of plan.copies) {
    const extension = releaseExtensionOf(entry.path.split('/')[1]);
    const placement = releasePlacement(entry.path.split('/')[0]);
    if (placement === null || !placement.includes(extension)) {
      context.addIssue({ code: 'custom', message: `${entry.path} would not cross this layout` });
    }
  }
});

export const releaseRecordSchema = z.strictObject({
  schemaVersion: z.literal(1),
  allowlistVersion: z.literal(RELEASE_ALLOWLIST_VERSION),
  planDigest: SHA256_HEX,
  copied: z.array(copySchema),
  refused: z.array(refusedSchema),
  counts: countsSchema,
  targetEntryCount: z.int().nonnegative(),
  targetDigest: SHA256_HEX,
}).superRefine((record, context) => {
  if (record.targetEntryCount !== record.copied.length) {
    // The record and the directory are two claims about one build; a record
    // whose own two halves disagree has nothing to say about either.
    context.addIssue({ code: 'custom', message: 'the target count is not the copies' });
  }
  if (record.counts.copyCount !== record.copied.length) {
    context.addIssue({ code: 'custom', message: 'the counts are not what they count' });
  }
});

/** The vocabulary, for the checked-in pin and the three-way comparison. */
export const releaseAllowlistContract = {
  schemaVersion: 1,
  allowlistVersion: RELEASE_ALLOWLIST_VERSION,
  layout: RELEASE_LAYOUT.map(entry => ({
    directory: entry.directory, extensions: [...entry.extensions],
  })),
  allowedExtensions: [...RELEASE_ALLOWED_EXTENSIONS],
  privateTokens: [...RELEASE_PRIVATE_TOKENS],
  privateParts: [...RELEASE_PRIVATE_PARTS],
  privatePrefixes: [...RELEASE_PRIVATE_PREFIXES],
  privateSuffixes: [...RELEASE_PRIVATE_SUFFIXES],
  planKeys: [...RELEASE_PLAN_KEYS],
  copyKeys: [...RELEASE_COPY_KEYS],
  refusedKeys: [...RELEASE_REFUSED_KEYS],
  countKeys: [...RELEASE_COUNT_KEYS],
  recordKeys: [...RELEASE_RECORD_KEYS],
  stopCodes: [...RELEASE_STOP_CODES],
  exclusionCodes: [...RELEASE_EXCLUSION_CODES],
  guardCodes: [...RELEASE_GUARD_CODES],
  codes: [...RELEASE_CODES],
  stages: [...RELEASE_STAGES],
  messages: Object.fromEntries(RELEASE_CODES.map(code => [code, MESSAGES[code]])),
  nameRule: 'nfkc-then-ascii-lowercase',
  markerRule: 'ascii-marker-is-a-whole-word-chinese-marker-is-a-substring',
  extensionRule: 'last-dot',
  pathOrder: 'utf8-bytes',
  maxEntries: RELEASE_MAX_ENTRIES,
  maxFileBytes: RELEASE_MAX_FILE_BYTES,
} as const;

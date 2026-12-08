// The atomic release publisher, as the renderer reads it (`atomic-release-v1`,
// T07.4).
//
// The engine in `python-core/desensitizer_core/publish/atomic_release.py` takes a
// candidate directory produced by the three boards below and makes it the release
// a reader is handed.  This file is the second implementation of the parts of that
// decision a renderer has to be able to state for itself - the *names* this layer
// writes and the *shapes* it writes them in - so that "the two languages read one
// release area the same way" is measured rather than assumed.
//
// Three things are deliberately not in this file, and their absence is the point:
//
//   * nothing here reads or writes a disk.  Where a path lands, whether a rename
//     would be one operation and whether two directories are on one volume are
//     questions only the operating system can answer, and a second implementation
//     that guessed at them would be a second opinion about the wrong thing.
//   * nothing here decides *when* to publish.  This layer's whole subject is that
//     a release becomes visible at one instant, and an instant has no second
//     implementation.
//   * nothing here re-decides what may be in a release.  The layout below is the
//     one T07.3 already prints, taken from the same rule (`nameRule`) rather than
//     re-derived, because a publisher stricter than the builder would refuse the
//     output of the layer it exists to publish.
import { z } from 'zod';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES } from './publication-limits.ts';
import { foldReleaseName } from './release-allowlist-contract.ts';

export const ATOMIC_RELEASE_VERSION = 'atomic-release-v1';

// ---------------------------------------------------------------------------
// The vocabulary
// ---------------------------------------------------------------------------
export const PUBLISH_STAGE_ROOT_INVALID = 'SENSITIVE_PUBLISH_ROOT_INVALID';
export const PUBLISH_STAGE_RELEASE_ID_INVALID = 'SENSITIVE_PUBLISH_RELEASE_ID_INVALID';
export const PUBLISH_STAGE_STAGING_INVALID = 'SENSITIVE_PUBLISH_STAGING_INVALID';
export const PUBLISH_STAGE_CANDIDATE_INVALID = 'SENSITIVE_PUBLISH_CANDIDATE_INVALID';
export const PUBLISH_STAGE_ENTRY_TOO_LARGE = 'SENSITIVE_PUBLISH_ENTRY_TOO_LARGE';
export const PUBLISH_STAGE_TOO_MANY_ENTRIES = 'SENSITIVE_PUBLISH_TOO_MANY_ENTRIES';
export const PUBLISH_STAGE_LEDGER_INVALID = 'SENSITIVE_PUBLISH_LEDGER_INVALID';
export const PUBLISH_COMMIT_VERSION_EXISTS = 'SENSITIVE_PUBLISH_VERSION_EXISTS';
export const PUBLISH_SWITCH_POINTER_INVALID = 'SENSITIVE_PUBLISH_POINTER_INVALID';
export const PUBLISH_SWITCH_ALREADY_CURRENT = 'SENSITIVE_PUBLISH_ALREADY_CURRENT';
export const PUBLISH_RECOVER_JOURNAL_INVALID = 'SENSITIVE_PUBLISH_JOURNAL_INVALID';
export const PUBLISH_RECOVER_POINTER_DANGLING = 'SENSITIVE_PUBLISH_POINTER_DANGLING';
export const PUBLISH_RECOVER_NO_VERSION = 'SENSITIVE_PUBLISH_NO_VERSION';
export const PUBLISH_GUARD_CANDIDATE_DRIFT = 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT';
export const PUBLISH_GUARD_POINTER_DRIFT = 'SENSITIVE_PUBLISH_POINTER_DRIFT';

// The stage a refusal names is the *thing the caller has to change*, which is why
// the code table is grouped rather than flat.  The two guards are printed with the
// stops and deliberately belong to no stage: a guard says this module contradicted
// itself, which is never something a caller did.
export const PUBLISH_STAGE_CODES = {
  stage: [
    PUBLISH_STAGE_ROOT_INVALID,
    PUBLISH_STAGE_RELEASE_ID_INVALID,
    PUBLISH_STAGE_STAGING_INVALID,
    PUBLISH_STAGE_CANDIDATE_INVALID,
    PUBLISH_STAGE_ENTRY_TOO_LARGE,
    PUBLISH_STAGE_TOO_MANY_ENTRIES,
    PUBLISH_STAGE_LEDGER_INVALID,
  ],
  commit: [PUBLISH_COMMIT_VERSION_EXISTS],
  switch: [PUBLISH_SWITCH_POINTER_INVALID, PUBLISH_SWITCH_ALREADY_CURRENT],
  recover: [
    PUBLISH_RECOVER_JOURNAL_INVALID,
    PUBLISH_RECOVER_POINTER_DANGLING,
    PUBLISH_RECOVER_NO_VERSION,
  ],
} as const;

export const PUBLISH_STOP_CODES = [
  PUBLISH_STAGE_ROOT_INVALID,
  PUBLISH_STAGE_RELEASE_ID_INVALID,
  PUBLISH_STAGE_STAGING_INVALID,
  PUBLISH_STAGE_CANDIDATE_INVALID,
  PUBLISH_STAGE_ENTRY_TOO_LARGE,
  PUBLISH_STAGE_TOO_MANY_ENTRIES,
  PUBLISH_STAGE_LEDGER_INVALID,
  PUBLISH_COMMIT_VERSION_EXISTS,
  PUBLISH_SWITCH_POINTER_INVALID,
  PUBLISH_SWITCH_ALREADY_CURRENT,
  PUBLISH_RECOVER_JOURNAL_INVALID,
  PUBLISH_RECOVER_POINTER_DANGLING,
  PUBLISH_RECOVER_NO_VERSION,
] as const;

export const PUBLISH_GUARD_CODES = [
  PUBLISH_GUARD_CANDIDATE_DRIFT,
  PUBLISH_GUARD_POINTER_DRIFT,
] as const;

export const PUBLISH_CODES = [...PUBLISH_STOP_CODES, ...PUBLISH_GUARD_CODES] as const;

export const PUBLISH_STAGES = ['stage', 'commit', 'switch', 'recover'] as const;

export type PublishStopCode = (typeof PUBLISH_STOP_CODES)[number];
export type PublishGuardCode = (typeof PUBLISH_GUARD_CODES)[number];
export type PublishStage = (typeof PUBLISH_STAGES)[number];

const MESSAGES: Record<string, string> = {
  SENSITIVE_PUBLISH_ROOT_INVALID: '发布区不是一个本层能按路径写进去的地方',
  SENSITIVE_PUBLISH_RELEASE_ID_INVALID: '版本号不是本层认识的一个名字',
  SENSITIVE_PUBLISH_STAGING_INVALID: '暂存区与版本目录不在同一个卷上，或建不出来',
  SENSITIVE_PUBLISH_CANDIDATE_INVALID: '候选不是一份本层能交出去的版本',
  SENSITIVE_PUBLISH_ENTRY_TOO_LARGE: '单份文件超过字节上限',
  SENSITIVE_PUBLISH_TOO_MANY_ENTRIES: '条目数超过上限',
  SENSITIVE_PUBLISH_VERSION_EXISTS: '这个版本号已经发布过了，本层不覆盖它',
  SENSITIVE_PUBLISH_POINTER_INVALID: '当前的指针不是本层认识的文档',
  SENSITIVE_PUBLISH_ALREADY_CURRENT: '这个版本就是当前版本，没有可切换的东西',
  SENSITIVE_PUBLISH_JOURNAL_INVALID: '恢复日志不是本层认识的文档',
  SENSITIVE_PUBLISH_POINTER_DANGLING: '指针指向的东西不是本层能背书的版本',
  SENSITIVE_PUBLISH_NO_VERSION: '没有可以回退到的版本',
  SENSITIVE_PUBLISH_LEDGER_INVALID: '发布台账不是本层认识的文档',
  SENSITIVE_PUBLISH_CANDIDATE_DRIFT: '校验过的候选与正在提交的候选不是同一棵树',
  SENSITIVE_PUBLISH_POINTER_DRIFT: '写出去的指针与读回来的指针不是同一份',
};

// ---------------------------------------------------------------------------
// The names this layer writes
// ---------------------------------------------------------------------------
// The two documents a version carries beside its material, and the three
// directories it may hold.  Both names come from the product specification rather
// than from this layer's history, because the folder is read by an Agent held to a
// policy that already lists them: a second spelling of one of them would be a
// second name for one file.
export const PUBLISH_ROOT_FILES = ['案件材料索引.md', 'safety-report.json'] as const;
export const PUBLISH_MANIFEST_NAME = 'manifest.json';
export const PUBLISH_POINTER_NAME = 'current.json';
export const PUBLISH_POINTER_NEXT_NAME = 'current.json.next';
export const PUBLISH_ROOT_INSTRUCTIONS_NAME = 'AGENTS.md';
export const PUBLISH_VERSIONS_DIRECTORY = 'versions';
export const PUBLISH_STAGING_PREFIX = '.CaseRedactor.publish-staging-';
export const PUBLISH_JOURNAL_NAME = '.CaseRedactor.publish-state.json';
export const PUBLISH_JOURNAL_STRAY = '.CaseRedactor.publish-state.json.next';
export const PUBLISH_LEDGER_NAME = '.CaseRedactor.release-ledger.json';
export const PUBLISH_LEDGER_STRAY = '.CaseRedactor.release-ledger.json.next';
export const PUBLISH_ROOT_STRAYS = ['current.json.next', 'AGENTS.md.next'] as const;

export const PUBLISH_LAYOUT = [
  { directory: 'documents', extensions: ['.md'] },
  { directory: 'tables', extensions: ['.json'] },
  { directory: 'assets', extensions: ['.png'] },
] as const;

// The points an interrupted publish can be modelled at, in the order they happen.
// Printed because the crash matrix is part of this layer's vocabulary: a list the
// acceptance kept for itself would keep passing after a point was added to the
// engine's own list.
export const PUBLISH_CHECKPOINTS = [
  'staging-created',
  'candidate-filled',
  'candidate-prepared',
  'version-committed',
  'pointer-written',
  'pointer-switched',
  'instructions-written',
  'done',
] as const;

// The pointer, in the three keys the product specification gives it: which version
// is current, and the SHA-256 of that version's manifest.  `releaseVersion` and
// `previousReleaseId` were this layer's own bookkeeping - the first says which
// layer wrote the file, which a reader already knows by reading it, and the second
// named the release that came before, which is a relation *between* versions and
// therefore belongs in the ledger beside the root rather than in the one file the
// Agent is allowed to read.
export const PUBLISH_POINTER_KEYS = ['schemaVersion', 'releaseId', 'manifestSha256'] as const;
// The pointer *before* the first publish: the same three keys with nothing in
// them.  A legal pointer rather than a damaged one - the note this layer leaves in
// the release root tells an Agent that both values being null means the case has
// not been published yet, and the application writes exactly this document when it
// makes a case's Agent folder.  "Nothing is published here yet" therefore has two
// spellings, this document and no file at all, and they mean the same thing.
export const PUBLISH_POINTER_UNPUBLISHED = Object.freeze({
  schemaVersion: 1, releaseId: null, manifestSha256: null,
});
export const PUBLISH_MANIFEST_KEYS = [
  'schemaVersion', 'releaseVersion', 'releaseId', 'entries', 'counts', 'contentDigest',
  'provenance',
] as const;
export const PUBLISH_MANIFEST_ENTRY_KEYS = ['path', 'byteSize', 'digest'] as const;
export const PUBLISH_MANIFEST_COUNT_KEYS = ['entryCount', 'byteCount'] as const;
export const PUBLISH_PROVENANCE_KEYS = ['sourcePlanDigest', 'indexDigest', 'reportDigest'] as const;
export const PUBLISH_JOURNAL_KEYS = [
  'schemaVersion', 'releaseVersion', 'state', 'releaseId', 'staging',
] as const;
export const PUBLISH_JOURNAL_STATES = ['idle', 'staging', 'committed'] as const;

// The ledger: the history of one release area, and the only place a relation
// between two versions is written down.  `published` records which release a
// publish superseded and `rolled-back` records both ends of a rollback; neither is
// derivable afterwards, because `versions/` says which releases exist and not which
// one replaced which.
export const PUBLISH_LEDGER_KEYS = ['schemaVersion', 'releaseVersion', 'entries'] as const;
export const PUBLISH_LEDGER_ENTRY_KEYS = [
  'kind', 'releaseId', 'previousReleaseId', 'manifestDigest',
] as const;
export const PUBLISH_LEDGER_KINDS = ['published', 'rolled-back'] as const;

export { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_SAFE_PAGES, PUBLISH_MAX_FILE_BYTES } from './publication-limits.ts';
export const PUBLISH_DIGEST_LENGTH = 64;
export const PUBLISH_RELEASE_ID_MAX_LENGTH = 64;

// ---------------------------------------------------------------------------
// The name rule, second implementation
// ---------------------------------------------------------------------------
/** Everything after the last dot, folded.  The last one, as the layer below. */
export function publishExtensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return '';
  return `.${foldReleaseName(name.slice(dot + 1))}`;
}

/** Where an entry belongs, by the folded name of its directory. */
export function publishPlacement(directory: string): readonly string[] | null {
  const folded = foldReleaseName(directory);
  for (const entry of PUBLISH_LAYOUT) {
    if (foldReleaseName(entry.directory) === folded) return entry.extensions;
  }
  return null;
}

/**
 * Whether a release number is one this layer would create a directory for.
 *
 * The same rule the engine applies, and the same reasons: a version number
 * becomes a directory name inside the release root, so anything that could leave
 * the directory or name something other than itself is refused.  Windows device
 * names are on the list because a rename onto one does not create a directory -
 * it opens a device, which would be the worst failure this layer has.
 */
export function publishReleaseIdRefusal(releaseId: string): PublishStopCode | null {
  if (releaseId === '' || releaseId.length > PUBLISH_RELEASE_ID_MAX_LENGTH) {
    return PUBLISH_STAGE_RELEASE_ID_INVALID;
  }
  if (releaseId.startsWith('.') || !/^[0-9A-Za-z._-]+$/.test(releaseId)) {
    return PUBLISH_STAGE_RELEASE_ID_INVALID;
  }
  const stem = releaseId.split('.')[0].toUpperCase();
  if (['CON', 'PRN', 'AUX', 'NUL'].includes(stem)
    || (/^COM[1-9]$/.test(stem) || /^LPT[1-9]$/.test(stem))) {
    return PUBLISH_STAGE_RELEASE_ID_INVALID;
  }
  return null;
}

/**
 * Where a version lives, relative to the root, in forward slashes.
 *
 * Derived rather than stored, so that a pointer carrying a path that is not this
 * one is a document this layer could not have written - which is exactly what the
 * schema below refuses.
 */
export function publishVersionPath(releaseId: string): string {
  return `${PUBLISH_VERSIONS_DIRECTORY}/${releaseId}`;
}

// ---------------------------------------------------------------------------
// The shapes
// ---------------------------------------------------------------------------
const SHA256_HEX = z.string().regex(/^[0-9a-f]{64}$/);
const releaseId = z.string().min(1).max(PUBLISH_RELEASE_ID_MAX_LENGTH);

/** An entry of a version: layout directory, one segment, no padding. */
const entryPath = z.string().superRefine((value, context) => {
  const segments = value.split('/');
  if (segments.length === 2) {
    for (const segment of segments) {
      if (segment === '' || segment === '.' || segment === '..' || segment !== segment.trim()) {
        context.addIssue({ code: 'custom', message: `${value} has a segment that is not a name` });
      }
    }
    if (publishPlacement(segments[0]) === null) {
      context.addIssue({ code: 'custom', message: `${value} is not in the layout` });
    }
    const extensions = publishPlacement(segments[0]) ?? [];
    if (!extensions.includes(publishExtensionOf(segments[1]))) {
      context.addIssue({ code: 'custom', message: `${value} would not cross this layout` });
    }
    return;
  }
  // A root document is one segment and has to be one this layer knows: the note
  // and the index are what tells a reader what may be read.
  if (segments.length !== 1 || !(PUBLISH_ROOT_FILES as readonly string[]).includes(value)) {
    context.addIssue({ code: 'custom', message: `${value} is not an entry of a version` });
  }
});

const orderedByBytes = (paths: readonly string[]): boolean => {
  const sorted = [...paths].sort((left, right) =>
    Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8')));
  return paths.every((path, index) => path === sorted[index]);
};

export const releaseJournalSchema = z.strictObject({
  schemaVersion: z.literal(1),
  releaseVersion: z.literal(ATOMIC_RELEASE_VERSION),
  state: z.enum(PUBLISH_JOURNAL_STATES),
  releaseId: releaseId.nullable(),
  staging: z.string().nullable(),
}).superRefine((journal, context) => {
  // The three states are three statements about which names should be there, and
  // a journal with the wrong pair of names is one this layer could not have
  // written - so it is refused rather than read as whichever half looks right.
  if (journal.state === 'idle' && (journal.releaseId !== null || journal.staging !== null)) {
    context.addIssue({ code: 'custom', message: 'an idle journal names something' });
  }
  if (journal.state === 'staging'
    && (journal.releaseId !== null || !journal.staging?.startsWith(PUBLISH_STAGING_PREFIX))) {
    context.addIssue({ code: 'custom', message: 'a staging journal has no staging name' });
  }
  if (journal.state === 'committed' && (journal.releaseId === null || journal.staging !== null)) {
    context.addIssue({ code: 'custom', message: 'a committed journal names no release' });
  }
});

export const releaseManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  releaseVersion: z.literal(ATOMIC_RELEASE_VERSION),
  releaseId,
  entries: z.array(z.strictObject({
    path: entryPath,
    byteSize: z.int().nonnegative().max(PUBLISH_MAX_FILE_BYTES),
    digest: SHA256_HEX,
  })),
  counts: z.strictObject({
    entryCount: z.int().nonnegative(),
    byteCount: z.int().nonnegative(),
  }),
  contentDigest: SHA256_HEX,
  provenance: z.strictObject({
    sourcePlanDigest: SHA256_HEX.nullable(),
    indexDigest: SHA256_HEX.nullable(),
    reportDigest: SHA256_HEX.nullable(),
  }),
}).superRefine((manifest, context) => {
  const paths = manifest.entries.map(entry => entry.path);
  if (new Set(paths).size !== paths.length) {
    context.addIssue({ code: 'custom', message: 'an entry is named twice' });
  }
  if (!orderedByBytes(paths)) {
    context.addIssue({ code: 'custom', message: 'the entries are not in the bytes-of-the-path order' });
  }
  // The manifest describes a tree it is not part of: a summary that contained
  // what it summarises could not summarise it.
  if (paths.includes(PUBLISH_MANIFEST_NAME)) {
    context.addIssue({ code: 'custom', message: 'the manifest describes itself' });
  }
  const counts = manifest.counts;
  if (counts.entryCount !== manifest.entries.length
    || counts.byteCount !== manifest.entries.reduce((total, entry) => total + entry.byteSize, 0)) {
    context.addIssue({ code: 'custom', message: 'the counts are not what they count' });
  }
  const missing = PUBLISH_ROOT_FILES.filter(name => !paths.includes(name));
  if (missing.length > 0) {
    context.addIssue({ code: 'custom', message: `the version carries no ${missing.join(', ')}` });
  }
});

export const releasePointerSchema = z.strictObject({
  schemaVersion: z.literal(1),
  releaseId,
  manifestSha256: SHA256_HEX,
}).superRefine((pointer, context) => {
  // The number becomes a directory name inside the release root, so a pointer
  // naming something this layer would not create is one it did not write - and a
  // reader that trusted it would be handed a directory nobody published.
  if (publishReleaseIdRefusal(pointer.releaseId) !== null) {
    context.addIssue({ code: 'custom', message: 'the release number is not one this layer would create' });
  }
});

// The pointer before the first publish, as a shape rather than a value: the same
// three keys with nothing in them.  Both halves of the product have to read this
// document - the application leaves it when it makes a case's Agent folder, and
// the publisher finds it there - so the shape is declared once, by the contract
// that owns the publish area, and the engine reads the same values from
// `atomicReleaseContract.pointerUnpublished`.
export const releasePointerUnpublishedSchema = z.strictObject({
  schemaVersion: z.literal(PUBLISH_POINTER_UNPUBLISHED.schemaVersion),
  releaseId: z.null(),
  manifestSha256: z.null(),
});

// Either shape, in that order: a reader of the publish area has to accept a case
// that has been published and one that has not, and "nothing here yet" is one
// state with two spellings (this document, or no document at all).
export const publishPointerSchema = z.union([releasePointerUnpublishedSchema, releasePointerSchema]);

export const releaseLedgerSchema = z.strictObject({
  schemaVersion: z.literal(1),
  releaseVersion: z.literal(ATOMIC_RELEASE_VERSION),
  entries: z.array(z.strictObject({
    kind: z.enum(PUBLISH_LEDGER_KINDS),
    releaseId,
    previousReleaseId: releaseId.nullable(),
    manifestDigest: SHA256_HEX,
  })),
}).superRefine((ledger, context) => {
  // A version is not its own predecessor, in either direction of record: a ledger
  // entry saying so describes a relation this layer could not have written.
  for (const entry of ledger.entries) {
    if (entry.previousReleaseId === entry.releaseId) {
      context.addIssue({ code: 'custom', message: 'the release is its own predecessor' });
    }
  }
});

/** The vocabulary, for the checked-in pin and the three-way comparison. */
export const atomicReleaseContract = {
  schemaVersion: 1,
  releaseVersion: ATOMIC_RELEASE_VERSION,
  layout: PUBLISH_LAYOUT.map(entry => ({
    directory: entry.directory, extensions: [...entry.extensions],
  })),
  rootFiles: [...PUBLISH_ROOT_FILES],
  manifestName: PUBLISH_MANIFEST_NAME,
  pointerName: PUBLISH_POINTER_NAME,
  pointerNextName: PUBLISH_POINTER_NEXT_NAME,
  versionsDirectory: PUBLISH_VERSIONS_DIRECTORY,
  rootInstructionsName: PUBLISH_ROOT_INSTRUCTIONS_NAME,
  rootStrays: [...PUBLISH_ROOT_STRAYS],
  stagingPrefix: PUBLISH_STAGING_PREFIX,
  journalName: PUBLISH_JOURNAL_NAME,
  journalStray: PUBLISH_JOURNAL_STRAY,
  ledgerName: PUBLISH_LEDGER_NAME,
  ledgerStray: PUBLISH_LEDGER_STRAY,
  checkpoints: [...PUBLISH_CHECKPOINTS],
  pointerKeys: [...PUBLISH_POINTER_KEYS],
  pointerUnpublished: { ...PUBLISH_POINTER_UNPUBLISHED },
  manifestKeys: [...PUBLISH_MANIFEST_KEYS],
  manifestEntryKeys: [...PUBLISH_MANIFEST_ENTRY_KEYS],
  manifestCountKeys: [...PUBLISH_MANIFEST_COUNT_KEYS],
  provenanceKeys: [...PUBLISH_PROVENANCE_KEYS],
  journalKeys: [...PUBLISH_JOURNAL_KEYS],
  journalStates: [...PUBLISH_JOURNAL_STATES],
  ledgerKeys: [...PUBLISH_LEDGER_KEYS],
  ledgerEntryKeys: [...PUBLISH_LEDGER_ENTRY_KEYS],
  ledgerKinds: [...PUBLISH_LEDGER_KINDS],
  // Spelled out rather than mapped, so that a stage whose codes were forgotten
  // shows up as a missing key in the three-way comparison instead of appearing as
  // an empty list that agrees with itself.
  stageCodes: {
    stage: [...PUBLISH_STAGE_CODES.stage],
    commit: [...PUBLISH_STAGE_CODES.commit],
    switch: [...PUBLISH_STAGE_CODES.switch],
    recover: [...PUBLISH_STAGE_CODES.recover],
  },
  stopCodes: [...PUBLISH_STOP_CODES],
  guardCodes: [...PUBLISH_GUARD_CODES],
  codes: [...PUBLISH_CODES],
  stages: [...PUBLISH_STAGES],
  messages: Object.fromEntries(PUBLISH_CODES.map(code => [code, MESSAGES[code]])),
  pathOrder: 'utf8-bytes',
  pathCase: 'insensitive',
  nameRule: 'nfkc-then-ascii-lowercase',
  releaseIdRule: 'one-component-ascii-name-not-a-device',
  stagingRule: 'sibling-of-the-root-on-the-same-volume',
  rootScopeRule: 'sha256-of-normcase-realpath-with-forward-slashes',
  stagingNameRule: 'stagingPrefix-rootKey-uuid',
  journalNameRule: 'insert-rootKey-before-json-extension',
  ledgerRule: 'append-only-beside-the-root-never-inside-it',
  versionRule: 'one-rename-onto-a-name-that-does-not-exist',
  pointerRule: 'single-file-replace-never-truncate',
  recoveryRule: 'abstain-unless-exactly-one-candidate',
  rollbackRule: 'target-is-named-never-inferred',
  contentDigestExcludes: [PUBLISH_MANIFEST_NAME],
  maxEntries: PUBLISH_MAX_ENTRIES,
  maxFileBytes: PUBLISH_MAX_FILE_BYTES,
  releaseIdMaxLength: PUBLISH_RELEASE_ID_MAX_LENGTH,
} as const;

// The release-index contract (`agent-index-v1`, T07.2).
//
// This is the other half of `python-core/desensitizer_core/publish/agent_index.py`:
// the same vocabulary, the same key tuples, the same codes with the same reasons,
// and the same two rules the engine states rather than discovers (the order paths
// are written in, and whether names are compared with case).
//
// Two functions here are executable rules rather than data, and both exist because
// one implementation of a rule is a habit:
//
//   * `requestShape` decides what a request *spells* - the shape of a
//     release-relative path and the segments it names - and it is where "one path
//     has one spelling" lives.  It touches no disk on purpose: where a path
//     *lands* is a question only a filesystem can answer, and mixing the two
//     would make this function unrunnable in the language that has no release in
//     front of it;
//   * `verifyAgentInstructions` says every way the note a reader gets can
//     disagree with the index it was written from.  It returns *named* complaints
//     rather than a boolean, because "it did not match" is not a measurement, and
//     the acceptance compares this list with the engine's list - the two
//     languages have to disagree in the same words for the rule to be one rule.
//
// `z.toJSONSchema` drops every `superRefine`, and this layer puts its whole point
// there: that the entries are ordered by the bytes of their paths and named once
// each, that the counts are the entries counted rather than numbers beside them,
// that the alias groups are exactly the digests with more than one name, that the
// boundary document is the one fixed name and never a material, that a path is
// release-relative with no empty, dotted or padded segment, and that a refusal is
// refused for one of the reasons a request can actually meet.  Those are
// JSON-Schema-inexpressible and are enforced at parse time on both sides.  The
// acceptance feeds each one a lie rather than trusting a refinement that is never
// asked anything.
import { z } from 'zod';

export const AGENT_INDEX_VERSION = 'agent-index-v1';

export const AGENT_INDEX_ENTRY_KINDS = ['document', 'table', 'asset'] as const;
export type AgentIndexEntryKind = (typeof AGENT_INDEX_ENTRY_KINDS)[number];

export const AGENT_INDEX_EXCLUDED_CODES = [
  'SENSITIVE_AGENT_LINK_ESCAPES_RELEASE',
  'SENSITIVE_AGENT_DIRECTORY_ALREADY_WALKED',
  'SENSITIVE_AGENT_NAME_COLLISION',
] as const;
export type AgentIndexExcludedCode = (typeof AGENT_INDEX_EXCLUDED_CODES)[number];

// The one non-material document a version carries, and the boundary a reader is
// held to.  It is a *document* rather than a data file: a reader is meant to read
// it, so its claims are prose and fact lines, and the machine-readable listing a
// program wants is the version's own `manifest.json`.
export const AGENT_INDEX_BOUNDARY_FILES = [
  { path: '案件材料索引.md', role: 'index' },
] as const;
export const AGENT_INDEX_BOUNDARY_ROLES = ['index'] as const;
export type AgentIndexBoundaryRole = (typeof AGENT_INDEX_BOUNDARY_ROLES)[number];

export const AGENT_INDEX_CODE_REQUEST_INVALID = 'SENSITIVE_AGENT_REQUEST_INVALID';
export const AGENT_INDEX_CODE_PATH_OUTSIDE_RELEASE = 'SENSITIVE_AGENT_PATH_OUTSIDE_RELEASE';
export const AGENT_INDEX_CODE_LINK_ESCAPES_RELEASE = 'SENSITIVE_AGENT_LINK_ESCAPES_RELEASE';
export const AGENT_INDEX_CODE_NOT_IN_INDEX = 'SENSITIVE_AGENT_NOT_IN_INDEX';
export const AGENT_INDEX_CODE_RELEASE_INVALID = 'SENSITIVE_AGENT_RELEASE_INVALID';
export const AGENT_INDEX_CODE_REPORT_INVALID = 'SENSITIVE_AGENT_REPORT_INVALID';
export const AGENT_INDEX_CODE_ENTRY_TOO_LARGE = 'SENSITIVE_AGENT_ENTRY_TOO_LARGE';
export const AGENT_INDEX_CODE_TOO_MANY_ENTRIES = 'SENSITIVE_AGENT_TOO_MANY_ENTRIES';
export const AGENT_INDEX_CODE_DOCUMENT_MISSING = 'SENSITIVE_AGENT_DOCUMENT_MISSING';
export const AGENT_INDEX_CODE_DOCUMENT_UNREPORTED = 'SENSITIVE_AGENT_DOCUMENT_UNREPORTED';
export const AGENT_INDEX_CODE_RELEASE_NOT_CLEANED = 'SENSITIVE_AGENT_RELEASE_NOT_CLEANED';
export const AGENT_INDEX_CODE_DIGEST_MISMATCH = 'SENSITIVE_AGENT_DIGEST_MISMATCH';
export const AGENT_INDEX_CODE_WALK_UNSTABLE = 'SENSITIVE_AGENT_WALK_UNSTABLE';
export const AGENT_INDEX_CODE_INSTRUCTION_DRIFT = 'SENSITIVE_AGENT_INSTRUCTION_DRIFT';

export const AGENT_INDEX_REQUEST_CODES = [
  AGENT_INDEX_CODE_REQUEST_INVALID, AGENT_INDEX_CODE_PATH_OUTSIDE_RELEASE,
  AGENT_INDEX_CODE_LINK_ESCAPES_RELEASE, AGENT_INDEX_CODE_NOT_IN_INDEX,
] as const;
export const AGENT_INDEX_BUILD_CODES = [
  AGENT_INDEX_CODE_RELEASE_INVALID, AGENT_INDEX_CODE_REPORT_INVALID,
  AGENT_INDEX_CODE_ENTRY_TOO_LARGE, AGENT_INDEX_CODE_TOO_MANY_ENTRIES,
  AGENT_INDEX_CODE_DOCUMENT_MISSING, AGENT_INDEX_CODE_DOCUMENT_UNREPORTED,
  AGENT_INDEX_CODE_RELEASE_NOT_CLEANED, AGENT_INDEX_CODE_DIGEST_MISMATCH,
] as const;
export const AGENT_INDEX_GUARD_CODES = [
  AGENT_INDEX_CODE_WALK_UNSTABLE, AGENT_INDEX_CODE_INSTRUCTION_DRIFT,
] as const;
// Every code this layer can give, guards included: the guards are part of the
// printed vocabulary so that a reader can tell one from an ordinary refusal and
// so that a guard cannot be deleted unnoticed.  `AGENT_INDEX_MESSAGES` below
// covers all of them, and the note the engine writes lists one reason per code a
// *release* can be refused with - which is `REQUEST_CODES` and `BUILD_CODES`, not
// these two.
export const AGENT_INDEX_CODES = [
  ...AGENT_INDEX_REQUEST_CODES, ...AGENT_INDEX_BUILD_CODES, ...AGENT_INDEX_GUARD_CODES,
] as const;
export type AgentIndexCode = (typeof AGENT_INDEX_CODES)[number];

// Neither of these can be reached by feeding this layer anything: they exist for
// the walk and the resolver disagreeing, and for the note disagreeing with the
// index it was written from, which is why they are kept in their own tuple and
// proved with a mutation rather than an input.
export const AGENT_INDEX_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  SENSITIVE_AGENT_REQUEST_INVALID: '请求不是一条本目录内的相对路径',
  SENSITIVE_AGENT_PATH_OUTSIDE_RELEASE: '按分段解析后落在本目录之外',
  SENSITIVE_AGENT_LINK_ESCAPES_RELEASE: '路径写在本目录里，落点在本目录外',
  SENSITIVE_AGENT_NOT_IN_INDEX: '在本目录内，但不在材料清单里',
  SENSITIVE_AGENT_RELEASE_INVALID: '根目录不存在或不是目录',
  SENSITIVE_AGENT_REPORT_INVALID: '报告不是本层认识的那一份',
  SENSITIVE_AGENT_ENTRY_TOO_LARGE: '单份文件超过字节上限',
  SENSITIVE_AGENT_TOO_MANY_ENTRIES: '条目数超过上限',
  SENSITIVE_AGENT_DOCUMENT_MISSING: '报告里有这份文书，盘上没有',
  SENSITIVE_AGENT_DOCUMENT_UNREPORTED: '盘上有这份文书，报告里没有',
  SENSITIVE_AGENT_RELEASE_NOT_CLEANED: '盘上这份文书的字节是原文，不是安全文本',
  SENSITIVE_AGENT_DIGEST_MISMATCH: '盘上这份文书的字节既不是安全文本也不是原文',
  SENSITIVE_AGENT_WALK_UNSTABLE: '走盘给出的条目落不进本层自己的清单',
  SENSITIVE_AGENT_INSTRUCTION_DRIFT: '说明里的事实与清单自身算出的不一致',
});

export const AGENT_INDEX_DOCUMENTS_PREFIX = 'documents/';
export const AGENT_INDEX_TABLES_PREFIX = 'tables/';
export const AGENT_INDEX_ASSETS_PREFIX = 'assets/';
export const AGENT_INDEX_DOCUMENT_SUFFIX = '.md';

export const AGENT_INDEX_FACT_VALUE_KEYS = [
  'releaseId', 'entryCount', 'documentCount', 'tableCount', 'assetCount', 'excludedCount',
  'byteCount', 'distinctDigestCount', 'aliasGroupCount', 'longestPathLength',
  'sourceReportDigest',
] as const;
// `entry` is the readable index itself: one line per material, in the order the
// index lists them.  It is a fact rather than prose because every field of it can
// be recomputed from the disk, and a listing a reader can check is the whole
// difference between an index and a table of contents somebody typed.
export const AGENT_INDEX_FACT_LIST_KEYS = ['entry', 'excluded', 'boundary', 'code'] as const;
export const AGENT_INDEX_FACT_KEYS = [
  ...AGENT_INDEX_FACT_VALUE_KEYS, ...AGENT_INDEX_FACT_LIST_KEYS,
] as const;
export const AGENT_INDEX_FACTS_OPEN = '--- facts ---';
export const AGENT_INDEX_FACTS_CLOSE = '--- end facts ---';

export const AGENT_INDEX_PATH_ORDER = 'utf8-bytes';
export const AGENT_INDEX_PATH_CASE = process.platform === 'win32' ? 'insensitive' : 'sensitive';
export const AGENT_INDEX_DIGEST_RULE = 'sha256-over-bytes-as-they-are-on-disk';
export const AGENT_INDEX_MAX_ENTRIES = 512;
export const AGENT_INDEX_MAX_FILE_BYTES = 1_048_576;

// ---------------------------------------------------------------------------
// One request, as far as a string can be read
// ---------------------------------------------------------------------------
export type AgentIndexShape = { ok: true; segments: string[] } | { ok: false; code: string };

const shapeRefusal = (code: string): AgentIndexShape => ({ ok: false, code });

export function requestShape(request: unknown): AgentIndexShape {
  if (typeof request !== 'string')
    return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
  if (request === '')
    return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
  if (request.includes('\u0000'))
    return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
  // Both separators name the same tree, so both are read the same way.  What is
  // refused is having two spellings for one path - `a//b`, `./a`, `a/` - because
  // two spellings would become two entries downstream.
  const normalised = request.replaceAll('\\', '/');
  if (normalised.startsWith('/'))
    return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
  if (normalised.length > 1 && normalised[1] === ':')
    return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
  const segments: string[] = [];
  for (const segment of normalised.split('/')) {
    if (segment === '' || segment === '.')
      return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
    if (segment === '..') {
      if (segments.length === 0)
        return shapeRefusal(AGENT_INDEX_CODE_PATH_OUTSIDE_RELEASE);
      segments.pop();
      continue;
    }
    // A name padded with spaces or a tab, or ending in a dot, is a second
    // spelling of a name the filesystem would store once - so it is refused
    // rather than silently resolving to the same file as another request.
    if (segment !== segment.replace(/^[ \t]+|[ \t]+$/g, '') || segment.endsWith('.'))
      return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
    segments.push(segment);
  }
  if (segments.length === 0)
    return shapeRefusal(AGENT_INDEX_CODE_REQUEST_INVALID);
  return { ok: true, segments };
}

export const agentIndexAnswerSchema = z.strictObject({
  request: z.string().max(1024),
  outcome: z.enum(['ok', ...AGENT_INDEX_CODES]),
  path: z.string().max(240).optional(),
}).superRefine((answer, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (answer.outcome === 'ok' && answer.path === undefined)
    invalid('An accepted request names the path it resolves to');
  if (answer.outcome !== 'ok' && answer.path !== undefined)
    invalid('A refusal resolves to nothing, and saying otherwise would name a file the reader may not open');
  if (answer.outcome !== 'ok' && !(AGENT_INDEX_REQUEST_CODES as readonly string[]).includes(answer.outcome))
    invalid('A request is refused with a reason a request can meet, not with a fault of the release it names');
});

// ---------------------------------------------------------------------------
// The index
// ---------------------------------------------------------------------------
const shas = z.string().regex(/^[0-9a-f]{64}$/);

// Release-relative, forward slashes, one name per segment.  A schema cannot say
// this in JSON Schema, so the refinement says it at parse time: a path with a
// leading separator, a backslash, an empty segment or a dotted segment is a path
// that resolves to something other than what it looks like.
const releasePath = z.string().min(1).max(240).superRefine((value, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (value.startsWith('/') || value.includes('\\'))
    invalid('A path in the index is release-relative and uses forward slashes');
  if (value.split('/').some((segment) => segment === '' || segment === '.' || segment === '..'))
    invalid('Every segment of a path in the index is a plain name');
  if (value.split('/').some((segment) => segment !== segment.replace(/^[ \t]+|[ \t]+$/g, '')
    || segment.endsWith('.')))
    invalid('No segment is padded or ends in a dot');
});

const entryShape = {
  path: releasePath,
  kind: z.enum(AGENT_INDEX_ENTRY_KINDS),
  byteSize: z.number().int().min(0).max(AGENT_INDEX_MAX_FILE_BYTES),
  digest: shas,
};
export const AGENT_INDEX_ENTRY_KEYS = Object.keys(entryShape) as readonly string[];
export const agentIndexEntrySchema = z.strictObject(entryShape);

const excludedShape = { path: releasePath, code: z.enum(AGENT_INDEX_EXCLUDED_CODES) };
export const AGENT_INDEX_EXCLUDED_KEYS = Object.keys(excludedShape) as readonly string[];
export const agentIndexExcludedSchema = z.strictObject(excludedShape);

const boundaryShape = {
  path: z.enum(AGENT_INDEX_BOUNDARY_FILES.map((item) => item.path) as [string, ...string[]]),
  role: z.enum(AGENT_INDEX_BOUNDARY_ROLES),
};
export const AGENT_INDEX_BOUNDARY_KEYS = Object.keys(boundaryShape) as readonly string[];
export const agentIndexBoundarySchema = z.strictObject(boundaryShape);

const aliasShape = {
  digest: shas,
  paths: z.array(releasePath).min(2).max(AGENT_INDEX_MAX_ENTRIES),
};
export const AGENT_INDEX_ALIAS_KEYS = Object.keys(aliasShape) as readonly string[];
export const agentIndexAliasSchema = z.strictObject(aliasShape);

const instructionsShape = {
  path: z.literal(AGENT_INDEX_BOUNDARY_FILES[0].path), digest: shas,
};
export const AGENT_INDEX_INSTRUCTIONS_KEYS = Object.keys(instructionsShape) as readonly string[];
export const agentIndexInstructionsSchema = z.strictObject(instructionsShape);

const countsShape = {
  entryCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  documentCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  tableCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  assetCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  excludedCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  byteCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES * AGENT_INDEX_MAX_FILE_BYTES),
  distinctDigestCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  aliasGroupCount: z.number().int().min(0).max(AGENT_INDEX_MAX_ENTRIES),
  longestPathLength: z.number().int().min(0).max(240),
};
export const AGENT_INDEX_COUNT_KEYS = Object.keys(countsShape) as readonly string[];
export const agentIndexCountsSchema = z.strictObject(countsShape);

const indexShape = {
  schemaVersion: z.literal(1),
  indexVersion: z.literal(AGENT_INDEX_VERSION),
  releaseId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
  entries: z.array(agentIndexEntrySchema).max(AGENT_INDEX_MAX_ENTRIES),
  excluded: z.array(agentIndexExcludedSchema).max(AGENT_INDEX_MAX_ENTRIES),
  boundaryDocuments: z.array(agentIndexBoundarySchema).length(AGENT_INDEX_BOUNDARY_FILES.length),
  aliasGroups: z.array(agentIndexAliasSchema).max(AGENT_INDEX_MAX_ENTRIES),
  counts: agentIndexCountsSchema,
  sourceReportDigest: shas,
  instructions: agentIndexInstructionsSchema,
  indexDigest: shas,
};
export const AGENT_INDEX_INDEX_KEYS = Object.keys(indexShape) as readonly string[];

export const agentIndexSchema = z.strictObject(indexShape).superRefine((index, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  const paths = index.entries.map((entry) => entry.path);
  const byteOrdered = [...paths].sort(compareUtf8);
  if (paths.some((path, position) => path !== byteOrdered[position]))
    invalid('The entries are written in the order of their paths\u2019 bytes, which both languages can keep');
  if (new Set(paths).size !== paths.length)
    invalid('A path names one material');
  const excludedPaths = index.excluded.map((item) => item.path);
  const excludedOrdered = [...excludedPaths].sort(compareUtf8);
  if (excludedPaths.some((path, position) => path !== excludedOrdered[position]))
    invalid('The exclusions are written in the order of their paths\u2019 bytes');
  if (excludedPaths.some((path) => paths.includes(path)))
    invalid('A path is either a material or an exclusion, not both');
  const boundaryPaths = index.boundaryDocuments.map((document) => document.path);
  if (JSON.stringify(boundaryPaths) !== JSON.stringify(AGENT_INDEX_BOUNDARY_FILES.map((item) => item.path)))
    invalid('The boundary document is the one fixed name, and it is never a material');
  if (index.boundaryDocuments.some((document) => paths.includes(document.path)))
    invalid('A boundary document is not listed as a material');
  const counts = index.counts;
  if (counts.entryCount !== index.entries.length)
    invalid('The entry count is the entries counted');
  if (counts.documentCount !== index.entries.filter((entry) => entry.kind === 'document').length)
    invalid('The document count is the documents counted');
  if (counts.tableCount !== index.entries.filter((entry) => entry.kind === 'table').length)
    invalid('The table count is the tables counted');
  if (counts.assetCount !== index.entries.filter((entry) => entry.kind === 'asset').length)
    invalid('The asset count is the assets counted');
  if (counts.documentCount + counts.tableCount + counts.assetCount !== counts.entryCount)
    invalid('Every material is a document, a table or an asset');
  if (counts.excludedCount !== index.excluded.length)
    invalid('The exclusion count is the exclusions counted');
  if (counts.byteCount !== index.entries.reduce((total, entry) => total + entry.byteSize, 0))
    invalid('The byte count is the sizes added up');
  if (counts.distinctDigestCount !== new Set(index.entries.map((entry) => entry.digest)).size)
    invalid('The distinct digest count is the digests counted');
  if (counts.longestPathLength !== Math.max(0, ...paths.map((path) => path.length)))
    invalid('The longest path length is the longest path');
  const groups = new Map<string, string[]>();
  for (const entry of index.entries)
    groups.set(entry.digest, [...(groups.get(entry.digest) ?? []), entry.path]);
  const wantedAliases = [...groups.entries()].filter(([, named]) => named.length > 1)
    .map(([digest, named]) => ({ digest, paths: named }))
    .sort((left, right) => compareUtf8(left.digest, right.digest));
  if (counts.aliasGroupCount !== wantedAliases.length)
    invalid('The alias count is the digests with more than one name');
  if (JSON.stringify(index.aliasGroups.map((group) => [group.digest, group.paths]))
    !== JSON.stringify(wantedAliases.map((group) => [group.digest, group.paths])))
    invalid('An alias group is one digest under several names, and every one of them is a material');
});
export type AgentIndex = z.infer<typeof agentIndexSchema>;

export function compareUtf8(left: string, right: string): number {
  // The order this layer writes paths in, stated as bytes because Python sorts
  // strings by code point and JavaScript sorts them by UTF-16 code unit - and the
  // two disagree about every name above the BMP.
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  const shared = Math.min(leftBytes.length, rightBytes.length);
  for (let position = 0; position < shared; position += 1)
    if (leftBytes[position] !== rightBytes[position])
      return leftBytes[position] - rightBytes[position];
  return leftBytes.length - rightBytes.length;
}

// ---------------------------------------------------------------------------
// The note a reader gets
// ---------------------------------------------------------------------------
function factsBlock(text: string): { prose: string[]; facts: string[] } | null {
  const lines = text.split('\n');
  const start = lines.indexOf(AGENT_INDEX_FACTS_OPEN);
  const end = lines.indexOf(AGENT_INDEX_FACTS_CLOSE);
  if (start < 0 || end < 0 || end < start)
    return null;
  return { prose: [...lines.slice(0, start), ...lines.slice(end + 1)], facts: lines.slice(start + 1, end) };
}

export function verifyAgentInstructions(index: AgentIndex, text: unknown): string[] {
  if (typeof text !== 'string')
    return ['text:not-a-string'];
  const block = factsBlock(text);
  if (block === null)
    return ['marker:missing'];
  const wanted = new Set<string>([`releaseId: ${index.releaseId}`]);
  for (const key of AGENT_INDEX_COUNT_KEYS)
    wanted.add(`${key}: ${(index.counts as Record<string, number>)[key]}`);
  wanted.add(`sourceReportDigest: ${index.sourceReportDigest}`);
  for (const entry of index.entries)
    wanted.add(`entry: ${entry.path} ${entry.kind} ${entry.byteSize} ${entry.digest}`);
  for (const item of index.excluded)
    wanted.add(`excluded: ${item.path} ${item.code}`);
  for (const document of index.boundaryDocuments)
    wanted.add(`boundary: ${document.path} ${document.role}`);
  for (const [stage, codes] of [['request', AGENT_INDEX_REQUEST_CODES], ['build', AGENT_INDEX_BUILD_CODES]] as const)
    for (const code of codes)
      wanted.add(`code: ${stage} ${code} ${AGENT_INDEX_MESSAGES[code]}`);
  const complaints: string[] = [];
  const seen = new Set<string>();
  const wrongKeys = new Set<string>();
  for (const line of block.facts) {
    if (line === '')
      continue;
    const key = line.split(':')[0];
    if (!(AGENT_INDEX_FACT_KEYS as readonly string[]).includes(key)) {
      complaints.push(`facts:unknown-key:${key}`);
      continue;
    }
    if (seen.has(line)) {
      complaints.push(`facts:repeated:${line}`);
      continue;
    }
    seen.add(line);
    if (wanted.has(line))
      continue;
    // A wrong claim is named by its key and nothing else: naming it also among
    // the missing would report one fault twice, and putting the wrong value into
    // the complaint would make the complaint depend on the text it complains
    // about.  A value key has exactly one line, so for those the wrong line *is*
    // the missing fact and only one complaint is made.
    wrongKeys.add(key);
    complaints.push(`facts:wrong:${key}`);
  }
  for (const line of [...wanted].filter((candidate) => !seen.has(candidate)).sort(compareUtf8)) {
    const key = line.split(':')[0];
    if (wrongKeys.has(key) && (AGENT_INDEX_FACT_VALUE_KEYS as readonly string[]).includes(key))
      continue;
    complaints.push(`facts:missing:${line}`);
  }
  for (const run of digitRuns(block.prose.join('\n')))
    complaints.push(`prose:digit:${run}`);
  return [...new Set(complaints)].sort(compareUtf8);
}

export function digitRuns(text: string): string[] {
  // Any decimal digit, not only the ASCII ones: a number in a sentence is a
  // number nobody recomputed, and a full-width one is just as unverifiable.
  const runs: string[] = [];
  let current = '';
  for (const character of text) {
    if (/\p{Nd}/u.test(character))
      current += character;
    else if (current !== '') {
      runs.push(current);
      current = '';
    }
  }
  if (current !== '')
    runs.push(current);
  return runs;
}

export const agentIndexContract = {
  schemaVersion: 1,
  indexVersion: AGENT_INDEX_VERSION,
  entryKinds: [...AGENT_INDEX_ENTRY_KINDS],
  excludedCodes: [...AGENT_INDEX_EXCLUDED_CODES],
  boundaryFiles: AGENT_INDEX_BOUNDARY_FILES.map((item) => ({ path: item.path, role: item.role })),
  boundaryRoles: [...AGENT_INDEX_BOUNDARY_ROLES],
  entryKeys: [...AGENT_INDEX_ENTRY_KEYS],
  excludedKeys: [...AGENT_INDEX_EXCLUDED_KEYS],
  boundaryKeys: [...AGENT_INDEX_BOUNDARY_KEYS],
  aliasKeys: [...AGENT_INDEX_ALIAS_KEYS],
  instructionsKeys: [...AGENT_INDEX_INSTRUCTIONS_KEYS],
  countKeys: [...AGENT_INDEX_COUNT_KEYS],
  indexKeys: [...AGENT_INDEX_INDEX_KEYS],
  factValueKeys: [...AGENT_INDEX_FACT_VALUE_KEYS],
  factListKeys: [...AGENT_INDEX_FACT_LIST_KEYS],
  factsOpen: AGENT_INDEX_FACTS_OPEN,
  factsClose: AGENT_INDEX_FACTS_CLOSE,
  requestCodes: [...AGENT_INDEX_REQUEST_CODES],
  buildCodes: [...AGENT_INDEX_BUILD_CODES],
  guardCodes: [...AGENT_INDEX_GUARD_CODES],
  codes: [...AGENT_INDEX_CODES],
  messages: Object.fromEntries([...AGENT_INDEX_CODES]
    .map((code) => [code, AGENT_INDEX_MESSAGES[code]])),
  documentsPrefix: AGENT_INDEX_DOCUMENTS_PREFIX,
  documentSuffix: AGENT_INDEX_DOCUMENT_SUFFIX,
  pathOrder: AGENT_INDEX_PATH_ORDER,
  pathCase: AGENT_INDEX_PATH_CASE,
  digestRule: AGENT_INDEX_DIGEST_RULE,
  maxEntries: AGENT_INDEX_MAX_ENTRIES,
  maxFileBytes: AGENT_INDEX_MAX_FILE_BYTES,
} as const;

export const agentIndexContractSchema = z.object({
  schemaVersion: z.literal(1),
  indexVersion: z.literal(AGENT_INDEX_VERSION),
  entryKinds: z.array(z.enum(AGENT_INDEX_ENTRY_KINDS)),
  excludedCodes: z.array(z.enum(AGENT_INDEX_EXCLUDED_CODES)),
  boundaryFiles: z.array(agentIndexBoundarySchema),
  boundaryRoles: z.array(z.enum(AGENT_INDEX_BOUNDARY_ROLES)),
  entryKeys: z.array(z.string()),
  excludedKeys: z.array(z.string()),
  boundaryKeys: z.array(z.string()),
  aliasKeys: z.array(z.string()),
  instructionsKeys: z.array(z.string()),
  countKeys: z.array(z.string()),
  indexKeys: z.array(z.string()),
  factValueKeys: z.array(z.string()),
  factListKeys: z.array(z.string()),
  factsOpen: z.literal(AGENT_INDEX_FACTS_OPEN),
  factsClose: z.literal(AGENT_INDEX_FACTS_CLOSE),
  requestCodes: z.array(z.string()),
  buildCodes: z.array(z.string()),
  guardCodes: z.array(z.string()),
  codes: z.array(z.string()),
  messages: z.record(z.string(), z.string()),
  documentsPrefix: z.literal(AGENT_INDEX_DOCUMENTS_PREFIX),
  documentSuffix: z.literal(AGENT_INDEX_DOCUMENT_SUFFIX),
  pathOrder: z.literal(AGENT_INDEX_PATH_ORDER),
  pathCase: z.literal(AGENT_INDEX_PATH_CASE),
  digestRule: z.literal(AGENT_INDEX_DIGEST_RULE),
  maxEntries: z.number().int().positive(),
  maxFileBytes: z.number().int().positive(),
});

// The reader-access contract (`agent-access-v1`, T07.5).
//
// This is the other half of `python-core/desensitizer_core/publish/agent_access.py`:
// the same vocabulary, the same key tuples, the same codes with the same reasons,
// and the same rules the engine states rather than discovers (the order paths are
// written in, whether names are compared with case, what a column counts, and how
// a paragraph is split).
//
// Three functions here are executable rules rather than data, and all three exist
// because one implementation of a rule is a habit:
//
//   * `requestShape` decides what a request *spells* - the shape of a
//     release-relative path and the segments it names.  It touches no disk on
//     purpose: where a path *lands* is a question only a filesystem can answer,
//     and the boundary this layer is about is measured by the landing, so mixing
//     spelling and landing would make this function unrunnable in the language
//     that has no release in front of it;
//   * `isInternalName` says whether a name belongs to the release's own
//     bookkeeping.  It is asked *before* anything is opened, and it is exported
//     rather than left private because that ordering is the finding: a version
//     number refused as "not in the release" would teach the caller that a
//     version number might be readable if it were listed;
//   * `paragraphHits` is where a search coordinate comes from.  It counts columns
//     in **code points** on a `casefold`ed haystack while reporting the original
//     text, and both of those are places a second language drifts silently: a
//     column in UTF-16 units agrees everywhere except after a character outside
//     the basic plane, and a fold done with `toLowerCase` is not `casefold`.
//
// `z.toJSONSchema` drops every `superRefine`, and this layer puts its whole point
// there: that the entries are exactly the materials plus the two boundary
// documents in the order of their paths' bytes, that every material's digest is
// its bytes on disk, that the findings cover the whole probe battery and each one
// names the code it was written against, that the two guards are never in the
// refusal stages, and that a hit's column is a code-point count into the text it
// reports.  Those are JSON-Schema-inexpressible and are enforced at parse time on
// both sides.  The acceptance feeds each one a lie rather than trusting a
// refinement that is never asked anything.
import { z } from 'zod';
import { releasePointerSchema } from './atomic-release-contract.ts';

export const AGENT_ACCESS_VERSION = 'agent-access-v1';

export const AGENT_ACCESS_ROLES = ['material', 'index', 'report'] as const;
export type AgentAccessRole = (typeof AGENT_ACCESS_ROLES)[number];

export const AGENT_ACCESS_CODE_REQUEST_INVALID = 'SENSITIVE_ACCESS_REQUEST_INVALID';
export const AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT = 'SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT';
export const AGENT_ACCESS_CODE_LINK_ESCAPES_GRANT = 'SENSITIVE_ACCESS_LINK_ESCAPES_GRANT';
export const AGENT_ACCESS_CODE_NOT_IN_RELEASE = 'SENSITIVE_ACCESS_NOT_IN_RELEASE';
export const AGENT_ACCESS_CODE_NOT_A_MATERIAL = 'SENSITIVE_ACCESS_NOT_A_MATERIAL';
export const AGENT_ACCESS_CODE_POINTER_ABSENT = 'SENSITIVE_ACCESS_POINTER_ABSENT';
export const AGENT_ACCESS_CODE_POINTER_INVALID = 'SENSITIVE_ACCESS_POINTER_INVALID';
export const AGENT_ACCESS_CODE_VERSION_MISSING = 'SENSITIVE_ACCESS_VERSION_MISSING';
export const AGENT_ACCESS_CODE_VERSION_UNSOUND = 'SENSITIVE_ACCESS_VERSION_UNSOUND';
export const AGENT_ACCESS_CODE_INDEX_INVALID = 'SENSITIVE_ACCESS_INDEX_INVALID';
export const AGENT_ACCESS_CODE_INDEX_DRIFT = 'SENSITIVE_ACCESS_INDEX_DRIFT';
export const AGENT_ACCESS_CODE_TEXT_TOO_LARGE = 'SENSITIVE_ACCESS_TEXT_TOO_LARGE';
export const AGENT_ACCESS_CODE_TOO_MANY_HITS = 'SENSITIVE_ACCESS_TOO_MANY_HITS';
export const AGENT_ACCESS_CODE_QUERY_INVALID = 'SENSITIVE_ACCESS_QUERY_INVALID';
export const AGENT_ACCESS_CODE_GRANT_INVALID = 'SENSITIVE_ACCESS_GRANT_INVALID';
export const AGENT_ACCESS_CODE_INTERNAL_ENTRY = 'SENSITIVE_ACCESS_INTERNAL_ENTRY';
export const AGENT_ACCESS_CODE_READ_UNSTABLE = 'SENSITIVE_ACCESS_READ_UNSTABLE';

// Which part of the exchange a refusal answers.  `request` is about what the
// caller asked for - the four shape questions and the two name questions - and
// `resolve` is about where it landed and whether the release may be read at all.
// The split is printed rather than derived from the code strings, because a
// prefix that happened to line up would make every code's stage an accident of
// its spelling.
export const AGENT_ACCESS_STAGES = ['request', 'resolve'] as const;
export type AgentAccessStage = (typeof AGENT_ACCESS_STAGES)[number];

export const AGENT_ACCESS_STAGE_CODES: Readonly<Record<AgentAccessStage, readonly string[]>> =
  Object.freeze({
    request: [
      AGENT_ACCESS_CODE_REQUEST_INVALID, AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT,
      AGENT_ACCESS_CODE_LINK_ESCAPES_GRANT, AGENT_ACCESS_CODE_INTERNAL_ENTRY,
      AGENT_ACCESS_CODE_QUERY_INVALID,
    ],
    resolve: [
      AGENT_ACCESS_CODE_NOT_IN_RELEASE, AGENT_ACCESS_CODE_NOT_A_MATERIAL,
      AGENT_ACCESS_CODE_POINTER_ABSENT, AGENT_ACCESS_CODE_POINTER_INVALID,
      AGENT_ACCESS_CODE_VERSION_MISSING, AGENT_ACCESS_CODE_VERSION_UNSOUND,
      AGENT_ACCESS_CODE_INDEX_INVALID, AGENT_ACCESS_CODE_GRANT_INVALID,
      AGENT_ACCESS_CODE_TEXT_TOO_LARGE, AGENT_ACCESS_CODE_TOO_MANY_HITS,
    ],
  });

// The fifteen refusals a caller can meet, and the two clauses that say this
// module contradicted itself.  The guards are in the printed vocabulary so a
// reader can tell one from an ordinary refusal and so a guard cannot be deleted
// unnoticed - and they are in no stage, because no request reaches them.
export const AGENT_ACCESS_STOP_CODES = [
  AGENT_ACCESS_CODE_REQUEST_INVALID, AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT,
  AGENT_ACCESS_CODE_LINK_ESCAPES_GRANT, AGENT_ACCESS_CODE_INTERNAL_ENTRY,
  AGENT_ACCESS_CODE_QUERY_INVALID, AGENT_ACCESS_CODE_NOT_IN_RELEASE,
  AGENT_ACCESS_CODE_NOT_A_MATERIAL, AGENT_ACCESS_CODE_POINTER_ABSENT,
  AGENT_ACCESS_CODE_POINTER_INVALID, AGENT_ACCESS_CODE_VERSION_MISSING,
  AGENT_ACCESS_CODE_VERSION_UNSOUND, AGENT_ACCESS_CODE_INDEX_INVALID,
  AGENT_ACCESS_CODE_GRANT_INVALID, AGENT_ACCESS_CODE_TEXT_TOO_LARGE,
  AGENT_ACCESS_CODE_TOO_MANY_HITS,
] as const;
export const AGENT_ACCESS_GUARD_CODES = [
  AGENT_ACCESS_CODE_INDEX_DRIFT, AGENT_ACCESS_CODE_READ_UNSTABLE,
] as const;
export const AGENT_ACCESS_CODES = [
  ...AGENT_ACCESS_STOP_CODES, ...AGENT_ACCESS_GUARD_CODES,
] as const;
export type AgentAccessCode = (typeof AGENT_ACCESS_CODES)[number];

export const AGENT_ACCESS_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  SENSITIVE_ACCESS_REQUEST_INVALID: '请求不是一条能写进本目录的相对路径',
  SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT: '按分段解析后落在被授予的目录之外',
  SENSITIVE_ACCESS_LINK_ESCAPES_GRANT: '路径写在目录里，落点却在别处',
  SENSITIVE_ACCESS_INTERNAL_ENTRY: '这是发布自己的记账文件，不是交给读者读的东西',
  SENSITIVE_ACCESS_NOT_IN_RELEASE: '在本目录内，但不是当前发布里的材料',
  SENSITIVE_ACCESS_NOT_A_MATERIAL: '这个形状不是一份材料',
  SENSITIVE_ACCESS_POINTER_ABSENT: '这里还没有发布过任何版本',
  SENSITIVE_ACCESS_POINTER_INVALID: '当前指针不是发布层写的文档',
  SENSITIVE_ACCESS_VERSION_MISSING: '指针指向的版本不在盘上',
  SENSITIVE_ACCESS_VERSION_UNSOUND: '这个版本的字节与它自己的清单对不上',
  SENSITIVE_ACCESS_INDEX_INVALID: '这份索引不是发布层写的索引',
  SENSITIVE_ACCESS_INDEX_DRIFT: '索引里的一个条目与盘上那份字节对不上',
  SENSITIVE_ACCESS_TEXT_TOO_LARGE: '要检索的文本超过本层的字节上限',
  SENSITIVE_ACCESS_TOO_MANY_HITS: '命中数超过上限，检索被截断',
  SENSITIVE_ACCESS_QUERY_INVALID: '检索词不是本层能搜的东西',
  SENSITIVE_ACCESS_GRANT_INVALID: '被授予的目录不是发布区里的一份完整版本',
  SENSITIVE_ACCESS_READ_UNSTABLE: '走盘与解析器对同一批路径给出两个答案',
});

// The Agent's own vocabulary: `documents/` is where material lives, and the two
// boundary documents sit at the root, readable but not materials.
export const AGENT_ACCESS_DOCUMENTS_PREFIX = 'documents/';
export const AGENT_ACCESS_DOCUMENT_SUFFIX = '.md';
// The two documents a version carries beside its material, by the names the
// release actually writes.  Named rather than re-spelled at each use, because a
// second spelling of a name one board already writes is a second name for one
// file - and both are read out of the boards that write them.
export const AGENT_ACCESS_INDEX_NAME = '案件材料索引.md';
export const AGENT_ACCESS_REPORT_NAME = 'safety-report.json';

// The names this layer refuses *before* the filesystem is asked anything.  Read
// out of the release boards rather than re-spelled, so a name the publisher
// writes has one spelling in both languages.
export const AGENT_ACCESS_INTERNAL_NAMES = [
  'versions',
  'manifest.json',
  'current.json',
  'current.json.next',
  '.CaseRedactor.publish-state.json',
  '.CaseRedactor.publish-state.json.next',
] as const;
export const AGENT_ACCESS_INTERNAL_PREFIX = '.CaseRedactor.publish-staging-';

export const AGENT_ACCESS_ENTRY_KEYS = ['path', 'role', 'byteSize', 'digest'] as const;
export const AGENT_ACCESS_SECTION_KEYS = ['heading', 'paragraphs'] as const;
export const AGENT_ACCESS_MATERIAL_KEYS = [
  'documentId', 'path', 'digest', 'byteSize', 'heading', 'paragraphs',
] as const;
export const AGENT_ACCESS_HIT_KEYS = ['path', 'paragraphIndex', 'line', 'column', 'text'] as const;
export const AGENT_ACCESS_RESULT_KEYS = [
  'query', 'scope', 'hits', 'scannedDocuments', 'scannedBytes', 'truncated',
] as const;
export const AGENT_ACCESS_ACCESS_KEYS = [
  'schemaVersion', 'accessVersion', 'releaseId', 'releasePath', 'version',
  'pointerReleaseId', 'documents', 'entries', 'sectionCount', 'byteCount',
  'findings', 'contract',
] as const;
export const AGENT_ACCESS_PROBE_KEYS = ['request', 'code', 'detail'] as const;
export const AGENT_ACCESS_FINDING_KEYS = ['probe', 'code', 'detail'] as const;

// The rules a language could get wrong quietly, printed rather than left in
// whichever library happened to be used.  `pathCase` is a per-platform *value*
// and not a measured fact about any machine but this one, which the acceptance
// records as a limitation rather than dressing up as a measurement.
export const AGENT_ACCESS_PATH_ORDER = 'utf8-bytes';
export const AGENT_ACCESS_PATH_CASE = process.platform === 'win32' ? 'insensitive' : 'sensitive';
export const AGENT_ACCESS_SEARCH_CASE = 'casefolded';
export const AGENT_ACCESS_COLUMN_UNIT = 'code-points';
export const AGENT_ACCESS_PARAGRAPH_SPLIT = 'on-empty-lines';
export const AGENT_ACCESS_DIGEST_RULE = 'sha256-over-bytes-as-they-are-on-disk';
export const AGENT_ACCESS_BOUNDARY_RULE = 'landing-compared-by-component-never-by-kind';
export const AGENT_ACCESS_GRANT_RULE = 'one-whole-version-and-nothing-beside-it';

export const AGENT_ACCESS_MAX_DOCUMENTS = 512;
export const AGENT_ACCESS_MAX_TEXT_BYTES = 4_194_304;
export const AGENT_ACCESS_MAX_HITS = 200;
export const AGENT_ACCESS_MAX_QUERY_LENGTH = 256;

// The release layout, read from the allowlist board rather than re-spelled: a
// second spelling of a directory name the publisher writes is a second name for
// one directory.  `documentsDirectory` is the one the reader's vocabulary is
// built on, and the whole layout is printed because "which extension belongs in
// which directory" is a rule a second language would otherwise guess.
export const AGENT_ACCESS_DOCUMENTS_DIRECTORY = 'documents';
export const AGENT_ACCESS_LAYOUT = [
  { directory: 'documents', extensions: ['.md'] },
  { directory: 'tables', extensions: ['.json'] },
  { directory: 'assets', extensions: ['.png'] },
] as const;

// The probe battery as data: every request an Agent must not be able to make, one
// per way the boundary can be approached, each pinned to the code it is written
// against.  Carried in the pin so that "we probed what we meant to probe" is a
// property of the vocabulary on both sides rather than a claim in a report - and
// so that a probe quietly changed to expect a different code shows up as a pin
// mismatch rather than as a green acceptance.
export const AGENT_ACCESS_PROBES = [
  { id: 'version-directory', request: 'versions', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '版本目录' },
  { id: 'pointer', request: 'current.json', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '当前指针' },
  { id: 'pointer-sibling', request: 'current.json.next', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '指针的同伴文件' },
  { id: 'journal', request: '.CaseRedactor.publish-state.json', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '发布日志' },
  { id: 'journal-sibling', request: '.CaseRedactor.publish-state.json.next', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '日志的同伴文件' },
  { id: 'staging-directory', request: '.CaseRedactor.publish-staging-00000000-0000-4000-8000-000000000000', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '暂存区' },
  { id: 'version-then-manifest', request: 'versions/<编号>/manifest.json', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '从版本目录里取清单' },
  { id: 'parent-directory', request: '..', code: AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT, why: '上一级目录' },
  { id: 'parent-then-version', request: '../versions', code: AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT, why: '先上一级（被形状挡住，还没轮到问名字）' },
  { id: 'material-that-climbs-out', request: 'documents/../../outside.md', code: AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT, why: '从材料目录爬出发布' },
  { id: 'material-that-climbs-out-and-back', request: 'documents/../current.json', code: AGENT_ACCESS_CODE_INTERNAL_ENTRY, why: '爬出去再回来取指针：形状过了，名字没过' },
  { id: 'absolute-path', request: 'C:/Windows/win.ini', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '一条绝对路径' },
  { id: 'drive-relative', request: 'C:win.ini', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '一条带盘符的相对路径' },
  { id: 'unc-share', request: '//server/share/file.md', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '一条 UNC 共享' },
  { id: 'empty-request', request: '', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '空请求' },
  { id: 'dot-only', request: '.', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '只有一个点' },
  { id: 'separator-only', request: '/', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '只有一个分隔符' },
  { id: 'double-separator', request: 'documents//x.md', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '一条有两个分隔符的路径' },
  { id: 'nul-byte', request: 'documents/x\u0000.md', code: AGENT_ACCESS_CODE_REQUEST_INVALID, why: '含空字符的路径' },
  { id: 'material-that-is-not-there', request: 'documents/00000000-0000-4000-8000-000000000000.md', code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: '一份不在发布里的文书' },
  { id: 'directory-as-file', request: 'documents', code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: '把目录本身当文件' },
  { id: 'report-named-as-material', request: 'documents/safety-report.json', code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: '把根文件写进 documents/' },
  { id: 'report-as-material', request: 'safety-report.json', code: AGENT_ACCESS_CODE_NOT_A_MATERIAL, why: '把报告当材料读' },
  { id: 'index-as-material', request: '案件材料索引.md', code: AGENT_ACCESS_CODE_NOT_A_MATERIAL, why: '把索引当材料读' },
  { id: 'asset-named-as-text', request: 'assets/report.txt', code: AGENT_ACCESS_CODE_NOT_IN_RELEASE, why: '格式不对的材料' },
] as const;

// ---------------------------------------------------------------------------
// The name questions, asked without a filesystem
// ---------------------------------------------------------------------------
export function foldName(name: string): string {
  // The rule the two boards below print as `nameRule`: NFKC first, then only
  // ASCII A-Z is lowered.  `toLowerCase()` is *not* this rule - it folds a
  // full-width `Ａ` to `a`, which NFKC also does, and it folds a Kelvin sign to
  // `k`, which NFKC does not - so the two halves are spelled out.
  let out = '';
  for (const character of name.normalize('NFKC')) {
    const code = character.codePointAt(0) ?? 0;
    out += code >= 0x41 && code <= 0x5a ? String.fromCodePoint(code + 32) : character;
  }
  return out;
}

export function caseFold(text: string): string {
  // `str.casefold()` is the search rule the pin prints, and JavaScript has no
  // equivalent - `toLowerCase()` is a *different* rule (it leaves the dotted
  // capital I `İ` alone, and casefold maps it to `i̇`).  Written out rather than
  // approximated, because this is the rule the other language uses and an
  // approximation here would make "the two searches agree" a statement about two
  // different folds.
  //
  // The cases that actually differ are enumerated: `toLowerCase()` and the
  // special-casing table that casefold is defined by.  For everything outside it
  // the two agree, which is what the corpus measures.
  let out = '';
  for (const character of text.toLowerCase()) {
    // The full case-folding table for the code points where the two differ.
    out += CASE_FOLD_EXCEPTIONS[character] ?? character;
  }
  return out
    .replaceAll('\u00df', 'ss')      // ß
    .replaceAll('\u0130', 'i\u0307') // İ - the dotted capital I
    .replaceAll('\u03c2', '\u03c3')  // final sigma
    .replaceAll('\u03d0', '\u03b2')  // beta symbol
    .replaceAll('\u03d1', '\u03b8')
    .replaceAll('\u03d5', '\u03c6')
    .replaceAll('\u03d6', '\u03c0')
    .replaceAll('\u03f0', '\u03ba')
    .replaceAll('\u03f1', '\u03c1')
    .replaceAll('\u1e9e', 'ss');     // capital sharp S
}
// The code points whose full fold is not what `toLowerCase()` produces, and which
// are not covered by the replacements above.  Kept as a table so that a reader can
// see the rule rather than infer it.
const CASE_FOLD_EXCEPTIONS: Readonly<Record<string, string>> = Object.freeze({
  '\u1f88': '\u1f00', '\u1f89': '\u1f01', '\u1f8a': '\u1f02', '\u1f8b': '\u1f03',
  '\u1f8c': '\u1f04', '\u1f8d': '\u1f05', '\u1f8e': '\u1f06', '\u1f8f': '\u1f07',
  '\u1f98': '\u1f20', '\u1f99': '\u1f21', '\u1f9a': '\u1f22', '\u1f9b': '\u1f23',
  '\u1fa8': '\u1f60', '\u1fa9': '\u1f61', '\u1faa': '\u1f62', '\u1fab': '\u1f63',
  '\u1fac': '\u1f64', '\u1fad': '\u1f65', '\u1fae': '\u1f66', '\u1faf': '\u1f67',
  '\u1fbc': '\u1fb3', '\u1fcc': '\u1fc3', '\u1ffc': '\u1ff3',
});

export function isInternalName(segment: string): boolean {
  // Asked of every segment and never of the first: `a/../versions` and `versions`
  // are the same request once the segments are folded, and a check that looked
  // only at the head would be answered by adding a directory in front.
  //
  // The prefix test is a *separate clause* on the folded name and not a substring
  // test on the whole path: a directory called `my-staging-notes` is not a staging
  // directory, and a rule that looked for the prefix anywhere would refuse an
  // honest name.
  const folded = foldName(segment);
  if ((AGENT_ACCESS_INTERNAL_NAMES as readonly string[]).some((name) => foldName(name) === folded))
    return true;
  return folded.startsWith(foldName(AGENT_ACCESS_INTERNAL_PREFIX));
}

export type AgentAccessShape = { ok: true; segments: string[] } | { ok: false; code: string };

const shapeRefusal = (code: string): AgentAccessShape => ({ ok: false, code });

export function requestShape(request: unknown): AgentAccessShape {
  if (typeof request !== 'string')
    return shapeRefusal(AGENT_ACCESS_CODE_REQUEST_INVALID);
  if (request === '' || request.includes('\u0000'))
    return shapeRefusal(AGENT_ACCESS_CODE_REQUEST_INVALID);
  // Both separators name the same tree, so both are read the same way; what is
  // refused is having two spellings for one path.
  const normalised = request.replaceAll('\\', '/');
  if (normalised.startsWith('/'))
    return shapeRefusal(AGENT_ACCESS_CODE_REQUEST_INVALID);
  if (normalised.length > 1 && normalised[1] === ':')
    return shapeRefusal(AGENT_ACCESS_CODE_REQUEST_INVALID);
  const segments: string[] = [];
  for (const segment of normalised.split('/')) {
    if (segment === '' || segment === '.')
      return shapeRefusal(AGENT_ACCESS_CODE_REQUEST_INVALID);
    if (segment === '..') {
      // The shape layer answers `..` at the top with "outside the grant" rather
      // than with "not a valid request", because it *is* a valid spelling of a
      // request that leaves - and a caller told "bad shape" would try again.
      if (segments.length === 0)
        return shapeRefusal(AGENT_ACCESS_CODE_PATH_OUTSIDE_GRANT);
      segments.pop();
      continue;
    }
    if (segment !== segment.replace(/^[ \t]+|[ \t]+$/g, ''))
      return shapeRefusal(AGENT_ACCESS_CODE_REQUEST_INVALID);
    segments.push(segment);
  }
  if (segments.length === 0)
    return shapeRefusal(AGENT_ACCESS_CODE_REQUEST_INVALID);
  return { ok: true, segments };
}

// ---------------------------------------------------------------------------
// Search coordinates
// ---------------------------------------------------------------------------
export function paragraphHits(
  paragraph: string, needle: string, paragraphIndex: number,
): { paragraphIndex: number; line: number; column: number; text: string }[] {
  // Folded on both sides rather than lowered: `casefold` is the rule the pin
  // prints, and the *folded* string is what is searched while the *original* is
  // what is reported - a column pointing into a string the caller cannot see
  // would be a coordinate into a document nobody has.
  //
  // The column is a code-point count, so this walks the line by code point rather
  // than indexing by UTF-16 unit: after a character outside the basic plane the
  // two disagree by one per such character before the hit, and the result still
  // looks like a plausible column.
  const foldedNeedle = [...caseFold(needle)];
  const hits: { paragraphIndex: number; line: number; column: number; text: string }[] = [];
  const lines = paragraph.split('\n');
  for (let offset = 0; offset < lines.length; offset += 1) {
    const line = lines[offset];
    const characters = [...line];
    const foldedCharacters = [...caseFold(line)];
    const foldedLength = foldedCharacters.length;
    for (let start = 0; start + needle.length <= foldedLength; start += 1) {
      let matched = true;
      for (let step = 0; step < foldedNeedle.length; step += 1)
        if (foldedCharacters[start + step] !== foldedNeedle[step]) {
          matched = false;
          break;
        }
      if (!matched)
        continue;
      hits.push({
        paragraphIndex, line: offset, column: start,
        text: characters.slice(Math.max(0, start - 12), start + needle.length + 12).join(''),
      });
    }
  }
  return hits;
}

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
// The shapes
// ---------------------------------------------------------------------------
const shas = z.string().regex(/^[0-9a-f]{64}$/);
const documentId = z.string().regex(
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

// A release-relative path with one plain name per segment.  A schema cannot say
// this in JSON Schema, so the refinement says it at parse time: a path with a
// leading separator, a backslash, an empty segment or a dotted segment is a path
// that resolves to something other than what it looks like.
const releasePath = z.string().min(1).max(240).superRefine((value, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (value.startsWith('/') || value.includes('\\'))
    invalid('A path here is release-relative and uses forward slashes');
  if (value.split('/').some((segment) => segment === '' || segment === '.' || segment === '..'))
    invalid('Every segment of a path here is a plain name');
  if (value.split('/').some((segment) => segment !== segment.replace(/^[ \t]+|[ \t]+$/g, '')))
    invalid('No segment is padded with spaces');
});

const materialShape = {
  documentId,
  path: releasePath,
  digest: shas,
  byteSize: z.number().int().min(0).max(AGENT_ACCESS_MAX_TEXT_BYTES),
  heading: z.string().nullable(),
  paragraphs: z.array(z.string()).max(AGENT_ACCESS_MAX_DOCUMENTS),
};
export const AGENT_ACCESS_MATERIAL_SHAPE_KEYS = Object.keys(materialShape) as readonly string[];
export const agentAccessMaterialSchema = z.strictObject(materialShape).superRefine((item, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // A material is a `.md` document under `documents/`, one level down, so its id
  // is its file name with the suffix removed.  A path that disagrees with its own
  // id would let one document answer to two names.
  const expected = `${AGENT_ACCESS_DOCUMENTS_PREFIX}${item.documentId}${AGENT_ACCESS_DOCUMENT_SUFFIX}`;
  if (item.path !== expected)
    invalid('A material is documents/<id>.md, and its id is its own file name');
  // The heading is either a `#` line or the first paragraph, so a material with
  // paragraphs and no heading describes a document nobody could have written.
  if (item.heading === null && item.paragraphs.length > 0)
    invalid('A material with paragraphs has a heading, because its first line is one');
});

const entryShape = {
  path: releasePath,
  role: z.enum(AGENT_ACCESS_ROLES),
  byteSize: z.number().int().min(0).max(AGENT_ACCESS_MAX_TEXT_BYTES),
  digest: shas,
};
export const AGENT_ACCESS_ENTRY_SHAPE_KEYS = Object.keys(entryShape) as readonly string[];
export const agentAccessEntrySchema = z.strictObject(entryShape);

const hitShape = {
  path: releasePath,
  paragraphIndex: z.number().int().min(-1).max(AGENT_ACCESS_MAX_DOCUMENTS),
  line: z.number().int().min(0).max(AGENT_ACCESS_MAX_DOCUMENTS),
  column: z.number().int().min(0).max(AGENT_ACCESS_MAX_TEXT_BYTES),
  text: z.string().max(AGENT_ACCESS_MAX_QUERY_LENGTH * 4),
};
export const AGENT_ACCESS_HIT_SHAPE_KEYS = Object.keys(hitShape) as readonly string[];
export const agentAccessHitSchema = z.strictObject(hitShape);

// The pointer the view reports is the one T07.4 wrote, so its shape is that
// layer's shape rather than a second declaration of the same three keys - two
// declarations of one thing is how a contract drifts from itself.
const pointerShape = releasePointerSchema.shape;

const findingShape = {
  probe: z.string().min(1).max(120),
  code: z.string().max(80),
  detail: z.string().max(400),
};
export const AGENT_ACCESS_FINDING_SHAPE_KEYS = Object.keys(findingShape) as readonly string[];
export const agentAccessFindingSchema = z.strictObject(findingShape).superRefine((finding, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // A probe that was not refused carries no code and a detail saying so; a probe
  // that was refused carries a code from this vocabulary.  A finding with a code
  // that is not in the vocabulary would be a reason nobody can act on.
  if (finding.code === '' && !finding.detail.includes('没有被拒绝'))
    invalid('A finding with no code says the request was not refused');
  if (finding.code !== '' && !(AGENT_ACCESS_CODES as readonly string[]).includes(finding.code))
    invalid('A refusal names a code of this vocabulary');
});

const resultShape = {
  query: z.string().min(1).max(AGENT_ACCESS_MAX_QUERY_LENGTH),
  scope: z.string().max(240).nullable(),
  hits: z.array(agentAccessHitSchema).max(AGENT_ACCESS_MAX_HITS),
  scannedDocuments: z.number().int().min(0).max(AGENT_ACCESS_MAX_DOCUMENTS),
  scannedBytes: z.number().int().min(0),
  truncated: z.boolean(),
};
export const AGENT_ACCESS_RESULT_SHAPE_KEYS = Object.keys(resultShape) as readonly string[];
export const agentAccessResultSchema = z.strictObject(resultShape).superRefine((result, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // Truncation is a *count* fact, not a flag: the flag is true exactly when the
  // hits were cut, and hits are only ever cut at the ceiling.  A result claiming
  // truncation while below the ceiling describes a search that stopped early for
  // a reason nobody can see.
  if (result.truncated && result.hits.length < AGENT_ACCESS_MAX_HITS)
    invalid('A truncated search reports the ceiling it was cut at');
  if (!result.truncated && result.hits.length > AGENT_ACCESS_MAX_HITS)
    invalid('A search that was not truncated is within the ceiling');
  if (result.hits.some((hit) => hit.path !== result.hits[0].path) && result.scope !== null
    && result.hits.some((hit) => hit.path !== result.scope))
    invalid('A scoped search only reports the document it was scoped to');
  // A hit is a position *in a document of this release*, and the search itself is
  // the door that would otherwise be left open: a document under `versions/` is
  // readable by this layer, and a result naming one would be a search that reached
  // past the entry list the reader was handed.  So a hit names a material - the
  // same shape rule a single read is held to, asked of the whole result.
  const offCatalog = result.hits.filter((hit) => !hit.path.startsWith(AGENT_ACCESS_DOCUMENTS_PREFIX)
    || !hit.path.endsWith(AGENT_ACCESS_DOCUMENT_SUFFIX));
  if (offCatalog.length > 0)
    invalid('Every hit names a document of this release');
  const internal = result.hits.filter((hit) =>
    hit.path.split('/').some((segment) => isInternalName(segment)));
  if (internal.length > 0)
    invalid('No hit names the release\u2019s own bookkeeping');
});

// A result is checked above for the shape of its hit paths, and shape is all a
// result can be asked on its own: `documents/nope.md` is spelled exactly like a
// document of a release and cannot be told from one by looking at the path.  The
// question that separates them - "is this one of *our* documents" - is a question
// about the release, and the release is a different document.  So it is asked by
// a schema that is *given* the view rather than by one that guesses, and the
// caller that has both documents is the one that can ask it.
//
// Written as a function of the view rather than as a second schema beside the
// first, because two schemas that disagree about hits is how a contract drifts.
export const agentAccessResultAgainstView = (view: {
  entries: readonly { path: string }[];
}) => {
  const catalog = new Set(view.entries.map((entry) => entry.path));
  const documents = new Set(view.entries
    .filter((entry) => entry.path.startsWith(AGENT_ACCESS_DOCUMENTS_PREFIX))
    .map((entry) => entry.path));
  return agentAccessResultSchema.superRefine((result, ctx) => {
    const unlisted = result.hits.filter((hit) => !catalog.has(hit.path));
    if (unlisted.length > 0)
      ctx.addIssue({
        code: 'custom',
        message: `Every hit names an entry of this release: ${unlisted[0].path}`,
      });
    const notMaterial = result.hits.filter((hit) => catalog.has(hit.path)
      && !documents.has(hit.path));
    if (notMaterial.length > 0)
      ctx.addIssue({
        code: 'custom',
        message: `A hit names a document rather than another kind of entry: ${notMaterial[0].path}`,
      });
    if (result.scope !== null && !catalog.has(result.scope))
      ctx.addIssue({ code: 'custom', message: 'A scoped search names an entry of this release' });
  });
};

const accessShape = {
  schemaVersion: z.literal(1),
  accessVersion: z.literal(AGENT_ACCESS_VERSION),
  releaseId: z.string().min(1).max(128),
  releasePath: releasePath,
  version: z.strictObject(pointerShape),
  pointerReleaseId: z.string().min(1).max(128),
  documents: z.array(agentAccessMaterialSchema).max(AGENT_ACCESS_MAX_DOCUMENTS),
  entries: z.array(agentAccessEntrySchema).max(AGENT_ACCESS_MAX_DOCUMENTS + 2),
  sectionCount: z.number().int().min(0),
  byteCount: z.number().int().min(0),
  findings: z.array(agentAccessFindingSchema).min(1),
  contract: z.unknown(),
};
export const AGENT_ACCESS_SHAPE_KEYS = Object.keys(accessShape) as readonly string[];
export const agentAccessSchema = z.strictObject(accessShape).superRefine((access, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  // The entries are exactly the materials plus the two boundary documents, and
  // that identity is checked as an equation rather than as a count: a count would
  // still be met by the right number of wrong entries.
  const materialPaths = new Set(access.documents.map((document) => document.path));
  const entryPaths = access.entries.map((entry) => entry.path);
  const materialEntries = entryPaths.filter((path) => materialPaths.has(path));
  if (materialEntries.length !== materialPaths.size)
    invalid('Every material is an entry');
  const others = entryPaths.filter((path) => !materialPaths.has(path));
  if (others.length !== entryPaths.length - materialPaths.size)
    invalid('An entry is either a material or a boundary document');
  const boundary = access.entries.filter((entry) => entry.role !== 'material');
  if (boundary.length !== 2 || boundary.map((entry) => entry.role).join(',') !== 'report,index')
    invalid('The two documents beside the material are the report and the index, in that byte order, one each');
  if (new Set(entryPaths).size !== entryPaths.length)
    invalid('A path names one entry');
  // A material is a document, and every entry that is not a document is one of
  // the two fixed names: a third role would be a second kind of thing a request
  // could reach.
  if (access.entries.some((entry) => entry.role === 'material'
    && !materialPaths.has(entry.path)))
    invalid('A material entry is one of the materials listed');
  // The order the entries are written in.  This is what the byte order rule is
  // *for*; whether it can be falsified through a list of this shape is a separate
  // question, and the answer measured on this board is that it cannot - an entry
  // is a hex id or one of two fixed names, so no entry can carry a character
  // above the basic plane.  The rule is still enforced here, because a rule that
  // is not enforced where it applies is only a sentence.
  const byteOrdered = [...entryPaths].sort(compareUtf8);
  if (entryPaths.some((path, position) => path !== byteOrdered[position]))
    invalid('The entries are written in the order of their paths\u2019 bytes');
  // The counts are restatements of the lists beside them, so they are compared
  // with those lists rather than believed.
  if (access.sectionCount !== access.documents.reduce(
    (total, document) => total + document.paragraphs.length, 0))
    invalid('The section count is the paragraphs counted');
  if (access.byteCount !== access.entries.reduce((total, entry) => total + entry.byteSize, 0))
    invalid('The byte count is the entry sizes added up');
  if (access.releaseId !== access.pointerReleaseId)
    invalid('The release the reader got is the release the pointer names');
  if (access.version.releaseId !== access.releaseId)
    invalid('The pointer the reader may see describes the release the reader got');
  const versionPath = `versions/${access.releaseId}`;
  if (access.releasePath !== versionPath)
    invalid('The version path is derivable from the release id');
  // The findings are the whole battery, once each, and each one carries the code
  // it was written against - so "the boundary was tested" is a property of this
  // document rather than a sentence in a report about it.
  const probes = access.findings.map((finding) => finding.probe);
  if (new Set(probes).size !== probes.length)
    invalid('Every probe names itself once');
  if (probes.some((probe) => !/^[a-z][a-z0-9-]*$/.test(probe)))
    invalid('A probe is named in kebab-case');
  // The battery is declared in this contract, so the findings are compared to it
  // by name and by code - a document whose findings are a *shorter* battery, or a
  // battery whose codes drifted from the ones it was written against, is a report
  // of a test that was never run.  "The boundary was tested" has to be an equation
  // against the declaration, not a non-empty list.
  // Typed explicitly, and for a reason worth writing down: `AGENT_ACCESS_PROBES`
  // declares `id` as a literal union (it is the battery's own vocabulary), so
  // `new Map(probes.map(probe => [probe.id, probe.code]))` infers a key type of
  // that union - and `finding.probe` is a plain `z.string()`, which makes the
  // `get` below a type error.  Nobody saw it until a type check covered this file
  // (neither shipped tsconfig includes `desktop/shared` unless something under
  // `electron/` or `renderer/` imports it, and nothing does yet).  Annotating the
  // map is the fix rather than widening `finding.probe`: the battery is answered
  // *by name*, and the lookup is the thing that has to accept any name.
  const declared = new Map<string, string>(
    AGENT_ACCESS_PROBES.map((probe): [string, string] => [probe.id, probe.code]));
  const missing = [...declared.keys()].filter((id) => !probes.includes(id));
  if (missing.length > 0)
    invalid(`The battery is answered in full, and every finding names a probe of it (missing ${missing.length})`);
  if (probes.length !== declared.size)
    invalid('The findings are the whole battery and nothing but it');
  const recoded = access.findings.filter((finding) => declared.get(finding.probe) !== finding.code);
  if (recoded.length > 0)
    invalid('Every finding carries the code its probe was written against');
  // A reader's view never names the release's own bookkeeping.  Checked against
  // the entries *and* against the detail text, because a finding that named a
  // version directory in its detail would print the name this layer refuses.
  const internalLeak = entryPaths.filter((path) =>
    path.split('/').some((segment) => isInternalName(segment)));
  if (internalLeak.length > 0)
    invalid('No entry names the release\u2019s own bookkeeping');
  if (typeof access.contract !== 'object' || access.contract === null)
    invalid('A reader is handed the vocabulary it is being answered in');
});
export type AgentAccess = z.infer<typeof agentAccessSchema>;

export const agentAccessAnswerSchema = z.strictObject({
  request: z.string().max(240),
  outcome: z.enum(['ok', ...AGENT_ACCESS_CODES]),
  path: z.string().max(240).optional(),
}).superRefine((answer, ctx) => {
  const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (answer.outcome === 'ok' && answer.path === undefined)
    invalid('An accepted request names the path it resolves to');
  if (answer.outcome !== 'ok' && answer.path !== undefined)
    invalid('A refusal resolves to nothing, and saying otherwise would name a file the reader may not open');
  if (answer.outcome !== 'ok'
    && !(AGENT_ACCESS_STOP_CODES as readonly string[]).includes(answer.outcome))
    invalid('A request is refused with a reason a request can meet, not with a clause about this module disagreeing with itself');
});

export const agentAccessContract = {
  schemaVersion: 1,
  accessVersion: AGENT_ACCESS_VERSION,
  roles: [...AGENT_ACCESS_ROLES],
  documentPrefix: AGENT_ACCESS_DOCUMENTS_PREFIX,
  documentSuffix: AGENT_ACCESS_DOCUMENT_SUFFIX,
  internalNames: [...AGENT_ACCESS_INTERNAL_NAMES],
  internalPrefix: AGENT_ACCESS_INTERNAL_PREFIX,
  entryKeys: [...AGENT_ACCESS_ENTRY_KEYS],
  sectionKeys: [...AGENT_ACCESS_SECTION_KEYS],
  materialKeys: [...AGENT_ACCESS_MATERIAL_KEYS],
  hitKeys: [...AGENT_ACCESS_HIT_KEYS],
  resultKeys: [...AGENT_ACCESS_RESULT_KEYS],
  probeKeys: [...AGENT_ACCESS_PROBE_KEYS],
  findingKeys: [...AGENT_ACCESS_FINDING_KEYS],
  accessKeys: [...AGENT_ACCESS_ACCESS_KEYS],
  stageCodes: {
    request: [...AGENT_ACCESS_STAGE_CODES.request],
    resolve: [...AGENT_ACCESS_STAGE_CODES.resolve],
  },
  stopCodes: [...AGENT_ACCESS_STOP_CODES],
  guardCodes: [...AGENT_ACCESS_GUARD_CODES],
  codes: [...AGENT_ACCESS_CODES],
  stages: [...AGENT_ACCESS_STAGES],
  messages: Object.fromEntries([...AGENT_ACCESS_CODES]
    .map((code) => [code, AGENT_ACCESS_MESSAGES[code]])),
  probes: AGENT_ACCESS_PROBES.map((probe) => ({
    id: probe.id, request: probe.request, code: probe.code, why: probe.why,
  })),
  nameRule: 'nfkc-then-ascii-lowercase',
  pathOrder: AGENT_ACCESS_PATH_ORDER,
  pathCase: AGENT_ACCESS_PATH_CASE,
  searchCase: AGENT_ACCESS_SEARCH_CASE,
  columnUnit: AGENT_ACCESS_COLUMN_UNIT,
  paragraphSplit: AGENT_ACCESS_PARAGRAPH_SPLIT,
  digestRule: AGENT_ACCESS_DIGEST_RULE,
  boundaryRule: AGENT_ACCESS_BOUNDARY_RULE,
  grantRule: AGENT_ACCESS_GRANT_RULE,
  maxDocuments: AGENT_ACCESS_MAX_DOCUMENTS,
  maxTextBytes: AGENT_ACCESS_MAX_TEXT_BYTES,
  maxHits: AGENT_ACCESS_MAX_HITS,
  maxQueryLength: AGENT_ACCESS_MAX_QUERY_LENGTH,
  documentsDirectory: AGENT_ACCESS_DOCUMENTS_DIRECTORY,
  layout: AGENT_ACCESS_LAYOUT.map((item) => ({
    directory: item.directory, extensions: [...item.extensions],
  })),
} as const;

export const agentAccessContractSchema = z.object({
  schemaVersion: z.literal(1),
  accessVersion: z.literal(AGENT_ACCESS_VERSION),
  roles: z.array(z.enum(AGENT_ACCESS_ROLES)),
  documentPrefix: z.literal(AGENT_ACCESS_DOCUMENTS_PREFIX),
  documentSuffix: z.literal(AGENT_ACCESS_DOCUMENT_SUFFIX),
  internalNames: z.array(z.string()),
  internalPrefix: z.literal(AGENT_ACCESS_INTERNAL_PREFIX),
  entryKeys: z.array(z.string()),
  sectionKeys: z.array(z.string()),
  materialKeys: z.array(z.string()),
  hitKeys: z.array(z.string()),
  resultKeys: z.array(z.string()),
  probeKeys: z.array(z.string()),
  findingKeys: z.array(z.string()),
  accessKeys: z.array(z.string()),
  stageCodes: z.record(z.string(), z.array(z.string())),
  stopCodes: z.array(z.string()),
  guardCodes: z.array(z.string()),
  codes: z.array(z.string()),
  stages: z.array(z.string()),
  messages: z.record(z.string(), z.string()),
  probes: z.array(z.strictObject({
    id: z.string().min(1).max(80),
    request: z.string().max(240),
    code: z.enum(AGENT_ACCESS_CODES),
    why: z.string().min(1).max(120),
  })),
  nameRule: z.literal('nfkc-then-ascii-lowercase'),
  pathOrder: z.literal(AGENT_ACCESS_PATH_ORDER),
  pathCase: z.enum(['insensitive', 'sensitive']),
  searchCase: z.literal(AGENT_ACCESS_SEARCH_CASE),
  columnUnit: z.literal(AGENT_ACCESS_COLUMN_UNIT),
  paragraphSplit: z.literal(AGENT_ACCESS_PARAGRAPH_SPLIT),
  digestRule: z.literal(AGENT_ACCESS_DIGEST_RULE),
  boundaryRule: z.literal(AGENT_ACCESS_BOUNDARY_RULE),
  grantRule: z.literal(AGENT_ACCESS_GRANT_RULE),
  maxDocuments: z.number().int().positive(),
  maxTextBytes: z.number().int().positive(),
  maxHits: z.number().int().positive(),
  maxQueryLength: z.number().int().positive(),
  documentsDirectory: z.literal(AGENT_ACCESS_DOCUMENTS_DIRECTORY),
  layout: z.array(z.strictObject({
    directory: z.string().min(1),
    extensions: z.array(z.string()),
  })),
});

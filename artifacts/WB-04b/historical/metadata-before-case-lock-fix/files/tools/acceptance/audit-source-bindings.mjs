// Which acceptance artifacts are still bound to the sources on disk?
//
// An artifact records, for every file its reading depended on, the SHA-256 of
// that file's *text* with line endings normalised to LF (`nativeBinarySha256`
// holds raw bytes for built binaries, which have no line endings to normalise).
// When a bound source changes the reading no longer describes what is on disk,
// and the artifact has to be re-taken rather than edited.
//
// This walks every artifact and reports that comparison per file, so the
// refresh list is derived from digests and not from modification times.  mtime
// is printed as a secondary hint only - a file can be rewritten with the same
// bytes, and a checkout can set every mtime without changing content.
//
// Usage:
//   node tools/acceptance/audit-source-bindings.mjs            # summary
//   node tools/acceptance/audit-source-bindings.mjs --verbose  # every source
//   node tools/acceptance/audit-source-bindings.mjs --json     # machine form

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const ARTIFACTS = join(ROOT, 'artifacts');
const verbose = process.argv.includes('--verbose');
const asJson = process.argv.includes('--json');
// An artifact carries a handful of digests; anything larger is a frame dump or
// a corpus and is not a binding table.
const MAX_ARTIFACT_BYTES = 4 * 1024 * 1024;

const textDigest = (path) => createHash('sha256')
  .update(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'), 'utf8').digest('hex');
const binaryDigest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const isDigest = (value) => typeof value === 'string' && /^[a-f0-9]{40,64}$/.test(value);
// Repository-relative paths are the only keys this tool resolves by itself.  A
// digest table keyed by bare file name (`corpusSha256`, for instance) names a
// file inside a corpus directory the artifact also records, and resolving it
// against the repository root would report a corpus as sixteen missing sources.
// Those tables stay with the board that wrote them.
const looksLikePath = (key) => key.includes('/');

/** Every `{path: digest}` table an artifact carries, at any depth. */
function bindingTables(value, found = [], keyPath = '') {
  if (value === null || typeof value !== 'object') return found;
  for (const [key, child] of Object.entries(value)) {
    if (/Sha256$/i.test(key) && child && typeof child === 'object' && !Array.isArray(child)) {
      const entries = Object.entries(child).filter(([name, digest]) => isDigest(digest) && looksLikePath(name));
      if (entries.length > 0) found.push({ table: keyPath ? `${keyPath}.${key}` : key, entries });
    }
    bindingTables(child, found, keyPath ? `${keyPath}.${key}` : key);
  }
  return found;
}

function walkArtifacts(directory, out = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walkArtifacts(path, out);
    else if (entry.name.endsWith('.json')) out.push(path);
  }
  return out;
}

/** The tool that writes this artifact, so the refresh list names an entry point. */
const AGGREGATORS = new Set(['run-refresh-remaining.mjs']);
function owningRunner(artifactPath) {
  const relativeArtifact = relative(ROOT, artifactPath).replace(/\\/g, '/');
  // The meta-runner names artifacts in its plan without writing any of them, so
  // it is skipped here: naming it would hide the board whose reading went stale,
  // which is the thing a reader of this list has to decide about.  The search
  // covers `tools/review` and `tools/environment` too - the T06 review records
  // are written there, and looking only in `tools/acceptance` is what made this
  // column name a window board that had merely *mentioned* them in prose.
  const directories = ['tools/acceptance', 'tools/review', 'tools/environment'];
  const runners = directories.flatMap((directory) => readdirSync(join(ROOT, directory))
    .filter((name) => name.endsWith('.mjs') && !AGGREGATORS.has(name))
    .map((name) => `${directory}/${name}`));
  for (let name of runners) {
    const text = readFileSync(join(ROOT, name), 'utf8');
    if (text.includes(relativeArtifact)) return name;
  }
  // Second pass: a board that builds its artifact path from a variable never
  // mentions it, and the meta-runner's plan does.  That plan is then the honest
  // answer - it is the entry point that re-takes the reading - so it is the
  // fallback rather than the first match, which would bury the boards above.
  for (const name of AGGREGATORS) {
    if (readFileSync(join(ROOT, 'tools/acceptance', name), 'utf8').includes(relativeArtifact)) {
      return `tools/acceptance/${name}`;
    }
  }
  const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts ?? {};
  for (const [name, command] of Object.entries(scripts)) {
    if (typeof command === 'string' && command.includes(relativeArtifact)) return `pnpm ${name}`;
  }
  return null;
}

const rows = [];
for (const artifactPath of walkArtifacts(ARTIFACTS)) {
  let size;
  try { size = statSync(artifactPath).size; } catch { continue; }
  if (size > MAX_ARTIFACT_BYTES || size === 0) continue;
  let parsed;
  try { parsed = JSON.parse(readFileSync(artifactPath, 'utf8')); } catch { continue; }
  const tables = bindingTables(parsed, []).filter((table) => table.entries.length > 0);
  if (tables.length === 0) continue;

  const sources = [];
  for (const table of tables) {
    for (const [name, recorded] of table.entries) {
      const absolute = resolve(ROOT, name);
      let current = null;
      let note = null;
      try {
        // Runtime locks are measured as bytes by their acceptance writer, even
        // when their extension is JSON. Source tables alone normalize CRLF.
        const byteExact = /(?:^|\.)(?:runtimeSha256|nativeBinarySha256)$/.test(table.table)
          || /\.(exe|dll)$/i.test(name);
        current = byteExact ? binaryDigest(absolute) : textDigest(absolute);
      } catch (error) {
        note = error.code === 'ENOENT' ? 'missing' : String(error.code ?? error);
      }
      sources.push({ table: table.table, name, recorded, current, note, matches: current === recorded });
    }
  }
  const stale = sources.filter((source) => !source.matches);
  rows.push({
    artifact: relative(ROOT, artifactPath).replace(/\\/g, '/'),
    status: parsed.status ?? null,
    capturedAt: parsed.capturedAt ?? null,
    mtime: statSync(artifactPath).mtime.toISOString(),
    runner: owningRunner(artifactPath),
    bound: sources.length,
    staleCount: stale.length,
    stale,
  });
}

const needingRefresh = rows.filter((row) => row.staleCount > 0)
  .sort((left, right) => right.staleCount - left.staleCount);
const clean = rows.length - needingRefresh.length;

if (asJson) {
  console.log(JSON.stringify({ root: ROOT, artifacts: rows.length, clean, needingRefresh }, null, 1));
} else {
  console.log(`artifacts with bindings: ${rows.length}   current: ${clean}   stale: ${needingRefresh.length}`);
  console.log('');
  for (const row of needingRefresh) {
    console.log(`${row.artifact}  (status=${row.status ?? 'n/a'}, capturedAt=${row.capturedAt ?? 'n/a'})`);
    console.log(`  runner: ${row.runner ?? '(not found)'}`);
    console.log(`  stale ${row.staleCount}/${row.bound} bound sources; artifact mtime ${row.mtime}`);
    for (const source of row.stale) {
      const note = source.note ? ` ${source.note}` : '';
      console.log(`    [${source.table}] ${source.name}${note}`);
      if (verbose) console.log(`        recorded ${source.recorded}\n        current  ${source.current ?? '(unreadable)'}`);
    }
  }
  if (needingRefresh.length === 0) console.log('(nothing stale)');
}

process.exit(needingRefresh.length > 0 ? 1 : 0);

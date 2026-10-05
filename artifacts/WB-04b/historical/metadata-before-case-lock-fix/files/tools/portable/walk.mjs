// Walking a profile's roots into the file list that becomes the archive.
//
// This module is shared by the packager and the acceptance on purpose.  The
// *policy* - which roots, which extensions, which exclusions - has to be one
// declaration (that is `profile.mjs`); the comparison the acceptance makes is
// between this walk and the archive's own central directory, and those two are
// produced by different code from different sources.
//
// Two orderings are load-bearing and are asserted by the acceptance rather than
// left implicit:
//
//   1. `include` first, then `exclusions`.  A file the selection does not want
//      cannot be counted as "removed by a rule", or a rule could look
//      load-bearing while only matching paths that were already dropped.
//   2. Directories are walked in sorted order and files inside them in sorted
//      order, so the file list is a pure function of the tree.

import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

function listFiles(root) {
  const found = [];
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop();
    const names = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => (left.name < right.name ? -1 : 1));
    for (const entry of names) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) pending.push(path);
      else if (entry.isFile()) found.push(path);
      else if (entry.isSymbolicLink()) {
        // A release package is a plain tree: a link would either dangle on the
        // reader's machine or point outside the package, and both are worse than
        // a refused build.
        throw Error(`PORTABLE_LINK_UNSUPPORTED: ${entry.name}`);
      }
    }
  }
  return found.sort();
}

export function matches(rule, path) {
  return rule.pattern.test(path);
}

/**
 * Walk `roots` and return the files that the profile selects.
 *
 * `kind` in the result separates a root that had to exist from one that is
 * measured but never built, so the `full` profile's addition can be sized from a
 * disk that has it without the core build depending on it.
 */
export function selectRoots(roots, { exclusions, rootDir }) {
  const selected = [];
  const bites = Object.fromEntries(exclusions.map((rule) => [rule.id, []]));
  for (const root of roots) {
    const absolute = join(rootDir, root.from);
    let stats;
    try {
      stats = statSync(absolute);
    } catch (error) {
      if (error && error.code === 'ENOENT') throw Error(`PORTABLE_ROOT_MISSING: ${root.from}`);
      throw error;
    }
    // A root is either a directory to walk or a single file to carry.  The
    // single-file form exists because two of the package's integrity inputs are
    // one file each, and walking their parent directory would drag in the whole
    // reference tree.
    const candidates = stats.isFile()
      ? [{ target: root.to, source: absolute }]
      : listFiles(absolute).map((file) => ({
        target: `${root.to}/${relative(absolute, file).split(sep).join('/')}`,
        source: file,
      }));
    for (const candidate of candidates) {
      const inside = candidate.target.slice(root.to.length + 1);
      if (root.include && !stats.isFile() && !root.include.test(inside)) continue;
      const rule = exclusions.find((entry) => matches(entry, candidate.target));
      if (rule) {
        bites[rule.id].push(candidate.target);
        continue;
      }
      selected.push({ path: candidate.target, source: candidate.source, role: root.role });
    }
  }
  selected.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  const duplicates = selected
    .map((entry) => entry.path)
    .filter((path, index, all) => all.indexOf(path) !== index);
  if (duplicates.length) throw Error(`PORTABLE_DUPLICATE_TARGET: ${[...new Set(duplicates)].join(',')}`);
  return { selected, bites };
}

/** File count per role, for the document's size breakdown. */
export function byRole(entries) {
  const counts = {};
  for (const entry of entries) counts[entry.role] = (counts[entry.role] ?? 0) + 1;
  return counts;
}

export function statBytes(path) {
  return statSync(path).size;
}

// Reading the archive's JavaScript as a graph of imports.
//
// This file exists because of one measured failure: the application's build
// output imports `zod` by name, the first portable archive shipped no
// `node_modules`, and the packaged application did not start.  What it did
// instead is the reason this is a module and not a one-line grep: Electron's main
// process raised a native error dialog for the unresolved import and waited for a
// click, so the child produced *no output and no exit code* - a hang, which a
// launcher check that only looks for an error message would have recorded as
// "still running", and which an impatient reader would have recorded as a slow
// start.
//
// Two rules this file follows, both learned from probes that lied:
//
//   * A scan that fails must not return an empty set.  `bareSpecifiers` is only
//     ever called with text this board also counts, and every caller checks the
//     number of files it looked at, because "found nothing" and "found nothing
//     because the reader was broken" are the same value otherwise.
//   * `has` and `read` are injected rather than imported.  The acceptance runs
//     them over the archive's own payload, so the dependency closure is derived
//     from what shipped and not from the tree that was supposed to ship.

/** A quoted specifier after `from`, on a line that starts an import or export. */
const FROM = () => /\bfrom\s*(['"])([^'"]+)\1/g;
/** `import "x";` - a side-effect import, which is how the app pulls `zod` in. */
const BARE = /^\s*(?:import|export)\s*(['"])([^'"]+)\1/;
/** `await import("x")` and `require("x")`. */
const DYNAMIC = () => /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
const REQUIRE = () => /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g;

/**
 * The specifiers the runtime supplies rather than the package.
 *
 * `electron` is injected into the main and preload processes by the very
 * executable that reads the archive, so requiring it to be present inside the
 * archive would demand a copy of the runtime inside itself.  `node:*` needs no
 * entry here because it is filtered by its scheme.
 */
const RUNTIME_SUPPLIED = new Set(['electron']);

const isBare = (specifier) => !specifier.startsWith('.') && !specifier.startsWith('/')
  && !specifier.startsWith('#') && !specifier.includes(':')
  && !RUNTIME_SUPPLIED.has(packageNameOf(specifier));

/** The package a bare specifier belongs to, scope included. */
export function packageNameOf(specifier) {
  return specifier.startsWith('@')
    ? specifier.split('/').slice(0, 2).join('/')
    : specifier.split('/')[0];
}

/** The specifiers a line contributes, given which forms the caller wants. */
function specifiersOnLine(line, { relative, bare }) {
  const found = new Set();
  const keep = (specifier) => (relative ? specifier.startsWith('.') : isBare(specifier));
  const add = (specifier) => {
    if (!keep(specifier)) return;
    found.add(relative ? specifier : packageNameOf(specifier));
  };
  if (/^\s*(?:import|export)\s/.test(line)) {
    // A static import line: either `import "x"` or `... from "x"`.
    const inline = BARE.exec(line);
    if (inline) add(inline[2]);
    for (const match of line.matchAll(FROM())) add(match[2]);
    return found;
  }
  if (line.includes('require(') || line.includes('import(')) {
    for (const pattern of [DYNAMIC(), REQUIRE()]) {
      for (const match of line.matchAll(pattern)) add(match[2]);
    }
  }
  return found;
}

/**
 * The packages a JavaScript file imports by name.
 *
 * `electron` and `node:*` are excluded because the runtime supplies them.  A
 * *dynamic* import written with a template literal is not seen by this, and that
 * limitation is stated in the artifact rather than papered over: the point of the
 * reading is the module graph of generated build output, whose imports are
 * static, and the launch smoke is what covers the rest.
 */
export function bareSpecifiers(text) {
  const found = new Set();
  for (const line of text.split(/\r?\n/)) {
    for (const name of specifiersOnLine(line, { relative: false })) found.add(name);
  }
  return found;
}

/** The relative specifiers a file imports, for walking a package's own tree. */
function relativeSpecifiers(text) {
  const found = new Set();
  for (const line of text.split(/\r?\n/)) {
    for (const specifier of specifiersOnLine(line, { relative: true })) found.add(specifier);
  }
  return found;
}

/**
 * Every *runtime* module a package's own manifest names.
 *
 * `exports` is walked through its condition objects, because the target of `.` is
 * usually `{ import: ..., require: ..., types: ... }` and only two of the three
 * are things a runtime reads.  Type declarations and TypeScript sources are
 * filtered out here for the same reason the `dependency-types` exclusion drops
 * them from the archive: a package that names `index.d.cts` is describing a
 * compiler's view of itself, and this package ships no compiler.
 *
 * Wildcard targets (`./v4/locales/*`) are skipped rather than expanded: they have
 * no single file to require, and pretending otherwise would invent a failure.
 */
export function declaredRuntimeModules(manifest) {
  const targets = new Set();
  const add = (value) => {
    if (typeof value !== 'string' || !value.startsWith('./') || value.includes('*')) return;
    if (!/\.(js|cjs|mjs|json)$/.test(value)) return;
    targets.add(value.slice(2));
  };
  const walk = (value) => {
    if (typeof value === 'string') { add(value); return; }
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(manifest.exports);
  add(manifest.module);
  add(manifest.main);
  return [...targets].sort();
}

/**
 * The dependency closure of `names`, resolved *inside* whatever `has`/`read`
 * describe, together with every path that could not be found.
 *
 * Transitive on purpose: a package that ships a dependency of its own is not
 * shipped until that dependency is shipped too, and the first version of this
 * closure was one level deep because the one package it was written for has no
 * dependencies of its own - which is exactly the kind of reasoning that stops
 * being true the moment somebody adds a second package.
 */
export function dependencyClosureIn({ has, read }, names) {
  const visited = new Set();
  const missing = [];
  const runtimeModules = [];
  const queue = [...names];
  while (queue.length) {
    const name = queue.shift();
    if (visited.has(name)) continue;
    visited.add(name);
    const manifestPath = `node_modules/${name}/package.json`;
    if (!has(manifestPath)) { missing.push(`${manifestPath}（包不存在）`); continue; }
    let manifest;
    try {
      manifest = JSON.parse(read(manifestPath).toString('utf8'));
    } catch {
      missing.push(`${manifestPath}（清单读不出来）`);
      continue;
    }
    for (const target of declaredRuntimeModules(manifest)) {
      const path = `node_modules/${name}/${target}`;
      runtimeModules.push(path);
      if (!has(path)) missing.push(`${path}（exports 点名但不在包里）`);
    }
    for (const dependency of Object.keys(manifest.dependencies ?? {})) queue.push(dependency);
  }
  return { names: [...visited].sort(), missing, runtimeModules };
}

/**
 * Follow relative imports from a set of start files, inside the same injected
 * filesystem.
 *
 * A missing target is recorded rather than thrown: the caller reports *which*
 * import of *which* file could not be followed, and a red check that names the
 * broken edge is worth more than a stack trace from the walker itself.
 */
export function relativeClosureIn({ has, read }, startPaths) {
  const seen = new Set();
  const missing = [];
  const queue = [...startPaths];
  while (queue.length) {
    const path = queue.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    if (!has(path)) { missing.push(`${path}（被引用但不存在）`); continue; }
    const base = path.split('/').slice(0, -1);
    for (const specifier of relativeSpecifiers(read(path).toString('utf8'))) {
      const parts = [...base];
      for (const segment of specifier.split('/')) {
        if (segment === '.' || segment === '') continue;
        if (segment === '..') parts.pop();
        else parts.push(segment);
      }
      const target = parts.join('/');
      const candidates = [target, `${target}.js`, `${target}.cjs`, `${target}.mjs`, `${target}/index.js`];
      const found = candidates.find((candidate) => has(candidate));
      if (found) { if (!seen.has(found)) queue.push(found); }
      else missing.push(`${target}（由 ${path} 引用）`);
    }
  }
  return { files: [...seen].sort(), missing };
}

/** The JavaScript under a prefix, as the graph's nodes. */
export function javascriptUnder(paths, prefix) {
  return paths.filter((path) => path.startsWith(prefix) && /\.(js|mjs|cjs)$/.test(path));
}

/**
 * The union of `bareSpecifiers` over a set of files, with the file count and the
 * per-file reading kept alongside.
 *
 * The count is the point.  A scanner that silently sees no files reports the same
 * empty set as a package with no imports, and an empty set makes every
 * "everything resolves" claim true.
 */
export function specifiersAcross({ has, read }, paths) {
  const perFile = new Map();
  const all = new Set();
  for (const path of paths) {
    if (!has(path)) { perFile.set(path, null); continue; }
    const found = bareSpecifiers(read(path).toString('utf8'));
    perFile.set(path, [...found].sort());
    for (const name of found) all.add(name);
  }
  return { names: [...all].sort(), perFile, scanned: paths.length };
}

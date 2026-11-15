// The portable package's launcher, and the only thing in this board that runs
// *inside* the archive.
//
// It is written against one assumption, and that assumption is checked rather
// than trusted: **this file ships at `<package>/tools/portable-start.mjs`, so the
// package root is its parent directory**.  Nothing is read from the working
// directory, nothing is looked up on `PATH`, and nothing is taken from the
// machine's own Node or Python.  The launcher is itself executed by the runtime
// that travelled with the package (`ELECTRON_RUN_AS_NODE=1` on the packaged
// `electron.exe`), which is what makes "解压即可启动" a property of the first
// thing the user touches: if the carried runtime is missing or wrong, the
// launcher never gets to print anything.
//
// Two modes:
//   (no arguments)   check that the launcher can see a payload, then start the
//                    application with the packaged runtime.
//   --self-check     verify every entry against `便携清单.json`, re-derive the
//                    package totals, report the resolved runtime identities, run
//                    one real engine job under the packaged interpreter, and
//                    print a single machine-readable line.  This is the mode the
//                    acceptance measures.
//
// One trap this file exists to close: an Electron started with
// `ELECTRON_RUN_AS_NODE=1` in its environment refuses to create a window, because
// it believes it *is* Node.  The launcher inherits that variable by design, so it
// removes it again for the window it starts - otherwise "解压即可启动" fails with a
// module-export error that looks like a broken build.
//
// A second trap, and the reason for the `process.noAsar` line below: Electron
// patches `fs` so that any path containing `.asar` is treated as a path *inside*
// an asar archive.  The payload contains `runtime/electron/resources/default_app.asar`,
// which is a real file the manifest has to be able to hash, and hashing it under
// the patched `fs` throws `ENOENT, not found in .../default_app.asar` because the
// file part is empty.  This launcher only ever reads ordinary files, so the
// interception is switched off for the whole process before anything is read.
process.noAsar = true;

//
// Nothing printed by `--self-check` contains an absolute path: the evidence it
// produces is supposed to be quotable outside this machine.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);

const MANIFEST = join(ROOT, '便携清单.json');
const APP_MANIFEST = join(ROOT, 'package.json');
const ELECTRON = join(ROOT, 'runtime', 'electron', 'electron.exe');
const PYTHON = join(ROOT, '.runtime', 'python', 'python.exe');
const ENGINE_CORE = join(ROOT, 'python-core');

const MARKER = 'T09.3-SELF-CHECK ';

/**
 * One real job for the packaged engine: the sensitive-information scanner, on a
 * document built in memory from an IANA-reserved example domain.
 *
 * It is a job and not an import test - a broken rule module, a missing catalogue
 * or a stale variant table fails it - and it reports counts and category ids
 * only, because a preflight has no business printing the text it scanned.  The
 * expected category is asserted rather than just counted: "one finding" would
 * also be satisfied by one finding of the *wrong* kind.
 */
const ENGINE_JOB = [
  'import json, sys, time',
  'core = sys.argv[1]',
  'sys.path.insert(0, core)',
  'from desensitizer_core.sensitive import categories, scan',
  'text = "\u8054\u7cfb\u90ae\u7bb1\u4e3a " + "ops" + chr(64) + "example" + chr(46) + "com" + "\uff0c\u8bf7\u52ff\u8f6c\u53d1\u3002"',
  'policy = {"policyVersion": categories.POLICY_VERSION, "enabled": ["email"]}',
  'started = time.perf_counter()',
  'receipt = scan(text, policy)',
  'elapsed = (time.perf_counter() - started) * 1000.0',
  'print(json.dumps({',
  '    "policyVersion": receipt["policyVersion"],',
  '    "ruleSetVersion": receipt["ruleSetVersion"],',
  '    "catalogSize": len(categories.CATEGORIES),',
  '    "implementedSize": len(categories.IMPLEMENTED_IDS),',
  '    "findingCount": receipt["stats"]["findingCount"],',
  '    "verifiedCount": receipt["stats"]["verifiedCount"],',
  '    "categoriesFound": sorted({finding["categoryId"] for finding in receipt["findings"]}),',
  '    "enabledCount": len(receipt["enabled"]),',
  '    "disabledCount": len(receipt["disabled"]),',
  '    "elapsedMs": round(elapsed, 3),',
  '}))',
].join('\n');

function insideRoot(path) {
  if (!isAbsolute(path)) return false;
  const prefix = ROOT.endsWith(sep) ? ROOT : ROOT + sep;
  return path === ROOT || path.startsWith(prefix);
}

function sha256(path) {
  const descriptor = openSync(path, 'r');
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    for (;;) {
      const count = readSync(descriptor, buffer, 0, buffer.length, null);
      if (count === 0) break;
      hash.update(buffer.subarray(0, count));
    }
    return hash.digest('hex');
  } finally {
    closeSync(descriptor);
  }
}

const relativeOrNull = (path) => (insideRoot(path) ? relative(ROOT, path).split(sep).join('/') : null);

function readManifest() {
  return JSON.parse(readFileSync(MANIFEST, 'utf8'));
}

/**
 * Verify the payload against the manifest, and re-derive the totals the manifest
 * declares.  The second half is what makes the manifest a *reading* rather than a
 * claim: the archive's stated file count and byte total are compared with what is
 * actually on disk next to the manifest.
 */
function verifyPayload(manifest) {
  const missing = [];
  const mismatched = [];
  let verified = 0;
  let bytes = 0;
  let listsItself = false;
  for (const entry of manifest.entries) {
    if (entry.path === manifest.selfDigestExcluded) listsItself = true;
    const path = join(ROOT, entry.path.split('/').join(sep));
    if (!existsSync(path)) {
      missing.push(entry.path);
      continue;
    }
    bytes += statSync(path).size;
    if (sha256(path) !== entry.sha256) {
      mismatched.push(entry.path);
      continue;
    }
    verified += 1;
  }
  const manifestBytes = statSync(MANIFEST).size;
  return {
    verified,
    bytes,
    missing,
    mismatched,
    listsItself,
    manifestBytes,
    countedBytes: bytes + manifestBytes,
    countedEntries: manifest.entries.length + 1,
    declaredCountAgrees: manifest.declaredEntries === manifest.entries.length + 1,
    declaredBytesAgrees: manifest.declaredBytes === bytes + manifestBytes,
  };
}

function readVersion(program, args, env) {
  const result = spawnSync(program, args, { encoding: 'utf8', windowsHide: true, env, timeout: 60000 });
  const line = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n').pop() ?? '';
  return { status: result.status, version: line.trim().slice(0, 60) };
}

/**
 * The tail of a child's stderr, with this machine's directories taken out.
 *
 * "The packaged engine did not complete its job" is a conclusion, not a
 * diagnosis; the first line of a Python traceback is what turns it into one.  It
 * is scrubbed rather than dropped because the report promises not to carry
 * absolute paths, and a probe that hides its own failure is the trap this board
 * exists to avoid.
 */
function scrub(text) {
  return String(text ?? '')
    .replace(/[A-Za-z]:[\\/][^\s"']*/g, '<path>')
    .replace(/\r?\n/g, ' | ')
    .trim()
    .slice(0, 240);
}

function runEngineJob() {
  const result = spawnSync(PYTHON, ['-I', '-B', '-u', '-c', ENGINE_JOB, ENGINE_CORE], {
    encoding: 'utf8',
    windowsHide: true,
    cwd: ROOT,
    env: {
      SystemRoot: process.env.SystemRoot ?? '',
      SystemDrive: process.env.SystemDrive ?? '',
    },
    timeout: 120000,
  });
  const line = (result.stdout ?? '').trim().split('\n').pop() ?? '';
  let report = null;
  try {
    report = JSON.parse(line);
  } catch {
    report = null;
  }
  return {
    status: result.status,
    report,
    stderrBytes: (result.stderr ?? '').length,
    stderrTail: scrub(result.stderr),
    stdoutTail: scrub(result.stdout),
  };
}

function launchCommand() {
  return { program: ELECTRON, args: [ROOT] };
}

/** The environment a started window gets: the inherited one, minus the trap. */
function launchEnvironment() {
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

function selfCheck() {
  const problems = [];
  const manifest = readManifest();
  const payload = verifyPayload(manifest);
  if (payload.missing.length) problems.push(`payload missing: ${payload.missing.length}`);
  if (payload.mismatched.length) problems.push(`payload changed: ${payload.mismatched.length}`);
  if (payload.listsItself) problems.push('the manifest lists itself, so its own digest cannot be trusted');
  if (!payload.declaredCountAgrees) {
    problems.push(`the declared file count ${manifest.declaredEntries} is not the ${payload.countedEntries} on disk`);
  }
  if (!payload.declaredBytesAgrees) {
    problems.push(`the declared byte total ${manifest.declaredBytes} is not the ${payload.countedBytes} on disk`);
  }
  if (manifest.archiveRoot && basename(ROOT) !== manifest.archiveRoot) {
    problems.push(`the package directory ${basename(ROOT)} is not the declared ${manifest.archiveRoot}`);
  }

  const electron = readVersion(ELECTRON, ['--version'], launchEnvironment());
  const python = readVersion(PYTHON, ['-I', '-B', '-V'], {
    SystemRoot: process.env.SystemRoot ?? '',
    SystemDrive: process.env.SystemDrive ?? '',
  });
  if (electron.status !== 0) problems.push('the packaged electron runtime did not answer --version');
  if (python.status !== 0) problems.push('the packaged python runtime did not answer -V');
  if (!electron.version.endsWith(manifest.runtime.electron)) {
    problems.push(`the packaged electron answers ${electron.version}, not ${manifest.runtime.electron}`);
  }
  if (!python.version.endsWith(manifest.runtime.python)) {
    problems.push(`the packaged python answers ${python.version}, not ${manifest.runtime.python}`);
  }

  const engine = runEngineJob();
  if (engine.status !== 0 || !engine.report) problems.push('the packaged engine did not complete its job');
  else if (engine.report.findingCount !== 1) problems.push('the packaged engine reported an unexpected finding count');
  else if (engine.report.categoriesFound.join(',') !== 'email') {
    problems.push(`the packaged engine reported ${engine.report.categoriesFound.join(',')} instead of email`);
  }

  const command = launchCommand();
  const appManifestPresent = existsSync(APP_MANIFEST);

  return {
    conclusion: problems.length === 0 ? 'PORTABLE-SELF-CHECK-OK' : 'PORTABLE-SELF-CHECK-FAILED',
    problems,
    profile: manifest.profile,
    appVersion: manifest.appVersion,
    rootIsLauncherParent: dirname(HERE) === ROOT,
    counts: {
      declaredEntries: manifest.declaredEntries,
      declaredBytes: manifest.declaredBytes,
      countedEntries: payload.countedEntries,
      countedBytes: payload.countedBytes,
      verifiedEntries: payload.verified,
      missingEntries: payload.missing.length,
      mismatchedEntries: payload.mismatched.length,
      manifestBytes: payload.manifestBytes,
    },
    runtime: {
      electron: {
        path: relativeOrNull(ELECTRON),
        insideRoot: insideRoot(ELECTRON),
        status: electron.status,
        version: electron.version,
      },
      python: {
        path: relativeOrNull(PYTHON),
        insideRoot: insideRoot(PYTHON),
        status: python.status,
        version: python.version,
      },
    },
    engine: {
      coreInsideRoot: insideRoot(ENGINE_CORE),
      status: engine.status,
      report: engine.report,
      stderrBytes: engine.stderrBytes,
      stderrTail: engine.stderrTail,
      stdoutTail: engine.stdoutTail,
    },
    launch: {
      program: relativeOrNull(command.program),
      programInsideRoot: insideRoot(command.program),
      argumentsInsideRoot: command.args.every((argument) => insideRoot(argument)),
      applicationManifestPresent: appManifestPresent,
    },
  };
}

function main() {
  const args = process.argv.slice(2);
  if (existsSync(join(ROOT, '.runtime', 'paddleocr-cpu')) && !/^[\x20-\x7e]+$/.test(ROOT)) {
    process.stdout.write('OCR 安装路径必须只含 ASCII 字符，请重新解压至 C:\\CaseRedactor-Paddle 等英文目录。\n');
    return 2;
  }
  if (args.includes('--self-check')) {
    const report = selfCheck();
    process.stdout.write(MARKER + JSON.stringify(report) + '\n');
    if (report.conclusion === 'PORTABLE-SELF-CHECK-OK') {
      process.stdout.write('自检通过：包内运行时与引擎可用。\n');
      return 0;
    }
    process.stdout.write(`自检未通过：${report.problems.join('；')}\n`);
    return 1;
  }
  if (!existsSync(APP_MANIFEST) || !existsSync(ELECTRON)) {
    process.stdout.write('包不完整：缺少应用清单或包内 Electron 运行时，请重新解压。\n');
    return 2;
  }
  const command = launchCommand();
  const child = spawn(command.program, command.args, {
    cwd: ROOT,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    // Without this the child inherits ELECTRON_RUN_AS_NODE=1 from the command
    // file and dies with "does not provide an export named 'BrowserWindow'".
    env: launchEnvironment(),
  });
  child.unref();
  return 0;
}

process.exitCode = main();

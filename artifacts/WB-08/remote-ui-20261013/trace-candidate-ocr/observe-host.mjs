import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const MAX_FRAME = 1_048_576;
const integer = (value, min = 0, max = 0x7fffffff) => Number.isInteger(value) && value >= min && value <= max;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
// Copied enums, never product imports: this observer must not initialize product code.
const CODES = new Set(('HOST_BUSY HOST_CLEANUP HOST_COLLISION HOST_INTEGRITY HOST_NATIVE HOST_PATH_ID HOST_PATH_LINK HOST_PATH_OPEN HOST_PATH HOST_PIPE HOST_PROFILE_PATH HOST_PROFILE HOST_PROTOCOL HOST_REAP HOST_STATE HOST_IO HOST_WORKER_EXIT ' +
  'INVALID_REQUEST UNSUPPORTED_VERSION UNKNOWN_METHOD FORBIDDEN INVALID_RESPONSE INTERNAL_ERROR CANCELLED TIMEOUT DUPLICATE_REQUEST RESOURCE_LIMIT TRANSPORT_ERROR PROTOCOL_ERROR RUNTIME_INTEGRITY MODEL_LOAD_FAILED ISOLATION_REQUIRED MEMORY_LIMIT PDF_ENCRYPTED INVALID_PDF DOCUMENT_LIMIT_EXCEEDED MARKITDOWN_RUNTIME_INTEGRITY ' +
  'ENOENT EACCES EPERM ENOEXEC EINVAL ENOMEM EIO EBADF ENOTDIR EMFILE ENFILE EAGAIN').split(' '));
const STAGES = new Set('starting checking converting sampling loading-model ready rendering recognizing writing staging-created candidate-filled candidate-prepared version-committed pointer-written pointer-switched instructions-written done recovered complete'.split(' '));
const HOST_EVENTS = new Set('prepared started failed exited cleaned recovered'.split(' '));
const SIGNALS = new Set('SIGABRT SIGALRM SIGBREAK SIGBUS SIGFPE SIGHUP SIGILL SIGINT SIGKILL SIGPIPE SIGQUIT SIGSEGV SIGTERM SIGTRAP SIGUSR1 SIGUSR2'.split(' '));
const safeCode = value => typeof value === 'string' && value.length <= 64 && CODES.has(value) ? value : 'unknown';
const readErrorCode = error => { try { return safeCode(error?.code); } catch { return 'unknown'; } };

function project(value) {
  if (!object(value) || value.protocolVersion !== 1 || typeof value.type !== 'string' || value.type.length > 64) throw Error();
  if (value.type === 'host') {
    if (!HOST_EVENTS.has(value.event)) throw Error();
    const event = {source: 'host', event: value.event};
    if ('jobId' in value) { if (!uuid(value.jobId)) throw Error(); event.jobId = value.jobId; }
    if (value.event === 'started') { if (!integer(value.pid, 1)) throw Error(); event.pid = value.pid; }
    if (value.event === 'failed') {
      if (typeof value.code !== 'string' || value.code.length < 1 || value.code.length > 64) throw Error();
      event.code = safeCode(value.code);
    }
    if (value.event === 'exited') {
      if (!integer(value.exitCode, -0x80000000) || !integer(value.stderrBytes, 0, 0xffffffff) || typeof value.treeReaped !== 'boolean') throw Error();
      Object.assign(event, {exitCode: value.exitCode, stderrBytes: value.stderrBytes, treeReaped: value.treeReaped});
    }
    if (value.event === 'cleaned') {
      if (typeof value.runtimeAclRemoved !== 'boolean' || typeof value.profileDeleted !== 'boolean') throw Error();
      Object.assign(event, {runtimeAclRemoved: value.runtimeAclRemoved, profileDeleted: value.profileDeleted});
    }
    if (value.event === 'recovered') { if (!integer(value.jobs)) throw Error(); event.jobs = value.jobs; }
    return event;
  }
  if (value.type === 'error') {
    if (!object(value.error) || typeof value.error.code !== 'string' || value.error.code.length < 1 || value.error.code.length > 64) throw Error();
    return {source: 'worker', event: 'error', code: safeCode(value.error.code)};
  }
  if (value.type === 'progress') {
    if (!STAGES.has(value.stage) || !integer(value.percent, 0, 100)) throw Error();
    return {source: 'worker', event: 'progress', stage: value.stage, percent: value.percent};
  }
  return null; // Results/recovery bodies may contain material; never copy them.
}

function observeFrames(stdout, emit, listen) {
  let header = Buffer.alloc(4), headerBytes = 0, body = null, bodyBytes = 0, stopped = false;
  const invalid = () => {
    if (stopped) return;
    stopped = true; body = null;
    emit({source: 'observer', event: 'frame-invalid'});
  };
  const decoder = new TextDecoder('utf-8', {fatal: true});
  listen(stdout, 'data', chunk => {
    if (stopped) return;
    try {
      if (!Buffer.isBuffer(chunk)) { invalid(); return; }
      for (let offset = 0; offset < chunk.length && !stopped;) {
        if (!body) {
          const count = Math.min(4 - headerBytes, chunk.length - offset);
          chunk.copy(header, headerBytes, offset, offset + count); headerBytes += count; offset += count;
          if (headerBytes < 4) continue;
          const length = header.readUInt32BE(0); headerBytes = 0;
          if (length < 1 || length > MAX_FRAME) { invalid(); return; }
          body = Buffer.alloc(length); bodyBytes = 0;
        }
        const count = Math.min(body.length - bodyBytes, chunk.length - offset);
        chunk.copy(body, bodyBytes, offset, offset + count); bodyBytes += count; offset += count;
        if (bodyBytes === body.length) {
          const event = project(JSON.parse(decoder.decode(body))); body = null; bodyBytes = 0;
          if (event) emit(event);
        }
      }
    } catch { invalid(); }
  });
  listen(stdout, 'end', () => { if (body || headerBytes) invalid(); });
}

/** Additive diagnostics only. No parameters, stream modes or product process state are changed. */
export function installHostObserver({installRoot, onEvent, spawnModule = childProcess}) {
  const targets = new Map(['SidecarHost', 'MineruHost', 'PathBroker'].map(program =>
    [resolve(installRoot, `out/native/${program}.exe`).toLowerCase(), program]));
  const original = spawnModule.spawn, cleanups = new Set();
  let nextInstanceId = 0;
  const log = event => {
    try {
      const pending = onEvent(Object.freeze(event));
      if (pending && typeof pending.then === 'function') Promise.resolve(pending).catch(() => {});
    } catch { /* Logging never controls the product. */ }
  };
  function programFor(args) {
    try {
      if (typeof args[0] !== 'string') return null;
      const options = Array.isArray(args[1]) ? args[2] : args[1];
      const cwd = options?.cwd;
      if (cwd !== undefined && typeof cwd !== 'string' && !(cwd instanceof URL)) return null;
      return targets.get(resolve(cwd instanceof URL ? fileURLToPath(cwd) : cwd ?? process.cwd(), args[0]).toLowerCase());
    } catch { return null; }
  }
  function wrapped(...args) {
    const program = programFor(args);
    const instanceId = program ? ++nextInstanceId : null;
    const emit = event => log({...event, program, instanceId});
    let child;
    try { child = Reflect.apply(original, this, args); }
    catch (error) { if (program) emit({source: 'process', event: 'error', code: readErrorCode(error)}); throw error; }
    if (!program) return child;
    const listeners = [];
    const cleanup = () => {
      for (const [emitter, name, listener] of listeners) try { emitter.removeListener(name, listener); } catch { /* Best effort. */ }
      cleanups.delete(cleanup);
    };
    const listen = (emitter, name, listener) => {
      const guarded = (...values) => { try { listener(...values); } catch { emit({source: 'observer', event: 'observer-failed'}); } };
      listeners.push([emitter, name, guarded]); emitter.on(name, guarded);
    };
    cleanups.add(cleanup);
    try {
      listen(child, 'spawn', () => emit({source: 'process', event: 'spawn', pid: integer(child.pid, 1) ? child.pid : null}));
      listen(child, 'error', error => emit({source: 'process', event: 'error', code: readErrorCode(error)}));
      for (const name of ['exit', 'close']) listen(child, name, (code, signal) => {
        emit({source: 'process', event: name, exitCode: integer(code, -0x80000000, 0xffffffff) ? code : null,
          signal: signal == null ? null : SIGNALS.has(signal) ? signal : 'unknown'});
        if (name === 'close') cleanup();
      });
      if ((program === 'SidecarHost' || program === 'MineruHost') && child.stdout) observeFrames(child.stdout, emit, listen);
    } catch { cleanup(); emit({source: 'observer', event: 'observer-failed'}); }
    return child;
  }
  spawnModule.spawn = wrapped; syncBuiltinESMExports();
  return () => {
    for (const cleanup of [...cleanups]) cleanup();
    if (spawnModule.spawn === wrapped) { spawnModule.spawn = original; syncBuiltinESMExports(); }
  };
}

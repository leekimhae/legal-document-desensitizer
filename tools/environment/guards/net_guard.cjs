// A preloaded network guard: deny the outbound network inside the measured
// process and count every attempt to use it.
//
// Why deny *and* count, rather than only count.  A reading of "zero outbound
// connections during the work" is produced by the mere absence of a network
// call, and absence is what a probe reports when it is broken, when it ran
// nothing, or when the module under test never loaded.  So this guard does two
// things that a log line cannot: it makes every attempt fail loudly, and it
// records how many there were, so the probe can prove the counter is live by
// deliberately tripping it once at the end (the "control attempt").
//
// Loaded with `--require`, which works for an ESM entry point as well, so the
// denial is installed before the product modules are imported - not after, which
// would let a network call from module scope slip through.

'use strict';

const net = require('node:net');
const dns = require('node:dns');
const http = require('node:http');
const https = require('node:https');
const tls = require('node:tls');

const patches = [];
const attempts = [];
const record = (seam, detail) => {
  attempts.push({ seam, detail: String(detail).slice(0, 80) });
  const error = new Error('NET_GUARD_DENIED: ' + seam);
  error.code = 'ENETUNREACH';
  return error;
};

// A TCP connect is denied; a pipe connect is passed through untouched.  The
// distinction is not cosmetic: `child_process` builds its stdio channels out of
// the same Socket class, and denying those would break the very subprocess this
// probe needs in order to talk to the native path broker - a guard that breaks
// the measurement it is guarding is worse than no guard.
function isNetworkConnect(...args) {
  const first = args[0];
  if (typeof first === 'number') return true;
  if (typeof first === 'string') return true;
  if (first && typeof first === 'object') return first.port !== undefined || first.host !== undefined;
  return false;
}

const originalSocketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(...args) {
  if (!isNetworkConnect(...args)) return originalSocketConnect.apply(this, args);
  throw record('net.Socket.connect', JSON.stringify(args[0] ?? ''));
};
patches.push('net.Socket.prototype.connect');

for (const name of ['connect', 'createConnection']) {
  const original = net[name];
  net[name] = function guarded(...args) {
    throw record(`net.${name}`, JSON.stringify(args[0] ?? ''));
  };
  void original;
  patches.push(`net.${name}`);
}

for (const name of ['lookup', 'resolve', 'resolve4', 'resolve6', 'lookupService']) {
  if (typeof dns[name] !== 'function') continue;
  dns[name] = function guardedLookup(...args) {
    const error = record(`dns.${name}`, args[0]);
    const callback = args[args.length - 1];
    // The callback form has to fail asynchronously: throwing here would turn a
    // resolved-address lookup into a synchronous crash inside third-party code
    // that merely *would* have asked, and the probe would then be measuring the
    // guard's own shape rather than the product's behaviour.
    if (typeof callback === 'function') { process.nextTick(() => callback(error)); return; }
    throw error;
  };
  patches.push(`dns.${name}`);
}

for (const [module, name] of [[http, 'request'], [http, 'get'], [https, 'request'], [https, 'get']]) {
  module[name] = function guardedRequest(...args) {
    throw record(`${module === http ? 'http' : 'https'}.${name}`, args[0]);
  };
  patches.push(`${module === http ? 'http' : 'https'}.${name}`);
}

const originalTlsConnect = tls.connect;
tls.connect = function guardedTls(...args) {
  throw record('tls.connect', JSON.stringify(args[0] ?? ''));
};
void originalTlsConnect;
patches.push('tls.connect');

const originalFetch = globalThis.fetch;
globalThis.fetch = function guardedFetch(...args) {
  throw record('fetch', args[0]);
};
void originalFetch;
patches.push('globalThis.fetch');

const reading = () => ({
  mode: process.env.NET_GUARD_MODE || 'deny',
  patches,
  attempts: attempts.length,
  seams: [...new Set(attempts.map((entry) => entry.seam))],
});

globalThis.__netGuard = { attempts, record, reading };
if (process.env.NET_GUARD_OUT) {
  // Written on exit as well as read from stdout by the probe, so the count
  // survives an entry point that forgets to report it and is caught if the
  // process dies after a denied attempt.
  process.on('exit', () => {
    try { require('node:fs').writeFileSync(process.env.NET_GUARD_OUT, JSON.stringify(reading()) + '\n'); } catch { /* a guard that throws on exit hides the real failure */ }
  });
}

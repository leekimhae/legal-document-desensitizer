import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function valueBytes(value) {
  const seen = new WeakSet();
  return Buffer.from(JSON.stringify(value, (_key, item) => {
    if (item && typeof item === 'object') {
      if (seen.has(item)) return '[circular]';
      seen.add(item);
    }
    if (item instanceof Error) {
      const fields = {};
      for (const name of Object.getOwnPropertyNames(item)) {
        const descriptor = Object.getOwnPropertyDescriptor(item, name);
        fields[name] = descriptor && 'value' in descriptor ? descriptor.value : '[accessor]';
      }
      item = fields;
    }
    return item;
  }) ?? 'null');
}
export function createRuntimePrivacy({ secrets = [], content = [] }) {
  const variants = values => values.flatMap(value => {
    if (typeof value !== 'string' || !value.length) throw Error('WB05_PRIVACY_NEEDLE_INVALID');
    const escaped = value.replace(/[\u0080-\uffff]/gu, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    return [Buffer.from(value), Buffer.from(value, 'utf16le'), Buffer.from(escaped),
      Buffer.from(escaped.replace(/\\u([a-f0-9]{4})/gu, (_match, hex) => `\\u${hex.toUpperCase()}`)),
      Buffer.from(Buffer.from(value).toString('base64'))];
  });
  const secretBytes = variants(secrets), contentBytes = variants(content);
  const reports = [];
  const checkBytes = (surface, bytes, { allowContent = false } = {}) => {
    const raw = Buffer.from(bytes);
    const candidates = allowContent ? secretBytes : [...secretBytes, ...contentBytes];
    const hasNeedle = value => candidates.some(needle => value.includes(needle));
    const containsPrivate = () => {
      if (!candidates.length) return false;
      const pending = [raw], seen = new Set();
      while (pending.length) {
        const value = pending.pop(), hash = digest(value);
        if (seen.has(hash)) continue;
        seen.add(hash);
        if (hasNeedle(value)) return true;
        // Host stdout retains its 4-byte length headers. Inspect each actual
        // message body even when a rejected frame never reached the decoder.
        let offset = 0;
        while (offset + 4 <= value.length) {
          const length = value.readUInt32BE(offset);
          if (length < 1 || length > 1_048_576 || offset + 4 + length > value.length) break;
          pending.push(value.subarray(offset + 4, offset + 4 + length));
          offset += 4 + length;
        }
        for (const text of [value.toString('utf8'), value.toString('utf16le')]) {
          // Legal byte arrays are an actual encoded content surface, whether
          // nested in standard Buffer JSON or written into a diagnostic line.
          for (const encoded of text.match(/\[\s*(?:\d{1,3}\s*,\s*)*\d{1,3}\s*\]/gu) ?? []) {
            let array;
            try { array = JSON.parse(encoded); } catch { continue; }
            if (array.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255))
              pending.push(Buffer.from(array));
          }
          // A Base64 snapshot may itself contain Buffer JSON or another encoded
          // snapshot. Deduplicated bytes prevent cycles without silently skipping
          // a nested encoding at an arbitrary depth.
          for (const encoded of text.match(/[A-Za-z0-9+/]{8,}={0,2}/gu) ?? [])
            pending.push(Buffer.from(encoded, 'base64'));
          let parsed;
          try { parsed = JSON.parse(text); } catch { continue; }
          const values = [parsed];
          while (values.length) {
            const item = values.pop();
            if (typeof item === 'string') pending.push(Buffer.from(item));
            else if (Array.isArray(item) && item.length &&
                item.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255))
              pending.push(Buffer.from(item));
            else if (item && typeof item === 'object')
              for (const nested of Object.values(item)) values.push(nested);
          }
        }
      }
      return false;
    };
    const report = { surface, bytes: raw.length, sha256: digest(raw),
      clean: !containsPrivate() };
    reports.push(report);
    if (!report.clean) throw Error(JSON.stringify(report));
    return report;
  };
  const checkValue = (surface, value) => checkBytes(surface, valueBytes(value));
  async function checkTree(surface, root, { allowContentPaths = [], allowMissing = false } = {}) {
    const allowed = new Set(allowContentPaths.map(path => resolve(path).toLowerCase()));
    let index = 0;
    const walk = async directory => {
      const entries = await readdir(directory, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const path = join(directory, entry.name), label = `${surface}/file-${++index}`;
        // Do not follow links or let an outside tree become a permitted read.
        if (entry.isSymbolicLink()) throw Error('WB05_PRIVACY_LINK_UNSUPPORTED');
        checkBytes(`${label}/name`, Buffer.from(entry.name));
        if (entry.isDirectory()) await walk(path);
        else if (entry.isFile()) checkBytes(label, await readFile(path), {
          allowContent: allowed.has(resolve(path).toLowerCase()),
        });
        else throw Error('WB05_PRIVACY_FILE_UNSUPPORTED');
      }
    };
    let state;
    try { state = await lstat(root); }
    catch (error) {
      if (!allowMissing || error.code !== 'ENOENT') throw error;
      return checkBytes(`${surface}/absent`, Buffer.alloc(0));
    }
    if (state.isSymbolicLink() || !state.isDirectory()) throw Error('WB05_PRIVACY_ROOT_INVALID');
    await walk(root);
    // A present empty root is still an explicit measured surface.
    if (!index) checkBytes(`${surface}/empty`, Buffer.alloc(0));
  }
  function observeNativeHost(t, Host, { onFrame } = {}) {
    const instances = new Map();
    const originalSend = Host.prototype.send, originalEmit = Host.prototype.emit;
    const originalSecret = Host.prototype.sendSecret;
    let secretSends = 0;
    const attach = host => {
      if (instances.has(host)) return instances.get(host);
      const observation = { stdout: [], stderr: [], frames: [] };
      const child = host.child;
      if (!child?.stdout || !child?.stderr) throw Error('WB05_PRIVACY_OBSERVER_UNAVAILABLE');
      child.stdout.on('data', chunk => observation.stdout.push(Buffer.from(chunk)));
      child.stderr.on('data', chunk => observation.stderr.push(Buffer.from(chunk)));
      instances.set(host, observation);
      return observation;
    };
    Host.prototype.send = function (...args) { attach(this); return originalSend.apply(this, args); };
    Host.prototype.emit = function (event, ...args) {
      if (event === 'message') { attach(this).frames.push(valueBytes(args[0])); onFrame?.(args[0]); }
      return originalEmit.call(this, event, ...args);
    };
    Host.prototype.sendSecret = function (...args) {
      attach(this); secretSends++;
      return originalSecret.apply(this, args);
    };
    t.after(() => {
      Host.prototype.send = originalSend; Host.prototype.emit = originalEmit;
      Host.prototype.sendSecret = originalSecret;
    });
    return {
      get secretSends() { return secretSends; },
      get hostCount() { return instances.size; },
      check() {
        let index = 0;
        for (const observation of instances.values()) {
          const surface = `native-${++index}`;
          checkBytes(`${surface}/stdout`, Buffer.concat(observation.stdout));
          checkBytes(`${surface}/stderr`, Buffer.concat(observation.stderr));
          checkBytes(`${surface}/frames`, Buffer.from(`[${observation.frames.map(bytes => bytes.toString('utf8')).join(',')}]`));
        }
      },
    };
  }
  return { checkBytes, checkValue, checkTree, observeNativeHost, reports,
    emitReport() { console.log(JSON.stringify({ wb05Privacy: reports })); } };
}

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, parse, resolve, sep } from 'node:path';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const sha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
export const validPin = value => sha256(value?.sha256) && Number.isSafeInteger(value.bytes) && value.bytes >= 0;
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const keys = (value, names) => record(value) && Object.keys(value).length === names.length
  && names.every(name => Object.hasOwn(value, name));
export const metadataLimit = 16 * 1024 * 1024;

export function logicalName(name) {
  assert.ok(typeof name === 'string' && !/[\\:]/u.test(name) && [...name].every(char => char.codePointAt(0) >= 32)
    && name.split('/').every(part => part && !/[. ]$/u.test(part)), 'UNSAFE_LOGICAL');
  return name;
}

export function under(root, logical) {
  return join(root, logicalName(logical));
}

export function parseJson(raw) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
}

export async function plainPath(path) {
  assert.ok(typeof path === 'string' && isAbsolute(path) && resolve(path) === path, 'CANONICAL_ABSOLUTE_PATH_REQUIRED');
  const head = parse(path).root;
  let cursor = head, stat;
  for (const part of ['', ...path.slice(head.length).split(sep).filter(Boolean)]) {
    cursor = part ? join(cursor, part) : cursor;
    if (stat) assert.ok(stat.isDirectory(), 'PARENT_NOT_DIRECTORY');
    stat = await lstat(cursor, { bigint: true });
    assert.ok(!stat.isSymbolicLink(), 'LINK_REFUSED');
  }
  assert.equal(await realpath(path), path, 'REPARSE_OR_NONCANONICAL_PATH_REFUSED');
  if (stat.isFile()) assert.equal(stat.nlink, 1n, 'HARD_LINK_REFUSED');
  return stat;
}

export async function absent(path) {
  try {
    await plainPath(path);
    return false;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
}

const identityMatches = (a, b) => b.isFile() && ['dev', 'ino', 'size', 'nlink', 'mtimeNs', 'ctimeNs'].every(k => a[k] === b[k]);

// Hash on one open handle, compare the path and handle before and after reading.
export async function readPinned(path, pin, { bufferLimit } = {}) {
  const named = await plainPath(path);
  assert.ok(named.isFile() && named.size <= BigInt(Number.MAX_SAFE_INTEGER), 'REGULAR_FILE_REQUIRED');
  if (pin !== undefined) assert.ok(sha256(pin?.sha256) && (pin.bytes === undefined
    || (validPin(pin) && named.size === BigInt(pin.bytes))), 'PIN_MISMATCH');
  if (bufferLimit !== undefined) assert.ok(Number.isSafeInteger(bufferLimit) && bufferLimit <= metadataLimit
    && named.size <= BigInt(bufferLimit), 'METADATA_LIMIT');
  const file = await open(path, 'r');
  try {
    assert.ok(identityMatches(named, await file.stat({ bigint: true })), 'FILE_CHANGED');
    const hash = createHash('sha256');
    const data = bufferLimit === undefined ? undefined : Buffer.alloc(Number(named.size));
    let bytes = 0;
    for await (const chunk of file.createReadStream({ autoClose: false, end: Math.max(0, Number(named.size) - 1) })) {
      assert.ok(bytes + chunk.length <= Number(named.size), 'FILE_CHANGED');
      hash.update(chunk);
      data?.set(chunk, bytes);
      bytes += chunk.length;
    }
    assert.ok(identityMatches(named, await file.stat({ bigint: true })) && identityMatches(named, await plainPath(path))
      && BigInt(bytes) === named.size, 'FILE_CHANGED');
    const sha256 = hash.digest('hex');
    if (pin !== undefined) assert.equal(sha256, pin.sha256, 'PIN_MISMATCH');
    return { bytes, sha256, data };
  } finally {
    await file.close();
  }
}

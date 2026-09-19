import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// The native hosts are compiled with the legacy csc.exe shipped in
// Microsoft.NET/Framework64/v4.0.30319. That compiler predates Roslyn and has no
// /deterministic switch, so two compiles of identical sources differ in exactly two
// places: the COFF TimeDateStamp and the module MVID. Pinning both from the compiler
// inputs makes the output byte-identical for identical sources, which is what lets the
// acceptance evidence bind a native binary hash without going stale on every rebuild.
//
// Only those two fields are rewritten. Nothing validates either at load time: the MVID
// is an opaque module identity, and the timestamp is metadata. The trusted-file hashes
// the hosts enforce live in the generated *Integrity.cs sources, not in the executable.
const PINNED_TIME_DATE_STAMP = 0;

function parsePe(bytes) {
  const pe = bytes.readUInt32LE(0x3c);
  if (bytes.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw Error('native output is not a PE image');
  const sections = bytes.readUInt16LE(pe + 6);
  const optionalSize = bytes.readUInt16LE(pe + 20);
  const optional = pe + 24;
  const dataDirectories = optional + (bytes.readUInt16LE(optional) === 0x20b ? 112 : 96);
  const table = optional + optionalSize;
  const mapped = [];
  for (let index = 0; index < sections; index += 1) {
    const header = table + index * 40;
    mapped.push({ virtual: bytes.readUInt32LE(header + 12), size: bytes.readUInt32LE(header + 16), raw: bytes.readUInt32LE(header + 20) });
  }
  const offset = (rva) => {
    for (const section of mapped) if (rva >= section.virtual && rva < section.virtual + section.size) return section.raw + (rva - section.virtual);
    throw Error(`native output has an unmapped RVA 0x${rva.toString(16)}`);
  };
  return { pe, offset, dataDirectories };
}

// The MVID is metadata heap entry 1, so it is the first 16 bytes of the #GUID stream. A
// single-module csc assembly has no other GUIDs; if that ever changes this must be
// revisited rather than patched blind, so the heap size is asserted instead of assumed.
function guidHeapOffset(bytes, { offset, dataDirectories }) {  const cli = offset(bytes.readUInt32LE(dataDirectories + 14 * 8));
  const metadata = offset(bytes.readUInt32LE(cli + 8));
  const versionLength = bytes.readUInt32LE(metadata + 12);
  let cursor = metadata + 16 + versionLength + 2;
  const streams = bytes.readUInt16LE(cursor);
  cursor += 2;
  let guid = null;
  for (let index = 0; index < streams; index += 1) {
    const at = bytes.readUInt32LE(cursor);
    const size = bytes.readUInt32LE(cursor + 4);
    cursor += 8;
    let end = cursor;
    while (bytes[end] !== 0) end += 1;
    const name = bytes.toString('latin1', cursor, end);
    cursor = (end + 1 + 3) & ~3;
    if (name === '#GUID') guid = { at: metadata + at, size };
  }
  if (!guid) throw Error('native output has no #GUID heap');
  if (guid.size !== 16) throw Error(`native #GUID heap is ${guid.size} bytes, expected the single module MVID`);
  return guid.at;
}

// The compiler's own helper type carries a fresh GUID on every compile.
//
// Whenever csc needs a static data blob it names the generated type
// `<PrivateImplementationDetails>{8-4-4-4-12}` and draws that GUID from the clock, so
// two compiles of identical sources still differ - measured here as thirty bytes in six
// runs spanning that 36-character name, with the COFF timestamp already zero and the
// MVID already pinned.  Nothing validates the value: it is a compiler-internal type
// name, not a handle, not a signature and not a hash.  Overwriting it with a name
// derived from the same seed keeps every offset in the image where it was, which is why
// the replacement is the same length rather than a removal.
const PRIVATE_IMPLEMENTATION_MARK = '<PrivateImplementationDetails>{';
const PRIVATE_IMPLEMENTATION_NAME = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
function pinPrivateImplementationGuid(bytes, seed) {
  const at = bytes.indexOf(PRIVATE_IMPLEMENTATION_MARK, 0, 'latin1');
  // A compile that needs no static data blob emits no such type, and that is not a
  // failure: the hosts that have none are reproducible already.
  if (at < 0) return;
  const start = at + PRIVATE_IMPLEMENTATION_MARK.length;
  const end = bytes.indexOf('}', start, 'latin1');
  const name = end < 0 ? '' : bytes.toString('latin1', start, end);
  // Asserted rather than patched blind, for the same reason the #GUID heap size is:
  // a name that is not the shape this code knows about means the compiler changed, and
  // guessing at it would silently produce an unreproducible binary again.
  if (!PRIVATE_IMPLEMENTATION_NAME.test(name))
    throw Error(`native private implementation name is not a GUID: ${JSON.stringify(name.slice(0, 64))}`);
  const replacement = createHash('sha256').update(seed).digest('hex').slice(0, 32).toUpperCase()
    .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
  bytes.write(replacement, start, 'latin1');
}

export function pinVolatilePeFields(executable, inputs) {
  const bytes = readFileSync(executable);
  const { pe, ...layout } = parsePe(bytes);
  const seed = createHash('sha256');
  for (const input of inputs) {
    const contents = readFileSync(input);
    seed.update(`${input}\0${contents.length}\0`, 'latin1');
    seed.update(contents);
  }
  // Raw digest bytes rather than a reordered identifier: the value only has to be stable
  // and traceable to the inputs, not to read back as a canonical UUID string.
  const seedBytes = seed.digest();
  seedBytes.subarray(0, 16).copy(bytes, guidHeapOffset(bytes, layout));
  pinPrivateImplementationGuid(bytes, seedBytes);
  bytes.writeUInt32LE(PINNED_TIME_DATE_STAMP, pe + 8);
  writeFileSync(executable, bytes);
}

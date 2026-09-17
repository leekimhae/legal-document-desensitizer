// An independent ZIP reader.
//
// It parses the archive the way a *reader* has to: find the end-of-central-
// directory record by scanning backwards, take the file list from the central
// directory, follow each entry's local header for the data offset, and recompute
// both the CRC and the SHA-256 of the bytes it got back.  Nothing here shares a
// *judgement* with the writer: the CRC-32 primitive and the chunked digest fold
// are imported, and everything that decides what the bytes must be - the entry
// list, the offsets, the sizes, the agreement verdicts - is computed here.  So
// "the archive says the same thing the packager intended" stays a comparison
// between two implementations rather than a memory of what was just written.
//
// The digest fold is imported rather than written again for a measured reason:
// `Hash.update` answers `RangeError: data is too long` above 2 GiB, which is a
// property of the call and not of the archive, and the full package's OCR
// weights are 2.15 GiB.  A second copy of that fold is the same ceiling in a
// second place.
//
// A note on what is deliberately *not* trusted: the sizes and CRC in the local
// header are read for information, and then the recomputation is what counts.  A
// ZIP whose header disagrees with its payload is exactly the failure a reader
// must survive, and it is the failure a self-consistent reader cannot see.

import { openSync, readSync, closeSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

import { crc32, digestHex } from './zip-write.mjs';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

const TAIL = 66 * 1024;

function readRange(fd, offset, length) {
  const buffer = Buffer.allocUnsafe(length);
  const read = readSync(fd, buffer, 0, length, offset);
  return buffer.subarray(0, read);
}

function findEocd(fd, size) {
  const length = Math.min(TAIL, size);
  const tail = readRange(fd, size - length, length);
  for (let index = tail.length - 22; index >= 0; index -= 1) {
    if (tail.readUInt32LE(index) === EOCD_SIGNATURE) return size - length + index;
  }
  throw Error('ZIP_READER: no end-of-central-directory record');
}

/** The archive's file list, read from the central directory alone. */
export function readCentralDirectory(path) {
  const size = statSync(path).size;
  const fd = openSync(path, 'r');
  try {
    const eocdOffset = findEocd(fd, size);
    const record = readRange(fd, eocdOffset, 22);
    const count = record.readUInt16LE(10);
    const directoryBytes = record.readUInt32LE(12);
    const directoryOffset = record.readUInt32LE(16);
    const directory = readRange(fd, directoryOffset, directoryBytes);
    const entries = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      if (directory.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
        throw Error(`ZIP_READER: entry ${index} does not start with a central header`);
      }
      const flags = directory.readUInt16LE(cursor + 8);
      const nameLength = directory.readUInt16LE(cursor + 28);
      const extraLength = directory.readUInt16LE(cursor + 30);
      const commentLength = directory.readUInt16LE(cursor + 32);
      const name = directory.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
      entries.push({
        name,
        utf8Flag: (flags & 0x0800) !== 0,
        method: directory.readUInt16LE(cursor + 10),
        crc: directory.readUInt32LE(cursor + 16),
        compressedBytes: directory.readUInt32LE(cursor + 20),
        bytes: directory.readUInt32LE(cursor + 24),
        externalAttributes: directory.readUInt32LE(cursor + 38),
        localOffset: directory.readUInt32LE(cursor + 42),
      });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    if (cursor !== directory.length) {
      throw Error(`ZIP_READER: ${directory.length - cursor} unread bytes in the central directory`);
    }
    return entries;
  } finally {
    closeSync(fd);
  }
}

/** One entry's bytes, with the CRC and digest recomputed from those bytes. */
export function readEntry(path, name) {
  const size = statSync(path).size;
  const fd = openSync(path, 'r');
  try {
    const list = readCentralDirectory(path);
    const entry = list.find((candidate) => candidate.name === name);
    if (!entry) throw Error(`ZIP_READER: ${name} is not in the archive`);
    const header = readRange(fd, entry.localOffset, 30);
    if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) {
      throw Error(`ZIP_READER: ${name} does not point at a local header`);
    }
    const nameLength = header.readUInt16LE(26);
    const extraLength = header.readUInt16LE(28);
    const start = entry.localOffset + 30 + nameLength + extraLength;
    const raw = readRange(fd, start, entry.compressedBytes);
    if (raw.length !== entry.compressedBytes) {
      throw Error(`ZIP_READER: ${name} is truncated (${raw.length} < ${entry.compressedBytes})`);
    }
    const data = entry.method === 8 ? inflateRawSync(raw) : raw;
    if (entry.method !== 8 && entry.method !== 0) {
      throw Error(`ZIP_READER: ${name} uses compression method ${entry.method}`);
    }
    const recomputed = crc32(data, 0);
    return {
      name,
      method: entry.method,
      declaredBytes: entry.bytes,
      declaredCrc: entry.crc,
      bytes: data.length,
      crc: recomputed,
      crcAgrees: recomputed === entry.crc,
      sizeAgrees: data.length === entry.bytes,
      sha256: digestHex(data),
      data,
    };
  } finally {
    closeSync(fd);
  }
}

export function archiveBytes(path) {
  return statSync(path).size;
}

/**
 * The machine type, the optional-header magic and the bitness of a PE image, read
 * out of its own headers.
 *
 * This exists so that "x86-64" in the delivery document can be answered by the
 * executables that actually shipped rather than by the intent of the build.  The
 * caller hands it the head of an entry it has just read back out of the archive,
 * so the bytes being described are the bytes in the package.
 */
export function peImage(head) {
  if (head.length < 0x40) throw Error('PE: the head buffer is too short to hold a DOS header');
  if (head.readUInt16LE(0) !== 0x5a4d) throw Error('PE: not an MZ image');
  const lfanew = head.readUInt32LE(0x3c);
  if (head.length < lfanew + 26) throw Error('PE: the COFF header is beyond the head buffer');
  if (head.readUInt32LE(lfanew) !== 0x00004550) throw Error('PE: no PE signature');
  const machine = head.readUInt16LE(lfanew + 4);
  const magic = head.readUInt16LE(lfanew + 24);
  const names = {
    0x014c: 'I386',
    0x8664: 'AMD64',
    0xaa64: 'ARM64',
    0x01c4: 'ARMNT',
  };
  // 0x20b is PE32+ (64-bit); 0x10b is PE32 (32-bit).  A 64-bit machine type with
  // a 32-bit optional header is not a thing, so both are read and both are
  // reported: the document's claim is about the pair, not about one of them.
  const flavours = { 0x10b: 'PE32', 0x20b: 'PE32+' };
  return {
    machine,
    name: names[machine] ?? `UNKNOWN-0x${machine.toString(16)}`,
    magic,
    flavour: flavours[magic] ?? `UNKNOWN-0x${magic.toString(16)}`,
    bits: magic === 0x20b ? 64 : magic === 0x10b ? 32 : 0,
  };
}


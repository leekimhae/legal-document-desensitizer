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
import { createHash } from 'node:crypto';
import { openSync, readSync, closeSync, fstatSync, statSync } from 'node:fs';
import { open, lstat } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createInflateRaw, inflateRawSync } from 'node:zlib';

import { digestHex } from './zip-write.mjs';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

const TAIL = 66 * 1024;
const CHUNK = 64 * 1024;
const METADATA_LIMIT = 16 * 1024 * 1024;

function readRange(fd, offset, length) {
  const buffer = Buffer.allocUnsafe(length);
  const read = readSync(fd, buffer, 0, length, offset);
  return buffer.subarray(0, read);
}

function findEocd(fd, size) {
  const length = Math.min(TAIL, size);
  const tail = readRange(fd, size - length, length);
  for (let index = tail.length - 22; index >= 0; index -= 1) {
    if (tail.readUInt32LE(index) === EOCD_SIGNATURE && index + 22 + tail.readUInt16LE(index + 20) === tail.length) {
      return size - length + index;
    }
  }
  throw Error('ZIP_READER: no end-of-central-directory record');
}

/** The archive's file list, read from the central directory alone. */
export function readCentralDirectory(path) {
  const fd = openSync(path, 'r');
  try {
    return readDirectory(fd, fstatSync(fd).size).entries;
  } finally {
    closeSync(fd);
  }
}

function readDirectory(fd, size, directoryLimit = size) {
  const eocdOffset = findEocd(fd, size);
  const record = readRange(fd, eocdOffset, 22);
  const count = record.readUInt16LE(10);
  const directoryBytes = record.readUInt32LE(12);
  const directoryOffset = record.readUInt32LE(16);
  if (record.readUInt16LE(4) || record.readUInt16LE(6) || record.readUInt16LE(8) !== count
      || directoryBytes > directoryLimit || directoryOffset + directoryBytes > eocdOffset) {
    throw Error('ZIP_READER: central directory outside bounds or on multiple disks');
  }
  const directory = readRange(fd, directoryOffset, directoryBytes);
  if (directory.length !== directoryBytes) throw Error('ZIP_READER: truncated central directory');
  const entries = [];
  const rawNames = new Map();
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > directory.length || directory.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw Error(`ZIP_READER: entry ${index} does not start with a central header`);
    }
    const flags = directory.readUInt16LE(cursor + 8);
    const nameLength = directory.readUInt16LE(cursor + 28);
    const extraLength = directory.readUInt16LE(cursor + 30);
    const commentLength = directory.readUInt16LE(cursor + 32);
    const nameStart = cursor + 46;
    const end = nameStart + nameLength + extraLength + commentLength;
    if (end > directory.length) throw Error(`ZIP_READER: truncated central member ${index}`);
    const rawName = directory.subarray(nameStart, nameStart + nameLength);
    const name = rawName.toString('utf8');
    if (flags & 1) throw Error(`ZIP_READER: ${name} is encrypted`);
    const entry = {
      name,
      utf8Flag: (flags & 0x0800) !== 0,
      method: directory.readUInt16LE(cursor + 10),
      crc: directory.readUInt32LE(cursor + 16),
      compressedBytes: directory.readUInt32LE(cursor + 20),
      bytes: directory.readUInt32LE(cursor + 24),
      externalAttributes: directory.readUInt32LE(cursor + 38),
      localOffset: directory.readUInt32LE(cursor + 42),
    };
    entries.push(entry);
    rawNames.set(entry, rawName);
    cursor = end;
  }
  if (cursor !== directory.length) {
    throw Error(`ZIP_READER: ${directory.length - cursor} unread bytes in the central directory`);
  }
  return { entries, directoryOffset, rawNames };
}

function memberStart(fd, entry, rawName, end) {
  const { name, method, localOffset, compressedBytes } = entry;
  if (method !== 8 && method !== 0) throw Error(`ZIP_READER: ${name} uses compression method ${method}`);
  if (localOffset + 30 > end) throw Error(`ZIP_READER: ${name} has a truncated local header`);
  const header = readRange(fd, localOffset, 30);
  if (header.length !== 30 || header.readUInt32LE(0) !== LOCAL_SIGNATURE) {
    throw Error(`ZIP_READER: ${name} does not point at a local header`);
  }
  if (header.readUInt16LE(8) !== method || (header.readUInt16LE(6) & 1)) {
    throw Error(`ZIP_READER: ${name} local compression method or encryption disagrees with central directory`);
  }
  const nameLength = header.readUInt16LE(26);
  const start = localOffset + 30 + nameLength + header.readUInt16LE(28);
  if (start + compressedBytes > end) throw Error(`ZIP_READER: truncated member ${name}`);
  if (!readRange(fd, localOffset + 30, nameLength).equals(rawName)) {
    throw Error(`ZIP_READER: ${name} local member name disagrees with central directory`);
  }
  return start;
}

async function* chunks(file, start, size, signal) {
  const end = start + size;
  for (let offset = start; offset < end;) {
    signal?.throwIfAborted();
    const buffer = Buffer.allocUnsafe(Math.min(end - offset, CHUNK));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, offset);
    if (bytesRead === 0) throw Error('ZIP_READER: truncated file while streaming');
    offset += bytesRead;
    yield buffer.subarray(0, bytesRead);
  }
}

async function readStreamedMember(file, entry, rawName, directoryOffset, { bytes: expectedBytes, sha256, bufferLimit } = {}) {
  const { name, bytes: declaredBytes, crc: declaredCrc, method, compressedBytes } = entry;
  if (expectedBytes !== undefined && expectedBytes !== declaredBytes) throw Error(`ZIP_READER: ${name} member length pin mismatch`);
  if (bufferLimit !== undefined && (!Number.isSafeInteger(bufferLimit) || bufferLimit < declaredBytes || bufferLimit > METADATA_LIMIT)) {
    throw Error(`ZIP_READER: ${name} exceeds the metadata buffer limit`);
  }
  const start = memberStart(file.fd, entry, rawName, directoryOffset);
  const data = bufferLimit === undefined ? undefined : Buffer.allocUnsafe(declaredBytes);
  const hash = createHash('sha256');
  let bytes = 0, crc = 0;
  const sink = new Writable({ write(chunk, _encoding, done) {
    if (bytes + chunk.length > declaredBytes) return done(Error(`ZIP_READER: ${name} output exceeds declared length`));
    data?.set(chunk, bytes);
    bytes += chunk.length;
    crc = crc32(chunk, crc);
    hash.update(chunk);
    done();
  } });
  const source = ({ signal }) => chunks(file, start, compressedBytes, signal);
  if (method === 8) {
    const inflate = createInflateRaw({ chunkSize: CHUNK });
    await pipeline(source, inflate, sink);
    if (inflate.bytesWritten !== compressedBytes) throw Error(`ZIP_READER: ${name} has unread compressed bytes`);
  } else {
    await pipeline(source, sink);
  }
  if (bytes !== declaredBytes) throw Error(`ZIP_READER: ${name} decoded length mismatch`);
  if (crc !== declaredCrc) throw Error(`ZIP_READER: ${name} CRC-32 mismatch`);
  const digest = hash.digest('hex');
  if (sha256 !== undefined && digest !== sha256) throw Error(`ZIP_READER: ${name} member SHA-256 mismatch`);
  return { name, method, bytes, crc, sha256: digest, ...(data === undefined ? {} : { data }) };
}

/** Verify one fixed archive through a single read-only handle, indexed once. */
export async function withPinnedZip(path, { bytes: archiveSize, sha256: archiveSha }, verify) {
  if (!Number.isSafeInteger(archiveSize) || archiveSize < 0 || !/^[a-f0-9]{64}$/u.test(archiveSha)) {
    throw Error('ZIP_READER: invalid archive pin');
  }
  const named = await lstat(path, { bigint: true });
  if (!named.isFile() || named.size !== BigInt(archiveSize)) throw Error('ZIP_READER: archive length or file type mismatch');
  const file = await open(path, 'r');
  try {
    const initial = await file.stat({ bigint: true });
    const sameFile = stat => stat.isFile() && stat.dev === initial.dev && stat.ino === initial.ino
      && stat.size === initial.size && stat.mtimeNs === initial.mtimeNs && stat.ctimeNs === initial.ctimeNs;
    if (!sameFile(named)) throw Error('ZIP_READER: archive identity changed while opening');
    async function checkArchive(phase) {
      const hash = createHash('sha256');
      for await (const chunk of chunks(file, 0, archiveSize)) hash.update(chunk);
      if (hash.digest('hex') !== archiveSha) throw Error(`ZIP_READER: archive SHA-256 mismatch ${phase} member verification`);
      if (!sameFile(await lstat(path, { bigint: true })) || !sameFile(await file.stat({ bigint: true }))) {
        throw Error(`ZIP_READER: archive identity changed ${phase} member verification`);
      }
    }
    await checkArchive('before');
    const { entries, directoryOffset, rawNames } = readDirectory(file.fd, archiveSize, METADATA_LIMIT);
    const indexed = new Map(entries.map(entry => [entry.name, Object.freeze(entry)]));
    if (indexed.size !== entries.length) throw Error('ZIP_READER: duplicate member name');
    const result = await verify({ entries: Object.freeze(entries), read(name, options) {
      const entry = indexed.get(name);
      if (!entry) return Promise.reject(Error(`ZIP_READER: ${name} is not in the archive`));
      return readStreamedMember(file, entry, rawNames.get(entry), directoryOffset, options);
    } });
    await checkArchive('after');
    return result;
  } finally {
    await file.close();
  }
}

/** Synchronous byte access for existing extraction callers. Use withPinnedZip for verification. */
export function readEntry(path, name) {
  const fd = openSync(path, 'r');
  try {
    const { entries, directoryOffset, rawNames } = readDirectory(fd, fstatSync(fd).size);
    const entry = entries.find((candidate) => candidate.name === name);
    if (!entry) throw Error(`ZIP_READER: ${name} is not in the archive`);
    const start = memberStart(fd, entry, rawNames.get(entry), directoryOffset);
    const raw = readRange(fd, start, entry.compressedBytes);
    if (raw.length !== entry.compressedBytes) {
      throw Error(`ZIP_READER: ${name} is truncated (${raw.length} < ${entry.compressedBytes})`);
    }
    const data = entry.method === 8 ? inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.bytes) }) : raw;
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


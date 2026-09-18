// A single-pass walk over a ZIP, written for this board rather than shared with
// the T09.3 reader.
//
// Why a second reader exists at all.  T09.3's `zip-read.mjs` answers "what is
// entry X?" by parsing the whole central directory per call, which is the right
// shape when a board reads a handful of entries and the wrong one when it has to
// account for 30,435 of them.  This module answers "what is in this archive?"
// in one pass, and it is deliberately a *second* implementation: the release
// manifest is generated from a walk, and the acceptance re-derives every number
// in it from its own walk, so a disagreement between the two is possible in a
// way that a shared helper could never be.
//
// What it does not trust.  The sizes and CRC in the central directory are read
// as claims; the bytes are then inflated and both are recomputed.  An entry whose
// header disagrees with its payload is a reading (`crcAgrees: false`) and not an
// exception, because the failure a reader has to survive is exactly the one that
// a reader which believes its own index cannot see.
//
// The digest fold is imported from the writer: `Hash.update` answers
// `RangeError: data is too long` above 2 GiB, and the OCR weights in the full
// archive are 2.15 GiB, so a second copy of that fold would be the same ceiling
// in a second place (the reason T09.3 recorded when it fixed it there).

import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

import { crc32, digestFile, digestHex } from '../portable/zip-write.mjs';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_TAIL = 66 * 1024;

function readRange(fd, offset, length) {
  const buffer = Buffer.allocUnsafe(length);
  const read = readSync(fd, buffer, 0, length, offset);
  return buffer.subarray(0, read);
}

/**
 * The archive's file list, from the central directory alone.
 *
 * `utf8` names are decoded as UTF-8 whether or not the entry sets the flag: the
 * archives this project writes are produced by its own writer, which always
 * sets it, and a reader that silently mojibake'd the archive root would report
 * every path as missing.
 */
export function listEntries(path) {
  const size = statSync(path).size;
  const fd = openSync(path, 'r');
  try {
    const length = Math.min(EOCD_TAIL, size);
    const tail = readRange(fd, size - length, length);
    let eocd = -1;
    for (let index = tail.length - 22; index >= 0; index -= 1) {
      if (tail.readUInt32LE(index) === EOCD_SIGNATURE) { eocd = size - length + index; break; }
    }
    if (eocd < 0) throw Error('ZIP_SCAN: no end-of-central-directory record');
    const record = readRange(fd, eocd, 22);
    const count = record.readUInt16LE(10);
    const directoryBytes = record.readUInt32LE(12);
    const directoryOffset = record.readUInt32LE(16);
    const directory = readRange(fd, directoryOffset, directoryBytes);
    const entries = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      if (directory.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
        throw Error(`ZIP_SCAN: entry ${index} does not start with a central header`);
      }
      const nameLength = directory.readUInt16LE(cursor + 28);
      const extraLength = directory.readUInt16LE(cursor + 30);
      const commentLength = directory.readUInt16LE(cursor + 32);
      entries.push({
        name: directory.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8'),
        method: directory.readUInt16LE(cursor + 10),
        crc: directory.readUInt32LE(cursor + 16),
        compressedBytes: directory.readUInt32LE(cursor + 20),
        bytes: directory.readUInt32LE(cursor + 24),
        localOffset: directory.readUInt32LE(cursor + 42),
      });
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  } finally {
    closeSync(fd);
  }
}

/**
 * Every entry, inflated once, digested, and optionally kept.
 *
 * `keep` decides which entries come back with their bytes attached.  The
 * default is to keep nothing, which is what a board wants when it is measuring
 * a 3.8 GiB payload: the 2.15 GiB OCR weight is digested and dropped rather
 * than held next to the 25 MiB of license texts that are kept on purpose.
 *
 * `visit` is called with each finished record and its bytes as the walk goes
 * past it, which is how a caller scans the text-shaped subset without retaining
 * it.  Holding that subset instead would mean keeping ~370 MB of upstream text
 * alive at once just to run three regexes over it one entry at a time, and the
 * peak would grow with the archive rather than with the question.
 *
 * `contentsDigest` is a fold over `sha256<TAB>bytes<TAB>name` in name order, so
 * it changes if any entry's bytes, size or name changes, and so two runs over
 * the same archive agree without either of them shipping the per-entry digests.
 */
export function walkArchive(path, { keep = () => false, visit = null } = {}) {
  const startedAt = Date.now();
  const listing = listEntries(path);
  const fd = openSync(path, 'r');
  const entries = [];
  const unreadable = [];
  const duplicates = [];
  const seen = new Set();
  const contents = createDigest();
  let unpackedBytes = 0;
  let largest = { name: null, bytes: 0 };
  try {
    for (const entry of listing) {
      if (seen.has(entry.name)) duplicates.push(entry.name);
      seen.add(entry.name);
      const record = {
        name: entry.name,
        method: entry.method,
        compressedBytes: entry.compressedBytes,
        bytes: entry.bytes,
        declaredCrc: entry.crc,
        sha256: null,
        crc: null,
        crcAgrees: false,
        sizeAgrees: false,
      };
      let payload = null;
      try {
        const header = readRange(fd, entry.localOffset, 30);
        if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) {
          throw Error('ZIP_SCAN: the entry does not point at a local header');
        }
        const start = entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
        const raw = readRange(fd, start, entry.compressedBytes);
        if (raw.length !== entry.compressedBytes) {
          throw Error(`ZIP_SCAN: truncated (${raw.length} < ${entry.compressedBytes})`);
        }
        const data = entry.method === 8 ? inflateRawSync(raw) : raw;
        if (entry.method !== 8 && entry.method !== 0) {
          throw Error(`ZIP_SCAN: compression method ${entry.method}`);
        }
        record.bytes = data.length;
        record.sha256 = digestHex(data);
        record.crc = crc32(data, 0);
        record.sizeAgrees = data.length === entry.bytes;
        record.crcAgrees = record.crc === entry.crc;
        unpackedBytes += data.length;
        if (data.length > largest.bytes) largest = { name: entry.name, bytes: data.length };
        if (keep(entry.name)) record.data = data;
        payload = data;
      } catch (error) {
        unreadable.push({ name: entry.name, code: String(error?.code ?? error?.message ?? error) });
      }
      // The bytes go to the visitor and then out of scope: only `keep` retains
      // anything, so a scanner pays for one entry's memory at a time.
      if (visit) visit(record, payload);
      entries.push(record);
      contents.update(`${record.sha256 ?? 'unreadable'}\t${record.bytes}\t${entry.name}\n`);
    }
  } finally {
    closeSync(fd);
  }
  return {
    path,
    bytes: statSync(path).size,
    entryCount: entries.length,
    unpackedBytes,
    contentsDigest: contents.hex(),
    entries,
    unreadable,
    duplicates,
    storedEntries: entries.filter((entry) => entry.method === 0).length,
    largest,
    elapsedMs: Date.now() - startedAt,
  };
}

/** A running SHA-256 that reports its own state, so entries can be digested one
 *  at a time without a single call that a 2 GiB entry would overflow. */
function createDigest() {
  const hash = createHash('sha256');
  return {
    update: (chunk) => { hash.update(chunk); },
    hex: () => hash.digest('hex'),
  };
}

/** The archive's own byte digest, folded so a 2.4 GiB file is not one call. */
export { digestFile };

/**
 * The same entries, with the archive root stripped, so that every comparison
 * below is between repository-relative spellings and not between one spelling
 * and another with a Chinese folder in front of it.
 */
export function relativePaths(walk, root) {
  const prefix = `${root}/`;
  return walk.entries.map((entry) => (entry.name.startsWith(prefix) ? entry.name.slice(prefix.length) : entry.name));
}

// A deterministic ZIP writer.
//
// Why this exists instead of a library: the archive has to be *reproducible*.
// "解压即可启动" is worth nothing to a reader who cannot tell whether the archive
// they hold is the one that was measured, and the cheapest way to give them that
// is to make two builds of the same tree produce the same bytes - fixed
// timestamp, sorted names, no compression level that depends on a library's
// mood.  The archive digest then covers the whole delivery, and a build that
// silently reorders a directory or stamps the wall clock shows up as a digest
// change rather than as a version bump somebody has to remember.
//
// Deliberate limits: no data descriptors, no zip64, no encryption, nothing
// beyond what a Windows 10 `tar.exe` and PowerShell `Expand-Archive` already
// read.  Those two are the extractors the acceptance actually uses, because
// "somebody else's unzipper accepts it" is a stronger statement than "my reader
// accepts it".

import { createWriteStream, openSync, readFileSync, readSync, closeSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { once } from 'node:events';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value;
  }
  return table;
})();

export function crc32(buffer, seed = 0) {
  let crc = ~seed;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return ~crc >>> 0;
}

/** 1980-01-01 00:00:00, the earliest timestamp a DOS field can hold. */
const FIXED_TIME = 0;
const FIXED_DATE = 0x0021;

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;

const CHUNK = 1 << 22;

function needsUtf8(name) {
  return /[^\u0000-\u007f]/.test(name);
}

/**
 * Read a file once, returning its digest, sizes and - for deflated entries - the
 * compressed payload.
 *
 * The two policies are implemented differently on purpose.  A deflated entry is
 * read whole and compressed in one call, because raw deflate is a stateful stream
 * and chunk-by-chunk accumulation would hold the file *twice* while the largest
 * member of this archive is 234 MB.  A stored entry is streamed and never
 * resident: there is nothing to compress, so nothing needs to be in memory.
 */
export function measureFile(path, method) {
  if (method === 'deflate') {
    const whole = readFileSync(path);
    const stored = deflateRawSync(whole, { level: 9 });
    return {
      bytes: whole.length,
      crc: crc32(whole, 0),
      sha256: createHash('sha256').update(whole).digest('hex'),
      method,
      stored,
      storedBytes: stored.length,
    };
  }
  const descriptor = openSync(path, 'r');
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(CHUNK);
    let bytes = 0;
    let crc = 0;
    for (;;) {
      const read = readSync(descriptor, buffer, 0, CHUNK, null);
      if (read <= 0) break;
      const slice = buffer.subarray(0, read);
      hash.update(slice);
      crc = crc32(slice, crc);
      bytes += read;
    }
    return { bytes, crc, sha256: hash.digest('hex'), method, stored: null, storedBytes: bytes };
  } finally {
    closeSync(descriptor);
  }
}

export function measureBuffer(data, method) {
  const crc = crc32(data, 0);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const stored = method === 'deflate' ? deflateRawSync(data, { level: 9 }) : null;
  return {
    bytes: data.length,
    crc,
    sha256,
    method,
    stored,
    storedBytes: stored ? stored.length : data.length,
  };
}

function localHeader(entry) {
  const nameBytes = Buffer.from(entry.name, 'utf8');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(LOCAL_SIGNATURE, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(needsUtf8(entry.name) ? 0x0800 : 0x0000, 6);
  header.writeUInt16LE(entry.method === 'deflate' ? 8 : 0, 8);
  header.writeUInt16LE(FIXED_TIME, 10);
  header.writeUInt16LE(FIXED_DATE, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(entry.storedBytes, 18);
  header.writeUInt32LE(entry.bytes, 22);
  header.writeUInt16LE(nameBytes.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, nameBytes]);
}

function centralHeader(entry, offset) {
  const nameBytes = Buffer.from(entry.name, 'utf8');
  const header = Buffer.alloc(46);
  header.writeUInt32LE(CENTRAL_SIGNATURE, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(needsUtf8(entry.name) ? 0x0800 : 0x0000, 8);
  header.writeUInt16LE(entry.method === 'deflate' ? 8 : 0, 10);
  header.writeUInt16LE(FIXED_TIME, 12);
  header.writeUInt16LE(FIXED_DATE, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.storedBytes, 20);
  header.writeUInt32LE(entry.bytes, 24);
  header.writeUInt16LE(nameBytes.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  // Bit 5 of the external attributes marks a file for a FAT-style reader; the
  // mode bits a Unix reader would consult are deliberately left at zero, so the
  // archive does not carry the permissions of the machine that built it.
  header.writeUInt32LE(0x20, 38);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, nameBytes]);
}

function eocd(count, centralBytes, centralOffset) {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(EOCD_SIGNATURE, 0);
  record.writeUInt16LE(0, 4);
  record.writeUInt16LE(0, 6);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(centralBytes, 12);
  record.writeUInt32LE(centralOffset, 16);
  record.writeUInt16LE(0, 20);
  return record;
}

async function writeChunk(stream, chunk) {
  if (!stream.write(chunk)) await once(stream, 'drain');
}

/**
 * Write `entries` (`{ name, measure, open }`) to `file` as a ZIP archive.
 *
 * `measure` is called once for digests and sizes, `open()` is called once more
 * to stream the payload for stored entries.  Streamed rather than buffered so
 * that a 367 MB runtime distribution does not have to fit in memory twice.
 */
export async function writeArchive(file, entries) {
  const sorted = [...entries].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  const stream = createWriteStream(file);
  const central = [];
  let offset = 0;
  try {
    for (const entry of sorted) {
      const header = localHeader(entry);
      await writeChunk(stream, header);
      let written = header.length;
      if (entry.stored) {
        await writeChunk(stream, entry.stored);
        written += entry.stored.length;
      } else {
        const handle = entry.open();
        try {
          const buffer = Buffer.allocUnsafe(CHUNK);
          for (;;) {
            const read = handle.readSync(buffer, 0, CHUNK, null);
            if (read <= 0) break;
            await writeChunk(stream, buffer.subarray(0, read));
            written += read;
          }
        } finally {
          handle.close();
        }
      }
      central.push(centralHeader(entry, offset));
      offset += written;
    }
    const directory = Buffer.concat(central);
    await writeChunk(stream, directory);
    await writeChunk(stream, eocd(sorted.length, directory.length, offset));
  } finally {
    stream.end();
    await once(stream, 'close');
  }
  return { entries: sorted.length, bytes: statSync(file).size };
}

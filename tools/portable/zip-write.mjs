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
//
// The zip64 limit is *enforced* rather than merely noted.  Every offset and size
// below goes out as a 32-bit field, so an archive that grows past 4 GiB would be
// silently wrong - and "silently wrong" is the one outcome a release archive
// must not have.  `writeArchive` refuses such an archive by name before it
// writes the offending field.

import { createWriteStream, openSync, readSync, closeSync, statSync } from 'node:fs';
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
 * Read a file of any size into one buffer.
 *
 * `readFileSync` refuses anything above 2 GiB (`ERR_FS_FILE_TOO_LARGE`), and the
 * full package's OCR weights are 2.15 GiB: measured, not assumed - the first
 * attempt to build the full profile died inside `measureFile` with
 * `File size (2312126640) is greater than 2 GiB`, which meant the profile the
 * task book calls 「完整包」 could be *measured* (that path streams) but never
 * *packaged*.  Filling one buffer in chunks removes the ceiling without moving
 * the compression boundary, so the bytes this writes are still a pure function
 * of the file's contents and nothing about the light package changes.
 */
function readWholeFile(path) {
  const size = statSync(path).size;
  const whole = Buffer.allocUnsafe(size);
  const descriptor = openSync(path, 'r');
  try {
    let filled = 0;
    while (filled < size) {
      const request = Math.min(CHUNK, size - filled);
      const read = readSync(descriptor, whole, filled, request, filled);
      if (read <= 0) throw new Error(`SHORT_READ ${path}: ${filled}/${size} 字节`);
      filled += read;
    }
  } finally {
    closeSync(descriptor);
  }
  return whole;
}

/**
 * Digest and checksum one buffer that may be larger than a single call allows.
 *
 * Removing the `readFileSync` ceiling exposed a second, independent one in the
 * same function: `Hash.update` accepts at most 2^31-1 bytes per call and answers
 * `RangeError: data is too long` above that, so the 2.15 GiB OCR weights failed
 * again one line later.  Both digests are defined over a byte stream, so folding
 * them over successive slices is the same number, not an approximation.
 */
const DIGEST_CHUNK = 1 << 30;

export function digestHex(buffer) {
  const hash = createHash('sha256');
  for (let at = 0; at < buffer.length; at += DIGEST_CHUNK) {
    hash.update(buffer.subarray(at, Math.min(at + DIGEST_CHUNK, buffer.length)));
  }
  return hash.digest('hex');
}

function checksum(buffer) {
  let crc = 0;
  for (let at = 0; at < buffer.length; at += DIGEST_CHUNK) {
    crc = crc32(buffer.subarray(at, Math.min(at + DIGEST_CHUNK, buffer.length)), crc);
  }
  return crc;
}

/**
 * The SHA-256 of a file, folded over successive reads.
 *
 * The third place the same ceiling showed up: `buildPortable` digested the
 * archive it had just written with `readFileSync`, so once the full package got
 * past 2 GiB the packager failed *after* producing a 2.39 GiB archive it then
 * refused to describe - the worst shape of failure, because the bytes on disk
 * look like a delivery and the exit status does not.  Nothing about a digest
 * needs the file to be resident.
 */
export function digestFile(path) {
  const hash = createHash('sha256');
  const descriptor = openSync(path, 'r');
  try {
    const buffer = Buffer.allocUnsafe(CHUNK);
    for (;;) {
      const read = readSync(descriptor, buffer, 0, CHUNK, null);
      if (read <= 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    closeSync(descriptor);
  }
  return hash.digest('hex');
}

/**
 * Read a file once, returning its digest, sizes and - for deflated entries - the
 * compressed payload.
 *
 * The two policies are implemented differently on purpose.  A deflated entry is
 * read into one buffer and compressed in one call: raw deflate is a stateful
 * stream, and a chunk-at-a-time implementation would have to compress every
 * byte *twice* (once to learn the compressed size the local header must state,
 * once to write it) - the archive would stay correct and every build would take
 * twice as long.  Measured on the largest member of the full package, one
 * compression pass over 2.15 GiB costs about 44 seconds at ratio 0.78, so the
 * second pass is worth refusing.  A stored entry is streamed and never
 * resident: there is nothing to compress, so nothing needs to be in memory.
 */
export function measureFile(path, method) {
  if (method === 'deflate') {
    const whole = readWholeFile(path);
    const stored = deflateRawSync(whole, { level: 9 });
    return {
      bytes: whole.length,
      crc: checksum(whole),
      sha256: digestHex(whole),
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
  const crc = checksum(data);
  const sha256 = digestHex(data);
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
 * Refuse, by name, an archive this format cannot describe.
 *
 * The failure this replaces is a `RangeError` raised by `writeUInt32LE` while
 * the local header for some entry is already half-written - an error message
 * that names neither the entry nor the reason, from the middle of an archive
 * that is now on disk and looks finished.
 */
const ZIP32_MAX = 0xffffffff;

function assertFits32Bits(label, value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > ZIP32_MAX) {
    throw new Error(`PORTABLE_ARCHIVE_NEEDS_ZIP64: ${label} = ${value}，`
      + `超出 ZIP 32 位字段上限 ${ZIP32_MAX}`);
  }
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
      assertFits32Bits(`「${entry.name}」的压缩后字节数`, entry.storedBytes);
      assertFits32Bits(`「${entry.name}」的原始字节数`, entry.bytes);
      assertFits32Bits(`「${entry.name}」的本地头偏移`, offset);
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
    assertFits32Bits('中央目录字节数', directory.length);
    assertFits32Bits('中央目录偏移', offset);
    await writeChunk(stream, directory);
    await writeChunk(stream, eocd(sorted.length, directory.length, offset));
  } finally {
    stream.end();
    await once(stream, 'close');
  }
  return { entries: sorted.length, bytes: statSync(file).size };
}

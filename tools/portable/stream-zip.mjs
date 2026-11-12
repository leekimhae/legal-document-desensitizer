// Bounded-memory classic ZIP writer for the complete WB08 test bundle.
// Each source is read once: hash/CRC -> raw deflate -> backpressured file writes.
// Local headers are patched only after the measured source metadata agrees.
// Failed output is retained; metadata failures never receive an EOCD record.
import { createReadStream } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createDeflateRaw } from 'node:zlib';
import { crc32 } from './zip-write.mjs';

// All-ones fields are ZIP64 sentinels, not usable classic ZIP values.
const ZIP32_SENTINEL = 0xffffffff;
const ZIP16_SENTINEL = 0xffff;
const CHUNK = 64 * 1024;
const UTF8 = 0x0800;
const FIXED_DATE = 0x21; // 1980-01-01, with time zero and fixed FAT file attribute.

function fits32(label, value) {
  if (!Number.isSafeInteger(value) || value < 0 || value >= ZIP32_SENTINEL) {
    throw Error(`ZIP_NEEDS_ZIP64: ${label} = ${value}`);
  }
}

function checkName(name) {
  if (typeof name !== 'string' || !name || Buffer.byteLength(name, 'utf8') > ZIP16_SENTINEL
      || Buffer.from(name, 'utf8').toString('utf8') !== name
      || /[\\<>:"|?*]/.test(name)
      || [...name].some((character) => character.codePointAt(0) < 32 || character.codePointAt(0) === 127)) {
    throw Error(`ZIP_NAME: unsafe or unsupported file name ${JSON.stringify(name)}`);
  }
  for (const part of name.split('/')) {
    if (!part || part === '.' || part === '..' || /[. ]$/.test(part)
        || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)) {
      throw Error(`ZIP_NAME: unsafe Windows path ${JSON.stringify(name)}`);
    }
  }
}

function prepare(entries, output) {
  if (!Array.isArray(entries)) throw Error('ZIP_INPUT: entries must be an array');
  if (entries.length >= ZIP16_SENTINEL) throw Error(`ZIP_NEEDS_ZIP64: entry count ${entries.length}`);
  const names = new Set();
  let uncompressedBytes = 0;
  const sorted = entries.map((entry) => {
    if (!entry || typeof entry !== 'object') throw Error('ZIP_INPUT: invalid entry');
    checkName(entry.name);
    // Uppercase also joins Unicode case aliases such as Greek sigma/final sigma.
    // Conservative over-rejection is preferable to two extraction destinations.
    const canonical = entry.name.toUpperCase();
    if (names.has(canonical)) throw Error(`ZIP_NAME: case insensitive duplicate ${entry.name}`);
    names.add(canonical);
    if (typeof entry.bytes !== 'number' || entry.bytes < 0 || !Number.isSafeInteger(entry.bytes)) {
      throw Error(`ZIP_METADATA: invalid byte count for ${entry.name}`);
    }
    fits32(`${entry.name} uncompressed bytes`, entry.bytes);
    uncompressedBytes += entry.bytes;
    fits32('total uncompressed bytes', uncompressedBytes);
    if (!Number.isInteger(entry.crc) || entry.crc < 0 || entry.crc > 0xffffffff
        || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
      throw Error(`ZIP_METADATA: invalid CRC or SHA-256 for ${entry.name}`);
    }
    const hasSource = typeof entry.source === 'string' && entry.source.length > 0;
    const hasData = Buffer.isBuffer(entry.data);
    if (hasSource === hasData || (entry.source !== undefined && !hasSource)
        || (entry.data !== undefined && !hasData)) {
      throw Error(`ZIP_INPUT: ${entry.name} needs exactly one source path or Buffer data`);
    }
    if (hasSource && resolve(entry.source).toLowerCase() === resolve(output).toLowerCase()) {
      throw Error(`ZIP_INPUT: output is an input source ${entry.name}`);
    }
    return { name: entry.name, source: entry.source, data: entry.data,
      bytes: entry.bytes, crc: entry.crc, sha256: entry.sha256.toLowerCase() };
  }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  // A file named "a" cannot coexist with another file "a/b" on extraction.
  for (const { name } of sorted) {
    const parts = name.toUpperCase().split('/');
    for (let length = 1; length < parts.length; length++) {
      if (names.has(parts.slice(0, length).join('/'))) throw Error(`ZIP_NAME: file/directory collision ${name}`);
    }
  }
  return { sorted, uncompressedBytes };
}

function localHeader(entry) {
  const name = Buffer.from(entry.name, 'utf8'), header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(UTF8, 6);
  header.writeUInt16LE(8, 8);
  header.writeUInt16LE(FIXED_DATE, 12);
  header.writeUInt16LE(name.length, 26);
  return { header, name };
}

function centralHeader(entry) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(UTF8, 8);
  header.writeUInt16LE(8, 10);
  header.writeUInt16LE(FIXED_DATE, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.compressedBytes, 20);
  header.writeUInt32LE(entry.bytes, 24);
  header.writeUInt16LE(Buffer.byteLength(entry.name, 'utf8'), 28);
  header.writeUInt32LE(0x20, 38);
  header.writeUInt32LE(entry.localOffset, 42);
  return header;
}

async function writeAt(file, data, position) {
  let done = 0;
  while (done < data.length) {
    const { bytesWritten } = await file.write(data, done, data.length - done, position + done);
    if (!bytesWritten) throw Error('ZIP_OUTPUT: short write');
    done += bytesWritten;
  }
}

/**
 * entries: {name, source:string OR data:Buffer, bytes, crc:uint32, sha256:hex}[]
 * All measured metadata is required and checked against the actual input bytes.
 * output uses exclusive creation (wx); failure leaves its partial bytes intact.
 * Returns entry metadata and totals, never compressed buffers or source data.
 * Reproducibility assumes the same Node/zlib version and compression level.
 */
export async function writeStreamZip({ output, entries, compressionLevel = 6 }) {
  if (typeof output !== 'string' || !output || !Number.isInteger(compressionLevel)
      || compressionLevel < 0 || compressionLevel > 9) throw Error('ZIP_INPUT: invalid output or compression level');
  const { sorted, uncompressedBytes } = prepare(entries, output);
  const file = await open(output, 'wx');
  let offset = 0, compressedBytes = 0;
  const writtenEntries = [];
  const append = async (data) => {
    fits32('archive byte length', offset + data.length);
    await writeAt(file, data, offset);
    offset += data.length;
  };
  try {
    for (const entry of sorted) {
      if (entry.source) {
        const info = await lstat(entry.source);
        if (!info.isFile() || info.isSymbolicLink()) throw Error(`ZIP_INPUT: source must be a regular file ${entry.name}`);
      }
      const localOffset = offset;
      const { header, name } = localHeader(entry);
      await append(header);
      await append(name);
      const payloadOffset = offset;
      const hash = createHash('sha256');
      let bytes = 0, crc = 0;
      const measure = new Transform({ highWaterMark: CHUNK,
        transform(chunk, encoding, callback) {
          try {
            bytes += chunk.length;
            fits32(`${entry.name} actual bytes`, bytes);
            if (bytes > entry.bytes) throw Error(`ZIP_METADATA_MISMATCH: ${entry.name} byte count exceeded ${entry.bytes}`);
            hash.update(chunk);
            crc = crc32(chunk, crc);
            callback(null, chunk);
          } catch (error) { callback(error); }
        },
      });
      const sink = new Writable({ highWaterMark: CHUNK,
        write(chunk, encoding, callback) {
          const size = offset + chunk.length - payloadOffset;
          try { fits32(`${entry.name} compressed bytes`, size); }
          catch (error) { callback(error); return; }
          append(chunk).then(() => callback(), callback);
        },
      });
      const source = entry.source ? createReadStream(entry.source, { highWaterMark: CHUNK })
        : Readable.from((function* () {
          for (let at = 0; at < entry.data.length; at += CHUNK) yield entry.data.subarray(at, at + CHUNK);
        })());
      await pipeline(source, measure, createDeflateRaw({ level: compressionLevel, chunkSize: CHUNK }), sink);
      const actualSha = hash.digest('hex');
      if (bytes !== entry.bytes || crc !== entry.crc || actualSha !== entry.sha256) {
        throw Error(`ZIP_METADATA_MISMATCH: ${entry.name}; bytes ${bytes}/${entry.bytes}, CRC ${crc}/${entry.crc}, SHA256 ${actualSha}/${entry.sha256}`);
      }
      const storedBytes = offset - payloadOffset;
      const patch = Buffer.alloc(12);
      patch.writeUInt32LE(crc, 0);
      patch.writeUInt32LE(storedBytes, 4);
      patch.writeUInt32LE(bytes, 8);
      await writeAt(file, patch, localOffset + 14);
      compressedBytes += storedBytes;
      writtenEntries.push({ name: entry.name, bytes, crc, sha256: actualSha,
        compressedBytes: storedBytes, method: 'deflate', localOffset });
    }
    const centralOffset = offset;
    for (const entry of writtenEntries) {
      await append(centralHeader(entry));
      await append(Buffer.from(entry.name, 'utf8'));
    }
    const centralBytes = offset - centralOffset;
    fits32('central directory bytes', centralBytes);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(writtenEntries.length, 8);
    end.writeUInt16LE(writtenEntries.length, 10);
    end.writeUInt32LE(centralBytes, 12);
    end.writeUInt32LE(centralOffset, 16);
    await append(end);
    await file.sync();
    return { entries: writtenEntries, entryCount: writtenEntries.length, bytes: offset,
      uncompressedBytes, compressedBytes, centralOffset, centralBytes, compressionLevel };
  } finally {
    await file.close();
  }
}

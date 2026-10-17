// This bounded diagnostic format has no archive comment or trailing data.
// Validate the exact terminal EOCD before the shared reader searches for it.
// Otherwise a forged EOCD signature inside a comment could select a different
// central directory and allocate an attacker-controlled size before limits.
export function assertSnapshotEnvelope(raw) {
  const fail = () => { throw new Error('ZIP_SNAPSHOT_ENVELOPE_UNSUPPORTED'); };
  if (!Buffer.isBuffer(raw) || raw.length < 22 || raw.length > 40 * 1024 * 1024) fail();
  const eocd = raw.length - 22;
  if (raw.readUInt32LE(eocd) !== 0x06054b50 || raw.readUInt16LE(eocd + 20) !== 0
    || raw.readUInt16LE(eocd + 4) !== 0 || raw.readUInt16LE(eocd + 6) !== 0) fail();
  const count = raw.readUInt16LE(eocd + 10);
  const start = raw.readUInt32LE(eocd + 16);
  const directoryBytes = raw.readUInt32LE(eocd + 12);
  if (count < 1 || count > 256 || raw.readUInt16LE(eocd + 8) !== count
    || directoryBytes < 46 * count || start + directoryBytes !== eocd) fail();
  return { eocd, count, start, directoryBytes };
}

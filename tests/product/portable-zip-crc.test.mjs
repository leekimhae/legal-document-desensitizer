import assert from 'node:assert/strict';
import test from 'node:test';
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, measureBuffer, measureFile } from '../../tools/portable/zip-write.mjs';

test('ZIP metadata keeps the CRC of a buffer beyond 2 GiB after small-entry warmup', () => {
  const small = Buffer.alloc(97, 17);
  for (let index = 0; index < 5000; index++) measureBuffer(small, 'store');
  const size = 0x80000001;
  const data = Buffer.alloc(size);
  data[0] = 7; data[0x80000000] = 19;
  // Fixed vectors independently computed with CPython 3.12 zlib, rather than
  // recomputing the expected value through the implementation under test.
  const expected = 1842296344;
  const measured = measureBuffer(data, 'store');
  assert.equal(measured.bytes, size);
  assert.equal(measured.crc, expected, 'large ZIP entry header must carry the real CRC');
  assert.equal(crc32(data), expected, 'ZIP payload reader must verify the entire large entry CRC');
});

test('deflated file measurement preserves CRC beyond 2 GiB after file warmup', () => {
  const root = mkdtempSync(join(tmpdir(), 'wb04a-zip-crc-'));
  try {
    const small = join(root, 'small.bin'), large = join(root, 'large.bin');
    writeFileSync(small, Buffer.alloc(97, 17));
    for (let index = 0; index < 5000; index++) measureFile(small, 'deflate');
    const size = 2312126640, stride = 4 * 1024 * 1024;
    const block = Buffer.alloc(stride), descriptor = openSync(large, 'wx');
    try {
      for (let at = 0; at < size; at += stride) {
        const length = Math.min(stride, size - at);
        block.fill(0);
        if (at === 0) block[0] = 7;
        if (at + length === size) block[length - 1] = 19;
        let written = 0;
        while (written < length) written += writeSync(descriptor, block, written, length - written);
      }
    } finally { closeSync(descriptor); }
    const expected = 2940660677;
    const measured = measureFile(large, 'deflate');
    assert.equal(measured.bytes, size);
    assert.equal(measured.crc, expected, 'batch file measurement cannot emit a zero model CRC');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('CRC preserves standard bytes, continuation and empty-input seed', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.from('56789'), crc32(Buffer.from('1234'))), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0), 0x12345678), 0x12345678);
});

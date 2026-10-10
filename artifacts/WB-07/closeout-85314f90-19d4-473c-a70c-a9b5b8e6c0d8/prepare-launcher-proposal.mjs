import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const original=await readFile(join(repo,'tools/portable/portable-start.mjs'),'utf8');
const beforeImport="import { existsSync, readFileSync, statSync } from 'node:fs';";
const before="const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');";
assert.equal(original.split(beforeImport).length,2);assert.equal(original.split(before).length,2);
const after=`function sha256(path) {
  const descriptor = openSync(path, 'r');
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    for (;;) {
      const count = readSync(descriptor, buffer, 0, buffer.length, null);
      if (count === 0) break;
      hash.update(buffer.subarray(0, count));
    }
    return hash.digest('hex');
  } finally {
    closeSync(descriptor);
  }
}`;
const proposed=original.replace(beforeImport,"import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';").replace(before,after);
await writeFile(join(here,'portable-start-proposed.mjs'),proposed);
console.log('Wrote a review-only launcher proposal; repository launcher and packages were not modified.');

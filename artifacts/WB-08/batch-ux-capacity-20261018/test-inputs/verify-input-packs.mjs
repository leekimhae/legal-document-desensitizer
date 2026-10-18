import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCentralDirectory,readEntry} from '../../../../tools/portable/zip-read.mjs';

const root=fileURLToPath(new URL('../../../../',import.meta.url));
const report=JSON.parse(readFileSync(new URL('./input-packs-verification.json',import.meta.url),'utf8'));
const sha=data=>createHash('sha256').update(data).digest('hex');
let checked=0;
for(const pack of [report.basic,report.capacityImportOnly]){
 const archive=resolve(root,pack.archive);
 assert.equal(statSync(archive).size,pack.archiveBytes);
 assert.equal(sha(readFileSync(archive)),pack.archiveSha256);
 const entries=readCentralDirectory(archive);
 assert.deepEqual(entries.map(e=>e.name).sort(),['说明.txt',...pack.files.map(e=>e.path)].sort());
 let total=0;
 for(const item of pack.files){
  const entry=readEntry(archive,item.path);
  assert.equal(entry.data.length,item.bytes);
  assert.equal(sha(entry.data),item.sha256);
  total+=entry.data.length;checked++;
 }
 assert.equal(total,pack.materialBytes);
}
assert.equal(report.basic.fileCount,4);
assert.equal(report.capacityImportOnly.fileCount,33);
assert.equal(report.capacityImportOnly.materialBytes,1107296256);
assert.ok(report.capacityImportOnly.files.every(item=>item.bytes===33554432));
const result={status:'passed',archives:2,materials:checked,capacityBytes:1107296256,
 independentZipReader:true,crcSizeAndShaVerified:true,tRetest:'NOT_RUN'};
writeFileSync(new URL('./independent-verification.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));

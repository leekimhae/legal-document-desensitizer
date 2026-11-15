import assert from 'node:assert/strict';
import {openSync,closeSync,readSync} from 'node:fs';
import {inflateRawSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {readCentralDirectory} from '../portable/zip-read.mjs';
import {crc32} from '../portable/zip-write.mjs';

// Index once; reopening the central directory per 16,000 runtime members would
// reread gigabytes of metadata. Payload bounds and CRC remain independent.
export function indexedZip(path){
 const entries=readCentralDirectory(path),names=new Set();
 for(const entry of entries){
  assert.ok(entry.name&&!/[\\:]/.test(entry.name)&&[...entry.name].every(char=>char.codePointAt(0)>=32));
  assert.ok(entry.name.split('/').every(part=>part&&part!=='.'&&part!=='..'));
  assert.ok(!names.has(entry.name.toLowerCase()));names.add(entry.name.toLowerCase());
 }
 const byName=new Map(entries.map(e=>[e.name,e])),fd=openSync(path,'r');
 const range=(offset,size)=>{const data=Buffer.allocUnsafe(size);assert.equal(readSync(fd,data,0,size,offset),size,'Truncated ZIP');return data;};
 return {entries,close:()=>closeSync(fd),read(name){
  const entry=byName.get(name);assert.ok(entry,'ZIP entry missing: '+name);
  assert.ok(entry.bytes<=512*1024**2&&entry.compressedBytes<=512*1024**2,'ZIP member budget');
  assert.ok(entry.method===0||entry.method===8);
  const header=range(entry.localOffset,30);assert.equal(header.readUInt32LE(0),0x04034b50);
  const nameBytes=header.readUInt16LE(26),extraBytes=header.readUInt16LE(28);
  assert.equal(range(entry.localOffset+30,nameBytes).toString('utf8'),entry.name);
  const raw=range(entry.localOffset+30+nameBytes+extraBytes,entry.compressedBytes);
  const data=entry.method===8?inflateRawSync(raw,{maxOutputLength:Math.max(1,entry.bytes)}):raw;
  assert.equal(data.length,entry.bytes);assert.equal(crc32(data,0),entry.crc);
  return {data,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
 }};
}

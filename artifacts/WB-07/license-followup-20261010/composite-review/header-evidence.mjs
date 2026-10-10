import fs from 'node:fs';
import path from 'node:path';
import { readEntry } from '../../../../tools/portable/zip-read.mjs';
const base=path.resolve('artifacts/WB-07/license-followup-20261010/composite-review');
const archive='releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-full-0.1.0.zip';
const wheels=JSON.parse(fs.readFileSync(path.join(base,'wheel-comparison.json')));
const rows=[];
for(const w of wheels)for(const member of ['pypdfium2/__init__.py','pypdfium2_raw/bindings.py']){
 const official=readEntry(path.join(base,w.localFile),member);
 const prefix=w.version==='5.10.1'?'.runtime/mineru-3.4.5-cpu/packages/':'.runtime/markitdown-0.1.7/';
 const actual=readEntry(archive,'法律文书脱敏助手-便携版/'+prefix+member);
 if(!actual.crcAgrees||!actual.sizeAgrees||actual.sha256!==official.sha256)throw new Error('Header source member mismatch '+member);
 const localFile='actual/'+prefix+member;fs.mkdirSync(path.dirname(path.join(base,localFile)),{recursive:true});fs.writeFileSync(path.join(base,localFile),actual.data);
 rows.push({version:w.version,member,sourceUrl:w.sourceUrl,sourceWheel:w.localFile,localFile,bytes:actual.bytes,sha256:actual.sha256,officialSha256:official.sha256,agrees:true,firstLines:actual.data.toString('utf8').split(/\r?\n/).slice(0,10)});
}
fs.writeFileSync(path.join(base,'header-evidence.json'),JSON.stringify(rows,null,2)+'\n');
console.log(JSON.stringify(rows.map(r=>({version:r.version,member:r.member,sha256:r.sha256,firstLines:r.firstLines.slice(0,6)})),null,2));

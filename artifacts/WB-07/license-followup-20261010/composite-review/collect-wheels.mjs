import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readCentralDirectory, readEntry } from '../../../../tools/portable/zip-read.mjs';
const base=path.resolve('artifacts/WB-07/license-followup-20261010/composite-review');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const write=(file,data)=>{const f=path.join(base,file);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,data);return file;};
const actual=JSON.parse(fs.readFileSync(path.join(base,'actual-evidence.json')));
const result=[];
for(const version of ['5.10.1','5.13.0']){
  const pypi=JSON.parse(fs.readFileSync(path.join(base,`upstream/pypdfium2-${version}/pypi.json`)));
  const record=pypi.urls.find(u=>u.filename.endsWith('win_amd64.whl'));
  const response=await fetch(record.url);if(!response.ok)throw new Error(response.status+' '+record.url);
  const data=Buffer.from(await response.arrayBuffer());
  if(sha(data)!==record.digests.sha256||data.length!==record.size)throw new Error('PyPI digest or size mismatch');
  const file=write(`upstream/pypdfium2-${version}/${record.filename}`,data);
  const entries=readCentralDirectory(path.join(base,file)).filter(e=>/\/licenses\/|\/METADATA$|\/version\.json$|\/pdfium\.dll$/.test(e.name)).map(e=>{
    const r=readEntry(path.join(base,file),e.name);if(!r.crcAgrees||!r.sizeAgrees)throw new Error('wheel member integrity');
    const actualEntry=actual.entries.find(a=>a.archiveMember.includes(`pypdfium2-${version}.dist-info/`)&&a.archiveMember.endsWith('/'+e.name.split('/').slice(1).join('/')))||actual.entries.find(a=>a.archiveMember.includes(version==='5.10.1'?'.runtime/mineru':'.runtime/markitdown')&&a.archiveMember.endsWith('/'+e.name));
    return {wheelMember:e.name,bytes:r.bytes,sha256:r.sha256,actualMember:actualEntry?.archiveMember??null,actualSha256:actualEntry?.sha256??null,agreesWithActual:actualEntry?actualEntry.sha256===r.sha256:null};
  });
  result.push({version,sourceUrl:record.url,filename:record.filename,localFile:file,bytes:data.length,sha256:sha(data),pyPiDeclaredSha256:record.digests.sha256,pyPiDeclaredBytes:record.size,retrievedAt:new Date().toISOString(),entries});
}
write('wheel-comparison.json',JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result.map(r=>({version:r.version,bytes:r.bytes,sha256:r.sha256,members:r.entries.length,mismatches:r.entries.filter(e=>e.agreesWithActual===false),dll:r.entries.find(e=>e.wheelMember.endsWith('pdfium.dll'))})),null,2));

const sourceEvidence=[];
const urls=[
  ...['5.10.1','5.13.0'].flatMap(v=>[
    [`upstream/pypdfium2-${v}/github-tree.json`,`https://api.github.com/repos/pypdfium2-team/pypdfium2/git/trees/${v}?recursive=1`],
    [`upstream/pypdfium2-${v}/pyproject.toml`,`https://raw.githubusercontent.com/pypdfium2-team/pypdfium2/${v}/pyproject.toml`],
  ]),
  ...['7891','7999'].map(b=>[`upstream/pdfium-binaries-${b}/release.json`,`https://api.github.com/repos/bblanchon/pdfium-binaries/releases/tags/chromium%2F${b}`]),
];
for(const [file,url] of urls){
  const response=await fetch(url,{headers:{'User-Agent':'WB07-license-evidence'}});const data=Buffer.from(await response.arrayBuffer());
  sourceEvidence.push({sourceUrl:url,resolvedUrl:response.url,httpStatus:response.status,localFile:write(file,data),bytes:data.length,sha256:sha(data),retrievedAt:new Date().toISOString()});
}
write('build-source-evidence.json',JSON.stringify(sourceEvidence,null,2)+'\n');
console.log(JSON.stringify(sourceEvidence.map(e=>({file:e.localFile,httpStatus:e.httpStatus,bytes:e.bytes})),null,2));

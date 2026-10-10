import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
const base=path.resolve('artifacts/WB-07/license-followup-20261010/composite-review');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const write=(file,data)=>{const f=path.join(base,file);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,data);return file;};
const actual=JSON.parse(fs.readFileSync(path.join(base,'actual-evidence.json')));
const provenance=[];
for(const [version,build] of [['5.10.1','7891'],['5.13.0','7999']]){
 const release=JSON.parse(fs.readFileSync(path.join(base,`upstream/pdfium-binaries-${build}/release.json`)));
 const asset=release.assets.find(a=>a.name==='pdfium-win-x64.tgz');
 const response=await fetch(asset.browser_download_url);if(!response.ok)throw new Error(response.status+' '+asset.browser_download_url);
 const bytes=Buffer.from(await response.arrayBuffer());
 if(sha(bytes)!==asset.digest.replace('sha256:','')||bytes.length!==asset.size)throw new Error('release asset mismatch');
 const file=write(`upstream/pdfium-binaries-${build}/${asset.name}`,bytes);
 const tar=zlib.gunzipSync(bytes),entries=[];
 for(let offset=0;offset+512<=tar.length;){
   const header=tar.subarray(offset,offset+512);if(header.every(b=>b===0))break;
   const field=(a,n)=>header.subarray(a,a+n).toString('utf8').replace(/\0.*$/s,'');
   const name=(field(345,155)?field(345,155)+'/':'')+field(0,100);
   const size=parseInt(field(124,12).trim(),8)||0;
   const data=tar.subarray(offset+512,offset+512+size);
   if(size&&(/LICENSE|license|pdfium\.dll$|VERSION|args\.gn/.test(name))){
     const archiveTail=name==='LICENSE'?'pdfium-binaries.txt':name.split('/').pop();
     const actualEntry=actual.entries.find(a=>a.archiveMember.includes(version==='5.10.1'?'.runtime/mineru':'.runtime/markitdown')&&a.archiveMember.includes(name.endsWith('pdfium.dll')?'pypdfium2_raw/':`pypdfium2-${version}.dist-info/`)&&a.archiveMember.endsWith('/'+archiveTail));
     const localFile=write(`upstream/pdfium-binaries-${build}/selected-members/${name.replace(/^\.\//,'')}`,data);
     entries.push({name,localFile,bytes:data.length,sha256:sha(data),actualMember:actualEntry?.archiveMember??null,agreesWithActual:actualEntry?actualEntry.sha256===sha(data):null});
   }
   offset+=512+Math.ceil(size/512)*512;
 }
 provenance.push({version,build,sourceUrl:asset.browser_download_url,apiAssetDigest:asset.digest,sha256:sha(bytes),bytes:bytes.length,localFile:file,retrievedAt:new Date().toISOString(),entries});
 console.log(JSON.stringify({version,build,sha256:sha(bytes),entries:entries.map(e=>({name:e.name,agreesWithActual:e.agreesWithActual}))},null,2));
}
write('build-comparison.json',JSON.stringify(provenance,null,2)+'\n');
const sources=[];
for(const version of ['5.10.1','5.13.0'])for(const src of ['setupsrc/base.py','setupsrc/emplace.py','setup.py','MANIFEST.in']){
 const url=`https://raw.githubusercontent.com/pypdfium2-team/pypdfium2/${version}/${src}`;
 const r=await fetch(url);const b=Buffer.from(await r.arrayBuffer());
 sources.push({sourceUrl:url,httpStatus:r.status,localFile:write(`upstream/pypdfium2-${version}/${src}`,b),bytes:b.length,sha256:sha(b)});
}
write('setup-source-evidence.json',JSON.stringify(sources,null,2)+'\n');
console.log(JSON.stringify(sources.map(s=>({file:s.localFile,status:s.httpStatus})),null,2));

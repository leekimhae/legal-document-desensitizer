import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep,posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha} from './attachment-contract.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..'),rel='artifacts/WB-07/upstream-resolution-20261010';
export function expandSources(rows,repo) {
const originals=[];
assert.equal(rows.length,7);
for(const row of rows)for(const build of row.pdfiumBuilds) {
  const sourceFile=relative(repo,row.sourceFile).split(sep).join('/');
  assert.equal(sourceFile,rel+'/pdfium/'+row.relativeFile);
  const kind=row.relativeFile.startsWith('libcxx/')?'libcxx':'compiler-rt';
  const basename=kind==='libcxx'?posix.basename(row.relativeFile):posix.basename(row.upstreamSourceFile);
  originals.push({componentId:build==='7891'?'py-pypdfium2-5.10.1':'py-pypdfium2-5.13.0',build,kind,basename,
    path:`licenses/附加原文/pdfium-${build}-llvm/${kind}/${basename}`,sourceFile,bytes:row.bytes,sha256:row.sha256,
    revision:row.fixedRevision,sourceUrl:row.originalUrl,actualDllSha256:row.dllBindings[build],
    sourceTransform:row.sourceTransform,upstreamSourceFile:row.upstreamSourceFile,applicableScope:row.applicableScope,unknownScope:row.unknownScope,purpose:row.purpose});
}
assert.equal(originals.length,10);
return originals;
}
if(resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)) {
const captured=await readFile(resolve(here,'pdfium/supplement-originals.json'));
const rows=JSON.parse(captured),originals=expandSources(rows,repo);
const result={task:'WB-07',sourceSupplementData:{path:rel+'/pdfium/supplement-originals.json',bytes:captured.length,sha256:sha(captured)},
  scopeReports:['cobble/report.md','cobble/provenance.json','pdfium/report.md','pdfium/provenance.json','pdfium/icu-scope/report.json'].map(path=>rel+'/'+path),originals};
assert.equal(originals.length,10);
await writeFile(resolve(here,'attachment-originals.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({sourceRows:rows.length,destinationRows:originals.length}));
}

import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const [rootArgument,mode]=process.argv.slice(2);
assert.ok(rootArgument && path.isAbsolute(rootArgument),'Pass an absolute repository directory.');
assert.ok(mode===undefined || mode==='--apply','Only optional --apply is accepted.');
const root=fs.realpathSync(rootArgument),apply=mode==='--apply';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fixtures=[
  {path:'references/release-licenses/sympy/1.14.0/LICENSE',bytes:7885,sha256:'07a5e9819f727b4986ad2829c7a29a6320d42575f720eb24d71b7fef573a0286'},
  {path:'references/release-licenses/sympy/1.14.0/LICENSE-latex.txt',bytes:1075,sha256:'007bc30a58fa40a996e772047120de4eaf31f5110e4f9c3b5f93fcdfbe2eaca1'},
];
const prepared=fixtures.map(f=>{
  const file=path.join(root,f.path),relative=path.relative(root,fs.realpathSync(file));
  assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative),'Fixture escaped the repository.');
  assert.ok(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink(),'Fixture must be a regular file.');
  const current=fs.readFileSync(file),normalized=Buffer.from(current.toString('utf8').replaceAll('\r\n','\n'),'utf8');
  assert.equal(normalized.length,f.bytes,f.path+': normalized byte count differs from pin; refusing all writes.');
  assert.equal(sha(normalized),f.sha256,f.path+': normalized bytes differ from pin; refusing all writes.');
  const blob=execFileSync('git',['show','e918e709:'+f.path],{cwd:root});
  assert.equal(blob.length,f.bytes,f.path+': Git blob size differs from pin.');
  assert.equal(sha(blob),f.sha256,f.path+': Git blob differs from pin.');
  assert.deepEqual(normalized,blob,f.path+': current content changed beyond CRLF.');
  const attributes=execFileSync('git',['--work-tree='+root,'check-attr','text','eol','--',f.path],{cwd:root,encoding:'utf8'});
  assert.ok(attributes.includes(f.path+': text: set') && attributes.includes(f.path+': eol: lf'),'Local LF attributes must be present before restoration.');
  return {...f,file,blob,attributes,beforeBytes:current.length,beforeSha256:sha(current)};
});
// Both explicit paths pass all guards before either file is written.
const startedAt=new Date().toISOString();
const files=prepared.map(f=>{const changed=f.beforeSha256!==f.sha256;if(apply&&changed)fs.writeFileSync(f.file,f.blob);const raw=fs.readFileSync(f.file);if(apply){assert.equal(raw.length,f.bytes);assert.equal(sha(raw),f.sha256);}return {path:f.path,beforeBytes:f.beforeBytes,beforeSha256:f.beforeSha256,afterBytes:raw.length,afterSha256:sha(raw),expectedBytes:f.bytes,expectedSha256:f.sha256,written:apply&&changed,attributes:f.attributes};});
console.log(JSON.stringify({task:'SymPy two-fixture guarded restoration',mode:apply?'apply':'preflight-only',startedAt,finishedAt:new Date().toISOString(),root,files,scope:'Exactly two pinned Git blobs; no license terms, pins, root attributes, metadata history, product files or historical receipts modified.'},null,2));

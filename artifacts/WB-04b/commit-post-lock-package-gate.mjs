import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,readdir,lstat} from 'node:fs/promises';
const git=args=>execFileSync('git',['-c','core.autocrlf=false','-c','core.longpaths=true',...args],{encoding:'utf8',windowsHide:true});
assert.equal(git(['diff','--cached','--name-only']).trim(),'');
const report=JSON.parse(await readFile('artifacts/WB-04/packaged-release-ui.json'));
assert.equal(report.runId,'81f13237-8e78-4a28-9f9a-44ec41b575e7');assert.equal(report.status,'passed');assert.equal(report.cleanup.absent,true);
const selected=['artifacts/WB-04/packaged-release-ui.json','docs/verification/WB-04b-验收.md','docs/操作日志.md','artifacts/WB-04b/commit-post-lock-package-gate.mjs','artifacts/WB-04b/post-lock-packaged-sensitive-formal.log','artifacts/WB-04b/post-lock-packaged-sensitive-formal.exit.txt','artifacts/WB-04b/post-lock-formal-source-0286b145-fdf6-43eb-84a8-62fcb3fa1837.json'];
for(const name of await readdir('artifacts/WB-04'))if(name.includes(report.runId)&&(await lstat(`artifacts/WB-04/${name}`)).isFile())selected.push(`artifacts/WB-04/${name}`);
// Only completed package artifacts and unbound closeout notes; no frozen
// product/source path or the still-running window report/log is staged.
for(const file of selected)assert.equal((await lstat(file)).isFile(),true,file);
git(['add','--',...selected]);const allowed=new Set(selected);
for(const file of git(['-c','core.quotepath=false','diff','--cached','--name-only']).trim().split(/\r?\n/))assert.ok(allowed.has(file),file);
git(['-c','core.whitespace=cr-at-eol','diff','--cached','--check','--','docs/verification/WB-04b-验收.md','docs/操作日志.md']);
process.stdout.write(git(['commit','-m','WB-04b: record current rebuilt package native UI gate']));console.log(git(['rev-parse','HEAD']).trim());

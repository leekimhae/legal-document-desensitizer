// Distinguish extra legacy document-test failures from this UI change.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const sha=b=>createHash('sha256').update(b).digest('hex');
const files=[];
for(const path of ['tests/product/project-progress-board.test.mjs','docs/项目进度看板.md','docs/项目导航.md','tools/portable/profile.mjs','tools/portable/walk.mjs']){
 const bytes=await readFile(path);
 const before=git('rev-parse',`382f2d46:${path}`),current=git('hash-object',path);assert.equal(current,before,path);
 files.push({path,baselineGitBlob:before,currentGitBlob:current,unchanged:true,worktreeBytes:bytes.length,worktreeSha256:sha(bytes),crlfCount:(bytes.toString('utf8').match(/\r\n/g)??[]).length});
}
await writeFile(new URL('unchanged-inputs.json',import.meta.url),JSON.stringify({baseline:'382f2d46',observedLegacyDocumentFailures:4,reason:'First three parse headings using exact LF while worktree markdown is CRLF; last requires old navigation link label 进度看板, current label is 进度. All three inputs unchanged in Git. No scope expansion to rebaseline historical snapshot assertions.',files},null,2)+'\n');
console.log(files);

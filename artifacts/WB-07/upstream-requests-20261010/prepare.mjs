import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {cobbleBody,pdfiumText,assertPublishable,sha} from './request-text.mjs';
import {captureInventory} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..'),prior='artifacts/WB-07/upstream-resolution-20261010';
const cobblePath=prior+'/cobble/maintainer-request-draft.md',pdfiumPath=prior+'/pdfium/upstream-materials-request-draft.md';
const cobble=await readFile(join(repo,cobblePath)),pdfium=await readFile(join(repo,pdfiumPath));
const cb=cobbleBody(cobble.toString()),pd=pdfiumText(pdfium.toString());assertPublishable(cb);assertPublishable(pd.body);
const originalReceipt=await readFile(join(repo,prior+'/final-receipt.json')),source=await captureInventory(repo),before=JSON.parse(originalReceipt);
assert.equal(Object.keys(source).length,before.sourceCount);assert.equal(sha(JSON.stringify(source)),before.inventorySha256);
const head=spawnSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(head.status,0);
const requests=[{id:'cobble',action:'comment',repository:'mwilliamson/python-cobble',issueNumber:3,destination:'https://github.com/mwilliamson/python-cobble/issues/3',bodyFile:'cobble-body.md',bodyBytes:Buffer.byteLength(cb),bodySha256:sha(Buffer.from(cb)),approvedDraft:{path:cobblePath,bytes:cobble.length,sha256:sha(cobble)}},
  {id:'pdfium',action:'create-issue',repository:'bblanchon/pdfium-binaries',destination:'https://github.com/bblanchon/pdfium-binaries/issues',title:pd.title,bodyFile:'pdfium-body.md',bodyBytes:Buffer.byteLength(pd.body),bodySha256:sha(Buffer.from(pd.body)),approvedDraft:{path:pdfiumPath,bytes:pdfium.length,sha256:sha(pdfium)}}];
const preflight={task:'WB-07',phase:'authorized-upstream-requests',at:new Date().toISOString(),head:head.stdout.trim(),sourceCount:Object.keys(source).length,inventorySha256:sha(JSON.stringify(source)),priorReceipt:{path:prior+'/final-receipt.json',bytes:originalReceipt.length,sha256:sha(originalReceipt)},
  authorization:{question:'是否授权发送已准备的两份材料请求：在 cobble 官方 issue #3 补充许可确认请求，并向 PDFium 构建仓库提交构建许可材料请求？',answer:'授权发送两份草稿',source:'direct-user-reply'},requests,
  postingStatus:'awaiting-github-sign-in',browserObserved:{url:'https://github.com/login?return_to=https://github.com/mwilliamson/python-cobble/issues/3',state:'signed-out; Sign in to comment visible; login page handed off to user'},postedCount:0,
  closed:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,powerLossTested:false,advanceToWb08:false};
for(const [path,bytes]of [['cobble-body.md',cb],['pdfium-body.md',pd.body],['preflight.json',JSON.stringify(preflight,null,2)+'\n']])await writeFile(join(here,path),bytes,{flag:'wx'});
console.log(JSON.stringify({status:preflight.postingStatus,requests:requests.map(row=>({id:row.id,bytes:row.bodyBytes,sha256:row.bodySha256})),postedCount:0,sourceCount:preflight.sourceCount}));

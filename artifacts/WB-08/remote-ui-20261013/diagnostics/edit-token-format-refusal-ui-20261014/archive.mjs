import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-4555bc7f-84af-493b-973c-1be4d1693b8b.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'edit-format-refusal.png');assert.ok(!existsSync(output));
assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'observed-edit-request-refusal-with-unbracketed-token-input',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'edit-format-refusal.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 selectedReview:{materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',contextLabel:'办公用品采购/2026年9月1日',suggestedToken:'【企业1】',decisionState:'keep',operationText:'指定代称',tokenInputText:'企业99',actorInputText:'WB08-验收员'},
 error:{code:'INVALID_REQUEST',message:'工作区请求格式不符合约定。'},groupUi:{entityCount:1,conflictCount:0,completed:true},
 tokenFormat:{visibleInputMissingBrackets:true,sourceSchemaAcceptsVisibleInput:false,correctInput:'【企业99】',sourceSchemaAcceptsCorrectInput:true},
 inputFormatConsistentWithRequestRefusal:true,failureUiKeepsPreviousSnapshot:true,freshDecisionReadAfterRefusalVerified:false,exactRequestPayloadVerified:false,rawNoAppendVerified:false,rawDecisionJournalVerified:false,
 workspaceIdentityInThisImageVerified:false,editAcceptedUi:false,correctedInputRetested:false,restoreConfirmExecuted:false,productFailureConfirmed:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'replace-token-input-with-full-bracketed-value-once-and-stop-if-not-edit'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt.asset));

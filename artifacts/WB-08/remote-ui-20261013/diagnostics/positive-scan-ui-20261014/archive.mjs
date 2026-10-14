import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-4068dfd2-4cb6-4076-b078-a648a37c7e4e.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'scan-result.png');assert.ok(!existsSync(output));
assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'received-four-material-two-suggestion-scan-ui',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'scan-result.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 selectedCategoryCount:12,saveButtonGrey:true,runButtonBlue:true,uiStateText:'当前识别：4 份材料，2 处建议。',uiReceiptDisplayedAsCurrent:true,materialCount:4,suggestionCount:2,
 rows:[{materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',suggestedToken:'【企业1】',evidenceText:'已校验'},
 {materialId:'16d40107-4aa5-44fd-ba5c-988df688537c',categoryId:'organization',text:'星河公司',suggestedToken:'【企业2】',evidenceText:'已校验'}],
 guidedWorkspaceId:'6c0b6283-3d31-4ec1-addc-cdc81b1176fc',workspaceIdentityVisibleInThisImage:false,
 saveSequenceIndependentlyVerified:false,rawPolicyScanReceiptReceived:false,materialIdToOriginalFileBound:false,newRawRouteSourceJobBodyVerified:false,
 fixedScanOracleContainsTwoMatchingNames:true,oracleDoesNotBindNewMaterialOrJob:true,allTwelveCategoriesTested:false,
 lawyerConfirmed:false,crossFileResolutionCovered:false,groupReceiptVerified:false,assistantDirectTargetControl:false,
 unsavedDefaultPolicyPathAccepted:false,globalCleanupVerified:false,functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,
 formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));

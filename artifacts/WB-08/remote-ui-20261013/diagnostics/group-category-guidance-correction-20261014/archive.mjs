import assert from 'node:assert/strict';
import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
const sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-b4704590-74ab-49a3-b41e-f23f5156d54e.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'name-only-menu.png');
assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'correct-operator-guidance-after-expanded-name-only-group-category-menu',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'name-only-menu.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 menu:{expanded:true,selected:'name',visibleOptions:['name'],organizationOptionVisible:false},
 groupUi:{entityCount:1,conflictCount:0,completed:true,rebindButtonDisabled:true},
 sourceContract:{manuallyEditableCategoryIds:['name'],organizationIdentityCategory:true,organizationAnchorCategory:false},
 guidanceCorrection:{priorDirectory:'../positive-group-ui-20261014',priorOrganizationSelectionInstructionWrong:true,cause:'filter logic reviewed without checking the option constant',supersedesPriorNextStep:true},
 productDropdownDefectConfirmed:false,categorySwitchWorkaroundNeeded:false,rawGroupReceiptVerified:false,itemDecisionWriteVerified:false,
 workspaceIdentityInThisImageVerified:false,upperReviewErrorClearedVerified:false,crossFileResolutionCovered:false,assistantDirectTargetControl:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'leave-name-category-and-confirm-current-procurement-mention-once-with-test-actor'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt.asset));

import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..');
const read=p=>readFileSync(resolve(dir,p)),receipt=JSON.parse(read('receipt.json'));
test('expanded menu screenshot retains bytes hash and original dimensions',()=>{
 const raw=read('name-only-menu.png');assert.equal(raw.length,264949);
 assert.equal(createHash('sha256').update(raw).digest('hex'),'9b498eb7b6f36c099120f24e12a2ebc80e4d87b1049a9cdb68eb24cae85b668f');
 assert.equal(raw.readUInt32BE(16),1837);assert.equal(raw.readUInt32BE(20),718);assert.equal(receipt.sourceAndCopyByteEqual,true);
 assert.deepEqual(receipt.menu.visibleOptions,['name']);assert.equal(receipt.menu.organizationOptionVisible,false);
});
test('current category contract forbids the previously suggested organization menu choice',async()=>{
 const contract=await import(pathToFileURL(resolve(root,'desktop/shared/sensitive-contract.ts')).href);
 assert.deepEqual([...contract.SENSITIVE_AMBIGUOUS_CATEGORY_IDS],['name']);
 assert.ok(contract.SENSITIVE_IDENTITY_CATEGORY_IDS.includes('organization'));
 assert.equal(contract.SENSITIVE_ANCHOR_CATEGORY_IDS.includes('organization'),false);
 const ui=readFileSync(resolve(root,'desktop/renderer/src/CaseReviewActionsPanel.tsx'),'utf8');assert.ok(ui.includes('SENSITIVE_AMBIGUOUS_CATEGORY_IDS.map'));
 assert.equal(receipt.guidanceCorrection.priorOrganizationSelectionInstructionWrong,true);
});
test('guide correction preserves historical grouping observation and false acceptance gates',()=>{
 const observed=JSON.parse(read('../../observed-run.json'));assert.equal(observed.positiveGroupUiObservation.completedUi,true);
 assert.equal(observed.groupCategoryGuidanceCorrection.priorOrganizationSelectionInstructionWrong,true);
 for(const flag of Object.values(observed.gates))assert.equal(flag,false);
 for(const flag of ['productDropdownDefectConfirmed','categorySwitchWorkaroundNeeded','rawGroupReceiptVerified','itemDecisionWriteVerified','workspaceIdentityInThisImageVerified','upperReviewErrorClearedVerified','crossFileResolutionCovered','assistantDirectTargetControl','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
});
test('corrected next step leaves the menu and writes only the current item with a test actor',()=>{
 const guide=read('next-step.md').toString();for(const text of ['保持工作台与name选择','WB08-验收员','确认并写入这处决定','一次','不继续第二处'])assert.ok(guide.includes(text));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('类别指导纠正：菜单只提供name')&&docs.includes('先前切organization指引有误'));
});

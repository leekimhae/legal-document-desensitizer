import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import * as actualMain from './main.mjs';
import {SOURCE,REQUIRED_CONTROLS} from './prepare-scene.mjs';
const C=dirname(fileURLToPath(import.meta.url)),sha=name=>createHash('sha256').update(readFileSync(join(C,name))).digest('hex');
test('the actual C02 main module is exactly the independently reviewed after bytes',()=>{
 assert.equal(C.replaceAll('\\','/'),'E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件/artifacts/WB-08/RG64-20261024/batch-observation-01/control-02');
 assert.equal(sha('main.mjs'),'fa9040bf4895b5c3561bd556bf89e48148b5c680ddc857144483c4908c8dbf70');assert.equal(sha('dialog-interface.mjs'),'98536a71ccc28d91a538f5c7aa3987728b68ac350726c2f67ba0b19debc0fd5e');assert.equal(typeof actualMain.assembleUiReceipt,'function');
});
test('actual C02 preparation is canonical and requires all ten runtime controls',()=>{
 assert.equal(sha('prepare-scene.mjs'),'3ed1cf90b4d84cbd5f511bef85b35943ef5ecd36555b29d66fad602e6e74ca0f');assert.equal(SOURCE,'E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件');assert.equal(REQUIRED_CONTROLS.length,10);assert.equal(REQUIRED_CONTROLS.filter(x=>x==='dialog-interface.mjs').length,1);
});
test('static-only integration publishes no executable configuration or UI marker',()=>{
 assert.equal(existsSync(join(C,'config.actual.json')),false);assert.equal(existsSync('E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件/.task-work/WB08-BATCH-OBS-02/batch-attempt.json'),false);assert.equal(process.versions.electron,undefined);
});
test('the evaluator and single-click UI driver retain their original exact bytes',()=>{
 assert.equal(sha('evaluate.mjs'),'c60f212855ebec7db7ec1c7b8a388d1d8834b52e090b4a5f698efa8ea47576b0');assert.equal(sha('ui-flow.mjs'),'b33ea4b5d8608970da1782b5b874ec6db58bedb31486dfa6c29ab68d7a60a81f');
});

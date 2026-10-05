import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { replyBudgetMs,phaseBudgetMs } from '../../tools/acceptance/release-sensitive-budget.mjs';
import { releaseWindowBudgetMs } from '../../desktop/electron/release-ipc-acceptance-budget.ts';
test('signature waits cover the existing measured planning chain plus bounded native calculation and cleanup',()=>{
  assert.ok(replyBudgetMs('release.sign')>=releaseWindowBudgetMs.planReady+240000);
  assert.ok(replyBudgetMs('recovery.run')>=600000+60000+120000);
  assert.ok(replyBudgetMs('audit.verify')>=60000+60000+120000);
  assert.ok(phaseBudgetMs('actions')>replyBudgetMs('release.sign')+replyBudgetMs('recovery.run')+2*replyBudgetMs('audit.read'));
  assert.throws(()=>replyBudgetMs('unknown'));
});
test('both real-control drivers use the action budget and Windows imports use a file URL',async()=>{
  const window=await readFile('desktop/electron/release-sign-recovery-acceptance.ts','utf8');
  const packaged=await readFile('tools/portable/journey/release-ui-main.mjs','utf8');
  assert.ok(window.includes('pathToFileURL(join(repo,'));
  for(const source of [window,packaged])assert.ok(source.includes('replyBudgetMs(action)'));
});

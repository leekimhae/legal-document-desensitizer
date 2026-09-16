import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
test('T02.5 real process crash and Electron recovery evidence matches the current sources',async()=>{
  const evidence=JSON.parse(await readFile('artifacts/T02.5/recovery-window.json'));
  assert.equal(evidence.task,'T02.5');assert.equal(evidence.status,'passed');
  assert.deepEqual(evidence.checks,{startupRecoversBeforeRequests:true,keyboardReopenRestoresCommittedMaterial:true,uncommittedBatchRemoved:true,noHalfPublication:true,corruptionBlocksProcessing:true,noPrivateErrorData:true});
  for(const file of ['desktop/native/PathBroker.cs','desktop/electron/workspace/recovery-io.ts','desktop/electron/import/import-recovery.ts','desktop/electron/paths/path-recovery.ts','tests/product/crash-recovery.test.mjs'])assert.ok(evidence.sourceSha256[file]);
  for(const [file,hash] of Object.entries(evidence.sourceSha256))assert.equal(createHash('sha256').update((await readFile(file,'utf8')).replace(/\r\n/g,'\n')).digest('hex'),hash,`${file}: stale recovery evidence`);
  assert.equal(evidence.screenshots.length,2);
  for(const shot of evidence.screenshots) {
    const png=await readFile('artifacts/T02.5/'+shot.file);assert.equal(createHash('sha256').update(png).digest('hex'),shot.sha256);
    assert.equal(png.readUInt32BE(16),shot.width);assert.equal(png.readUInt32BE(20),shot.height);
  }
});

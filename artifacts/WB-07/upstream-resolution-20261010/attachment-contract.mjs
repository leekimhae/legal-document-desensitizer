import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {posix} from 'node:path';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const blocked = Object.freeze({closed:false, formalAcceptance:false, distributionAllowed:false, productionReady:false, powerLossTested:false, advanceToWb08:false});

export function assertBlocked(record) {
  for (const [key,value] of Object.entries(blocked)) assert.equal(record[key],value,key);
}

export function validateOriginals(rows,buildBindings) {
  assert.ok(Array.isArray(rows) && rows.length>0,'no supplemental originals');
  const destinations=new Set();
  for (const row of rows) {
    const binding=buildBindings[row.build];
    assert.ok(binding,'unexpected build');
    assert.equal(row.componentId,binding.componentId,'wrong component/version');
    assert.equal(row.actualDllSha256,binding.actualDllSha256,'wrong DLL binding');
    assert.match(row.revision,/^[a-f0-9]{40}$/,'unfrozen revision');
    assert.ok(row.bytes>0 && Number.isSafeInteger(row.bytes),'invalid length');
    assert.match(row.sha256,/^[a-f0-9]{64}$/,'invalid digest');
    const url=new URL(row.sourceUrl);
    assert.equal(url.protocol,'https:');
    assert.ok(['raw.githubusercontent.com','chromium.googlesource.com'].includes(url.hostname),'unexpected primary source');
    assert.ok(url.pathname.includes(row.revision),'source URL does not bind revision');
    for (const path of [row.path,row.sourceFile]) {
      assert.equal(posix.normalize(path),path,'noncanonical path');
      assert.ok(!path.startsWith('/') && !path.includes('..') && !path.includes('\\'),'unsafe relative path');
    }
    assert.ok(row.path.startsWith('licenses/附加原文/'),'wrong destination');
    assert.ok(row.sourceFile.startsWith('artifacts/WB-07/upstream-resolution-20261010/pdfium/'),'source outside this evidence');
    assert.ok(!destinations.has(row.path),'duplicate destination');
    destinations.add(row.path);
  }
}

export function validateOriginalBytes(row,bytes) {
  assert.equal(bytes.length,row.bytes,row.path+' length');
  assert.equal(sha(bytes),row.sha256,row.path+' digest');
}

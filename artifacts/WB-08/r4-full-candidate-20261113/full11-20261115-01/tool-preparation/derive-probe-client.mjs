// Host-only text derivation. It never launches Electron, contacts a VM or runs IPC.
import assert from 'node:assert/strict';
import {readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const previousA2=String.raw`    expire: () => run('A2', async () => {
      const t = await target(), before = await current(t), g = await grant(t, 1);
      if (g.releaseId !== before.releaseId || g.manifestSha256 !== before.manifestSha256) fail('PUBLICATION_CHANGED_DURING_ISSUE');
      const start = d.clock.mono(); await d.sleep(25);
      const elapsedMs = d.clock.mono() - start;
      if (elapsedMs < 1) fail('CLOCK_DID_NOT_ADVANCE');
      const after = await current(t);
      if (d.scope() !== t.scope || before.releaseId !== after.releaseId || before.manifestSha256 !== after.manifestSha256) fail('EXPIRY_PRECONDITION_CHANGED');
      const code = await deny(g, ['PATH_REVOKED', 'PATH_EXPIRED']); grants.delete(g.grantId);
      return { verdict: 'PASS', code, elapsedMs, ttlMs: 1, preExpiryMaterialRead: false };
    }),`;

const round11A2=String.raw`    expire: () => run('A2', async () => {
      const t = await target(), before = await current(t), g = await grant(t, 300000);
      if (g.releaseId !== before.releaseId || g.manifestSha256 !== before.manifestSha256) fail('PUBLICATION_CHANGED_DURING_ISSUE');
      await readPositive(g);
      if (d.scope() !== g.scope || d.clock.mono() - g.receivedMono >= g.ttlMs) fail('INVALID_EXPIRY_PRECONDITION');
      const deadline = g.receivedMono + g.ttlMs + 2000;
      while (d.clock.mono() < deadline) {
        const waitingFrom = d.clock.mono();
        await d.sleep(Math.max(1, deadline - waitingFrom));
        if (d.clock.mono() <= waitingFrom) fail('CLOCK_DID_NOT_ADVANCE');
      }
      const elapsedMs = d.clock.mono() - g.receivedMono;
      const active = await target(), after = await current(active);
      if (active.workspaceId !== g.workspaceId || active.materialId !== g.materialId || active.scope !== g.scope
          || d.scope() !== g.scope || before.releaseId !== after.releaseId || before.manifestSha256 !== after.manifestSha256)
        fail('EXPIRY_PRECONDITION_CHANGED');
      const code = await deny(g, ['PATH_REVOKED', 'PATH_EXPIRED']); grants.delete(g.grantId);
      return { verdict: 'PASS', code, elapsedMs, ttlMs: g.ttlMs, preExpiryMaterialRead: true };
    }),`;

function replaceOnce(source,before,after,label){
 assert.equal(source.split(before).length-1,1,'R11_PROBE_DERIVATION_ANCHOR_'+label);
 return source.replace(before,after);
}

export function deriveProbeClient(source){
 assert.equal(typeof source,'string','R11_PROBE_SOURCE_TEXT_REQUIRED');
 let output=source.replace(/\r\n/g,'\n');
 output=replaceOnce(output,previousA2,round11A2,'A2');
 output=replaceOnce(output,'A2 1毫秒自然到期','A2 正常授权自然到期','LABEL');
 output=replaceOnce(output,
  'No body, password or active grant is recorded. A2 uses legal API TTL=1ms; no pre-expiry material read is claimed for A2.',
  'No body, password or active grant is recorded. R11 A2 uses normal UI TTL=300000ms, a same-grant positive read, and a monotonic TTL+2000ms natural-expiry check.',
  'NOTE');
 return output;
}

if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 assert.equal(process.argv.length,3,'USAGE_node_derive-probe-client.mjs_INPUT');
 process.stdout.write(deriveProbeClient(readFileSync(process.argv[2],'utf8')));
}

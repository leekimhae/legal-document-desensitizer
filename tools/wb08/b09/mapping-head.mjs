// Read-only activation contract: verify the complete frozen mapping head chain,
// never choose an arbitrary surviving object or fall back to the v1 mapping path.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { formatBytes, recordBytes, ACTIVATION_MAX_CHAIN } from '../../../desktop/shared/activation-contract.ts';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function mappingHeadFacts(value, workspaceId, caseRoot) {
  const need=ok=>{if(!ok)throw new Error('B09_MAPPING_ACTIVATION');};
  try {
    need(value && Object.keys(value).sort().join('|')==='format|records');
    const format=value.format, anchor=formatBytes(format);
    need(format.rootRole==='case' && format.workspaceId===workspaceId && Array.isArray(value.records) && value.records.length>0 && value.records.length<=ACTIVATION_MAX_CHAIN);
    let predecessor=sha(`WB05-GENESIS\n${sha(anchor)}\nmapping`),head,bytes;
    for(const [i,record] of value.records.entries()) {
      bytes=recordBytes(record);
      need(record.workspaceId===workspaceId && record.epochId===format.epochId && record.resourceKey==='mapping' && record.sequence===i+1 &&
        record.predecessorDigest===predecessor && record.object.kind==='container' && record.object.containerAction==='vault.seal');
      head=record;predecessor=sha(bytes);
    }
    const root=path.win32.join(caseRoot,'04_审计与恢复','state-v2','mapping');
    return {
      mapping:{path:path.win32.join(root,'objects',head.object.generationId,'container.json'),bytes:head.object.bytes,sha256:head.object.sha256},
      'mapping-format':{path:path.win32.join(caseRoot,'storage-format.v2.json'),bytes:anchor.length,sha256:sha(anchor)},
      'mapping-activation':{path:path.win32.join(root,'successors','next-'+head.predecessorDigest+'.json'),bytes:bytes.length,sha256:predecessor},
    };
  } catch { throw new Error('B09_MAPPING_ACTIVATION'); }
}

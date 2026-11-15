import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
export function decodeDecisionCapture(capture, proof) {
  if (!proof || proof.status !== 'PASS' || proof.materials?.length !== 6) throw Error('CURRENT_STEP01_PROOF_REQUIRED');
  const expectedWorkspace=proof.workspace.workspaceId;
  const linMaterial=proof.materials.filter(m=>m.name==='01-同名甲-合成.txt');
  if(linMaterial.length!==1)throw Error('CURRENT_TXT01_NOT_UNIQUE');
  const linRow=linMaterial[0].materialId+'#'+linMaterial[0].materialId+':27';
  const failures = [];
  const records = [];
  const headers = [];
  const ledger = [];
  if (capture.workspaceId !== expectedWorkspace) failures.push('WRONG_WORKSPACE');
  if (!capture.complete || capture.errors?.length) failures.push('CAPTURE_INCOMPLETE');
  for (const source of capture.sources) {
    const bytes = Buffer.from(source.base64, 'base64');
    if (bytes.length !== source.bytes || sha(bytes) !== source.sha256 || source.stable !== true)
      failures.push(`SOURCE_INTEGRITY:${source.path.split('\\').pop()}`);
    if (!source.path.startsWith(capture.caseRoot + '\\')) failures.push('SOURCE_OUTSIDE_CASE');
    const recordName = source.path.split('\\').pop();
    if (/^decision(?:-v2)?-header\.json$/u.test(recordName))
      headers.push({ source: recordName, ...JSON.parse(bytes.toString('utf8')) });
    const match = /^decision(?:-v2)?-(\d{6})-([a-f0-9]{16})\.json$/u.exec(recordName);
    if (match) {
      const record = JSON.parse(bytes.toString('utf8'));
      if (record.seq !== Number(match[1]) || !record.digest.startsWith(match[2])) failures.push(`RECORD_NAME:${recordName}`);
      const { digest, ...unsigned } = record;
      if (sha(canonical(unsigned)) !== digest) failures.push(`RECORD_DIGEST:${record.seq}`);
      records.push({ source: recordName, ...record });
    }
    if (/\\\.idempotency(?:\.append)?\.v2\.jsonl$/u.test(source.path))
      for (const line of bytes.toString('utf8').split(/\r?\n/u).filter(Boolean)) ledger.push(JSON.parse(line));
  }
  records.sort((a, b) => a.seq - b.seq);
  const active = new Map();
  let previousDigest = null;
  for (const [index, record] of records.entries()) {
    if (record.seq !== index + 1 || record.previousDigest !== previousDigest) failures.push(`RECORD_CHAIN:${record.seq}`);
    previousDigest = record.digest;
    if (record.kind === 'revoke') {
      const target = records.find(r => r.seq === record.revokes);
      if (!target || target.seq >= record.seq || target.rowId !== record.rowId || target.kind === 'revoke')
        failures.push(`REVOKE_TARGET:${record.seq}`);
      record.revokedTarget = target ? { seq: target.seq, rowId: target.rowId, kind: target.kind, token: target.token, digest: target.digest } : null;
      if (!active.delete(record.revokes)) failures.push(`REVOKE_NOT_ACTIVE:${record.seq}`);
    } else active.set(record.seq, record);
  }
  const terminal = new Map();
  for (const record of active.values()) terminal.set(record.rowId, record);
  const lin = records.filter(record => record.rowId === linRow);
  const expected = ['confirm', 'edit', 'revoke', 'keep', 'confirm'];
  let sequenceStatus = lin.length < 5 ? 'PENDING' : 'PASS';
  if (lin.length > 5 || lin.some((record, index) => record.kind !== expected[index]
    || record.actor !== 'WB08-final-001' || (index === 1 && record.token !== '【姓名88】')
    || (index === 2 && record.revokes !== lin[1]?.seq))) sequenceStatus = 'FAIL';
  if (sequenceStatus === 'FAIL') failures.push('LIN_SEQUENCE');
  const committed = ledger.filter(row => row.state === 'committed'
    && ['review.decide', 'batch.apply', 'manual.apply', 'manual.revoke'].includes(row.action));
  return {
    integrityStatus: failures.length ? 'FAIL' : 'PASS', workspaceId: capture.workspaceId,
    headers, recordCount: records.length, linSequenceStatus: sequenceStatus,
    linSequenceObserved: lin.map(({ seq, kind, token, revokes, actor, at }) => ({ seq, kind, token, revokes, actor, at })),
    records,
    terminalDecisions: [...terminal.values()].map(({ rowId, seq, kind, token, actor }) => ({ rowId, seq, kind, token, actor })),
    committedActions: committed.map(({ action, operationId, startedAt, settledAt, seq }) => ({ action, operationId, startedAt, settledAt, ledgerSeq: seq })),
    limits: ['只重算无秘密的记录摘要与链接，不读取决策salt，不声称独立重算valueDigest。',
      '终态按撤销栈推导；实际UI快照及最终代称仍须根代理回读核对。'], failures,
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const input = path.resolve(process.argv[2] || '');
  if (!process.argv[2] || !process.argv[3]) throw Error('USAGE: node decode-decisions.mjs <raw-capture.json> <current-step01-materials.json> [output.json]');
  const inputBytes = fs.readFileSync(input);
  const capture = JSON.parse(inputBytes.toString('utf8').replace(/^\uFEFF/, ''));
  const proof=JSON.parse(fs.readFileSync(process.argv[3],'utf8').replace(/^\uFEFF/,''));
  const result = { auditUtc: new Date().toISOString(), source: path.basename(input), sourceSha256: sha(inputBytes), ...decodeDecisionCapture(capture, proof) };
  const output = process.argv[4] ? path.resolve(process.argv[4]) : path.join(path.dirname(input), `decoded-${path.basename(input)}`);
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ output, integrityStatus: result.integrityStatus, recordCount: result.recordCount,
    linSequenceStatus: result.linSequenceStatus, linSequenceObserved: result.linSequenceObserved, failures: result.failures }));
  if (result.integrityStatus === 'FAIL') process.exitCode = 1;
}

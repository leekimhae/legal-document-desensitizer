import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { CASE_CONTAINER_MAX_BYTES, CASE_LEDGER_MAX_BYTES, CASE_LEDGER_MAX_LINE_BYTES } from '../../desktop/shared/case-storage-limits.ts';
import { ledgerWriteFits } from '../../desktop/electron/case/commit-store.ts';
import { V2CaseCommitStore } from '../../desktop/electron/case/generation-commit-store.ts';
import { buildContainer, canonicalJson, containerBytes } from '../../desktop/electron/case/commit-container.ts';
import { buildGenerationRow, parseGenerationLedger, serializeGenerationRow,
  settledGenerationRow } from '../../desktop/electron/case/generation-ledger.ts';
import { ACTIVATION_PROTOCOL, CASE_RESOURCE_KEYS, formatBytes } from '../../desktop/shared/activation-contract.ts';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const identity = '00000001:0000000000000001';
const anchor = 'case-root';
const check = { anchor, anchorIdentity: identity, maxBytes: 4 * 1024 * 1024 };
const path = `${anchor}/container.json`;
const chunkBytes = 1024 * 1024;

test('case storage opts into verified multi-frame native uploads and reads', async () => {
  const broker = new NativePathBroker(), chunks = [], methods = [], leaseId = randomUUID();
  const payload = Buffer.alloc(2 * chunkBytes + 17, 91), file = {
    leaseId, identity, bytes: payload.length, sha256: sha256(payload),
  };
  let corrupt = false;
  broker.request = async (method, target, args) => {
    methods.push(method);
    switch (method) {
      case 'begin-held-upload':
        assert.equal(target, path);
        assert.deepEqual(args, { anchor, anchorIdentity: identity, expectedBytes: file.bytes, expectedSha256: file.sha256 });
        return { leaseId };
      case 'write-held-upload': {
        assert.equal(args.leaseId, leaseId);
        assert.equal(args.offset, chunks.length * chunkBytes);
        const part = Buffer.from(args.data, 'base64');
        assert.ok(part.length <= chunkBytes);
        chunks.push(part);
        return { bytes: args.offset + part.length };
      }
      case 'finish-held-upload':
        assert.deepEqual(Buffer.concat(chunks), payload);
        return file;
      case 'open-held-file':
        assert.equal(target, path);
        assert.deepEqual(args, check);
        return { present: true, ...file };
      case 'read-held-chunk': {
        assert.equal(args.leaseId, leaseId);
        assert.ok(args.chunkBytes <= chunkBytes);
        const part = Buffer.from(payload.subarray(args.offset, args.offset + args.chunkBytes));
        if (corrupt) part[0] ^= 1;
        return { data: part.toString('base64') };
      }
      case 'release-held':
        assert.deepEqual(args, { leaseId });
        return { applied: true };
      default: throw Error('Unexpected method: ' + method);
    }
  };
  await assert.rejects(broker.createHeldFile(path, payload, { anchor, anchorIdentity: identity }), { code: 'PATH_LIMIT' });
  await assert.rejects(broker.tryReadHeldFile(path, { ...check, maxBytes: CASE_CONTAINER_MAX_BYTES + 1 }), { code: 'PATH_LIMIT' });
  assert.deepEqual(await broker.createHeldFile(path, payload, check), file);
  assert.deepEqual(await broker.tryReadHeldFile(path, check), { present: true, data: payload, file });
  assert.deepEqual(methods, ['begin-held-upload', 'write-held-upload', 'write-held-upload', 'write-held-upload',
    'finish-held-upload', 'open-held-file', 'read-held-chunk', 'read-held-chunk', 'read-held-chunk']);
  corrupt = true;
  await assert.rejects(broker.tryReadHeldFile(path, check), { code: 'PATH_CHANGED' });
  assert.equal(methods.at(-1), 'release-held');
});

test('macOS PathBroker retains small JSON envelopes and verified, bounded held chunks', () => {
  const source = readFileSync(new URL('../../desktop/native/macos/PathBroker.swift', import.meta.url), 'utf8');
  assert.match(source, /caseContainerMaxBytes = 132 \* mib/u);
  assert.match(source, /case "begin-held-upload", "write-held-upload", "finish-held-upload", "cancel-held-upload"/u);
  assert.match(source, /let part = try q\.data\(\)[^]*?part\.count <= transfer\.count - transfer\.bytes\.count/u);
  assert.match(source, /digest\(transfer\.bytes\) == transfer\.hash/u);
  assert.match(source, /identity\(leaf\.parent\.status\(\)\) == identity\(transfer\.parent\.status\(\)\)/u);
  assert.match(source, /number\("chunkBytes", 1\.\.\.mib\)[^]*?item\.verifyIdentityAndSize\(\)/u);
  assert.match(source, /let frameLimit = 2 \* mib/u);
  assert.match(source, /let publicationFrameLimit = 12 \* mib/u);
});

test('generation ledger reads mixed historical inline and current referenced receipts above one MiB', () => {
  const workspaceId = randomUUID(), epochId = randomUUID(), stamp = new Date().toISOString(), rows = [];
  for (let index = 0; index < 5; index++) {
    const resultPayload = { payload: '合成'.repeat(73_000), index };
    const operationId = randomUUID(), token = randomUUID(), requestDigest = sha256(token);
    const inputDigest = sha256('scan input'), stableDigest = sha256(canonicalJson(resultPayload));
    const container = buildContainer({ action: 'scan.run', operationId, requestDigest, inputDigest,
      preStateDigest: null, payload: resultPayload, stableDigest, resultPayload });
    const bytes = containerBytes(container), objectSha256 = sha256(bytes), objectBytes = bytes.length;
    const binding = { workspaceId, epochId, resourceKey: 'scan', predecessorDigest: sha256('previous head'),
      operationId, generationId: randomUUID(), tokenDigest: sha256(token), requestDigest, objectSha256, objectBytes };
    const pending = buildGenerationRow({ schemaVersion: 3, protocol: ACTIVATION_PROTOCOL, seq: rows.length + 1,
      token, workspaceId, action: 'scan.run', operationId, requestDigest, inputDigest, preStateDigest: null,
      preStateBytes: null, commitKind: 'replace', intendedWriteBytes: objectBytes, intendedWriteDigest: objectSha256,
      acceptedResult: {}, state: 'pending', artifactBytes: null, artifactDigest: null, resultPayload: {}, stableDigest: null,
      requestId: randomUUID(), startedAt: stamp, settledAt: null, binding, activationDigest: null });
    const committed = settledGenerationRow(pending, pending.seq + 1, { headDigest: sha256('activation'), bytes, container });
    if (index === 4) {
      assert.equal(committed.resultPayloadSha256, stableDigest);
      assert.deepEqual(committed.resultPayload, {});
      rows.push(pending, committed);
    } else {
      const { resultPayloadSha256: _reference, ...legacy } = committed;
      rows.push(pending, buildGenerationRow({ ...legacy, resultPayload }));
    }
  }
  const ledger = Buffer.from(rows.map(serializeGenerationRow).join(''));
  assert.ok(ledger.length > chunkBytes);
  assert.deepEqual(parseGenerationLedger(ledger), rows);
  assert.throws(() => parseGenerationLedger(ledger.subarray(0, -1)), { code: 'IDEMPOTENCY_LEDGER_INVALID' });
});

test('append admission reserves both rows within the per-line and cumulative budgets', () => {
  const line = '合'.repeat(100_000) + '\n';
  const bytes = Buffer.byteLength(line);
  assert.equal(ledgerWriteFits(CASE_LEDGER_MAX_BYTES - 2 * bytes, line, line), true);
  assert.equal(ledgerWriteFits(CASE_LEDGER_MAX_BYTES - 2 * bytes + 1, line, line), false);
  assert.equal(ledgerWriteFits(0, 'x'.repeat(chunkBytes + 1)), true);
  assert.equal(ledgerWriteFits(0, 'x'.repeat(CASE_LEDGER_MAX_LINE_BYTES + 1)), false);
});

test('v2 persisted large scan, grouping and decision replay after reopening and settling an activation', async () => {
  // This fixture substitutes the broker boundary only. The generation objects,
  // digests, ledger serialization, admission, activation and replay are real.
  const caseRoot = join(process.cwd(), 'virtual-case-' + randomUUID()), workspaceId = randomUUID(), epochId = randomUUID();
  const ledgerPath = join(caseRoot, '04_审计与恢复/state-v2/.idempotency.v2.jsonl');
  const format = Buffer.from(formatBytes({ schemaVersion: 2, protocol: ACTIVATION_PROTOCOL, workspaceId, epochId,
    rootRole: 'case', resourceKeys: [...CASE_RESOURCE_KEYS] }));
  const files = new Map();
  let nextId = 1;
  const insert = (path, bytes = null) => {
    assert.equal(files.has(path), false);
    const item = { identity: '00000001:' + (nextId++).toString(16).padStart(16, '0'), bytes };
    files.set(path, item);
    return item;
  };
  const root = insert(caseRoot);
  insert(join(caseRoot, 'storage-format.v2.json'), format);
  insert(ledgerPath, Buffer.alloc(0));
  const context = { caseRoot, workspaceId, case: { epochId, rootIdentity: root.identity, formatSha256: sha256(format) } };
  const reopen = () => {
    const held = new Map();
    const info = item => ({ identity: item.identity, directory: item.bytes === null, readonly: false, bytes: item.bytes?.length ?? 0 });
    const retain = item => {
      const leaseId = randomUUID();
      held.set(leaseId, item);
      return { leaseId, identity: item.identity, sha256: sha256(item.bytes), bytes: item.bytes.length };
    };
    const broker = {
      async inspect(path, check) {
        const item = files.get(path);
        assert.ok(item);
        assert.equal(item.identity, check.identity);
        return info(item);
      },
      async tryReadHeldFile(path, { maxBytes = chunkBytes }) {
        const item = files.get(path);
        if (!item) return { present: false };
        assert.ok(item.bytes.length <= maxBytes);
        return { present: true, file: retain(item), data: Buffer.from(item.bytes) };
      },
      async mkdir(path) { return info(insert(path)); },
      async createHeldFile(path, bytes, { maxBytes = chunkBytes }) {
        assert.ok(bytes.length <= maxBytes);
        return retain(insert(path, Buffer.from(bytes)));
      },
      async activateHeld(path, bytes, { leases }) {
        assert.ok(leases.every(lease => held.has(lease)));
        return retain(insert(path, Buffer.from(bytes)));
      },
      async append(path, bytes, check) {
        const item = files.get(path);
        assert.equal([...held.values()].includes(item), false);
        assert.equal(item.identity, check.identity);
        assert.equal(item.bytes.length, check.expectedBytes);
        assert.equal(sha256(item.bytes), check.expectedDigest);
        assert.ok(bytes.length <= chunkBytes);
        item.bytes = Buffer.concat([item.bytes, bytes]);
        return info(item);
      },
      async releaseHeld(id) { assert.equal(held.delete(id), true); },
      async close() { assert.equal(held.size, 0); },
    };
    return V2CaseCommitStore.attach(context, broker);
  };
  const resultByAction = Object.fromEntries(['policy.set', 'scan.run', 'resolve.run', 'resolve.decide'].map(action =>
    [action, { action, text: action === 'policy.set' ? '' : '合成案卷'.repeat(110_000) }]));
  const request = (action, resultPayload = resultByAction[action]) => ({ action, token: randomUUID(), requestId: randomUUID(),
    requestDigest: sha256(action), body: async () => ({ inputDigest: sha256('text'), stableDigest: sha256(canonicalJson(resultPayload)),
      resultPayload, payload: resultPayload }) });
  const scan = request('scan.run'), resolve = request('resolve.run'), decide = request('resolve.decide');
  const store = await reopen();
  for (const operation of [request('policy.set'), scan, resolve]) assert.equal((await store.commit(operation)).kind, 'committed');
  const interrupted = await store.commit({ ...decide, checkpoint: async name => {
    if (name === 'generation:activated') throw Error('interrupted after activation');
  } });
  assert.equal(interrupted.kind, 'uncertain');
  await store.close();
  const restored = await reopen();
  const mustReplay = { body: async () => { throw Error('the original request must replay'); } };
  assert.deepEqual(await restored.commit({ ...decide, ...mustReplay }), {
    kind: 'committed', payload: resultByAction['resolve.decide'], replay: true,
  });
  await restored.beginReadSnapshot();
  assert.deepEqual((await restored.readForScope('resolve.decide')).payload, resultByAction['resolve.decide']);
  const laterScan = { ...resultByAction['scan.run'], revision: 2 };
  assert.equal((await restored.commit(request('scan.run', laterScan))).kind, 'committed');
  assert.deepEqual(await restored.commit({ ...scan, ...mustReplay }), { kind: 'committed', payload: resultByAction['scan.run'], replay: true });
  assert.deepEqual((await restored.read('scan.run')).payload, laterScan);
  const ledger = files.get(ledgerPath).bytes, rows = parseGenerationLedger(ledger);
  assert.equal(rows.length, 10);
  assert.ok(ledger.length < 64 * 1024);
  assert.ok(rows[3].artifactBytes > 2 * chunkBytes);
  await restored.close();
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { RouteRecordStore } from '../../desktop/electron/sidecar/route-record-store.ts';
import { WorkspaceError } from '../../desktop/electron/workspace/layout.ts';

function recordsWithTransactionError(error) {
  const records = new RouteRecordStore({ transaction: async () => { throw error; } });
  records.inputs = async () => [];
  return records;
}

test('route listing keeps a genuine workspace lock BUSY available for the case IPC retry', async () => {
  const original = new WorkspaceError('BUSY');
  await assert.rejects(recordsWithTransactionError(original).list('11111111-2222-4333-8444-555555555555'),
    error => error === original);
});

test('route listing does not trust a foreign error merely carrying a BUSY property', async () => {
  await assert.rejects(recordsWithTransactionError(Object.assign(new Error('foreign'), { code: 'BUSY' }))
    .list('11111111-2222-4333-8444-555555555555'), { code: 'INVALID_RESPONSE' });
});

test('route listing still refuses a genuine workspace failure other than BUSY', async () => {
  await assert.rejects(recordsWithTransactionError(new WorkspaceError('WORKSPACE_INVALID'))
    .list('11111111-2222-4333-8444-555555555555'), { code: 'INVALID_RESPONSE' });
});

test('route listing still refuses unreadable or invalid records', async () => {
  await assert.rejects(recordsWithTransactionError(new Error('unreadable record'))
    .list('11111111-2222-4333-8444-555555555555'), { code: 'INVALID_RESPONSE' });
});

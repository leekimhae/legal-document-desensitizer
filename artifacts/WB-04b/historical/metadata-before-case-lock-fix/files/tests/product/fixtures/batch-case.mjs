// The synthetic case the batch layer is measured on (T06.4).
//
// T06.3 reuses T06.2's cleared case because all four of its acts are reachable
// there.  This board needs a different case for a different reason: neither of
// its two acts may be vacuous.  A merge needs two entity ids that really are one
// person as far as the lawyer can tell - and the cleared case has none, because
// its two name entities are two different people with two different identity
// numbers, so merging them would be a false statement dressed as a measurement.
//
// So this case is built to make both acts true.  `张三` is written in two
// documents and the resolver gave each mention its own entity (one per document,
// neither anchored to the other's identity card), which is exactly the situation
// a lawyer resolves by saying "these are one person".  There is exactly one such
// pair, so the merge cannot be read as "which two of several did you mean".
// The identity card occurs in both documents, so a batch can be asked for one
// entity's every occurrence in one act, and the third document contributes the
// occurrence nobody has settled, so `pending-decision` is a real level in this
// case rather than a word the vocabulary merely knows.
//
// The documents are frozen into `batch-documents.json` beside this file for the
// same reason the decision board froze its own: the Python engine cannot read a
// JavaScript module, and the two boards must be measured on the *same* case.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8'));

export const batchSalt = 'synthetic-batch-salt-0001';
export const batchActor = '刘律师';
export const batchAt = '2026-09-12T19:00:00Z';
export const batchLater = '2026-09-12T19:05:00Z';
export const otherBatchSalt = 'synthetic-batch-salt-0002';

export const batchReceipt = () => read('./batch-case-receipt.json');
export const batchDocuments = () => read('./batch-documents.json');

// The acts, derived from the case rather than listed as row ids, so two
// languages can carry them out independently and compare the result.  Each one
// is the sentence a lawyer would say:
//
//   1. "the two 张三 are one person, and 姓名1 is what we call them"  (merge)
//   2. "accept what the engine proposed throughout the opening document"
//   3. "accept it throughout the identity card, in both files"        (one entity)
//   4. "accept it for the second telephone as well"
//   5. "the occurrence nobody placed is the third name"                (one row)
export function batchRequests(rows) {
  const byEntity = new Map();
  for (const row of rows) {
    if (row.entityId === null) continue;
    if (!byEntity.has(row.entityId)) byEntity.set(row.entityId, []);
    byEntity.get(row.entityId).push(row);
  }
  const entities = [...byEntity.entries()].map(([entityId, items]) => ({
    entityId,
    categoryId: items[0].categoryId,
    text: items[0].text,
    token: items[0].suggestedToken,
    documents: new Set(items.map((item) => item.documentId)),
  }));
  const first = entities[0];
  const twin = entities.slice(1)
    .find((other) => other.categoryId === first.categoryId && other.text === first.text);
  const requests = [{ kind: 'merge', method: 'token', axis: 'entity',
    values: [first.entityId, twin.entityId], token: first.token }];
  requests.push({ kind: 'replace', method: 'confirm', axis: 'document',
    values: [rows[0].documentId], token: null });
  const spanning = entities.find((entity) => entity.documents.size > 1);
  requests.push({ kind: 'replace', method: 'confirm', axis: 'category',
    values: [spanning.categoryId], token: null });
  const siblings = entities.filter((entity) => entity.categoryId !== first.categoryId
    && entity.categoryId !== spanning.categoryId
    && entities.filter((other) => other.categoryId === entity.categoryId).length > 1);
  requests.push({ kind: 'replace', method: 'confirm', axis: 'category',
    values: [siblings[0].categoryId], token: null });
  // The token the merged person now carries, numbered one past the entities that
  // already have one of that category - so the fifth act names a token that is
  // recognisably of the same kind without hard-coding a value the case could
  // change out from under it.
  const loose = rows.find((row) => row.entityId === null);
  const label = first.token.slice(1, -1).replace(/[0-9]+$/, '');
  const ordinal = entities.filter((entity) => entity.categoryId === loose.categoryId).length + 1;
  requests.push({ kind: 'replace', method: 'token', axis: 'row', values: [loose.rowId],
    token: `【${label}${ordinal}】` });
  return requests;
}

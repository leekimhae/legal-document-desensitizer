const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

// Release document names follow the length-delimited ID in _publish_document_id.
function publicDocumentPath(releaseId, sourceId) {
  const source = Buffer.from(sourceId), length = Buffer.alloc(4);
  length.writeUInt32BE(source.length);
  const id = createHash('sha256').update('WB04a-safe-document-v1\0').update(releaseId)
    .update(length).update(source).digest().subarray(0, 16);
  id[6] = (id[6] & 15) | 64;
  id[8] = (id[8] & 63) | 128;
  return 'documents/' + id.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/u, '$1-$2-$3-$4-$5') + '.md';
}

function verifyReviewedBytes(document, bytes) {
  const expected = Array.from(document.source.text);
  for (const row of [...document.source.occurrences].sort((a, b) => b.start - a.start)) {
    assert.ok(row.token && expected.slice(row.start, row.end).join('') === row.text);
    expected.splice(row.start, row.end - row.start, row.token);
  }
  // A failed assertion must never print either form of the document.
  assert.ok(bytes.equals(Buffer.from(expected.join(''), 'utf8')));
  return createHash('sha256').update(bytes).digest('hex');
}

module.exports = { publicDocumentPath, verifyReviewedBytes };

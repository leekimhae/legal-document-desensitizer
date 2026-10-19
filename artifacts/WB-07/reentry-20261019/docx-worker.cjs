// Disposable synthetic conversion probe. This is not a product IPC worker.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
if (!fs.existsSync(path.join(root, 'package.json'))) throw new Error('PROBE_ROOT_INVALID');
const work = path.join(root, '.task-work/wb07-reentry-20261019');
const sourceReceipt = JSON.parse(fs.readFileSync(path.join(__dirname, 'docx-probe-sources.json'), 'utf8'));
const bundle = path.join(work, 'mammoth/mammoth.browser.cjs');
const binding = sourceReceipt.sources.find(item => item.archiveMember === 'package/mammoth.browser.js');
const bytes = fs.readFileSync(bundle);
if (!binding || bytes.length !== binding.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== binding.sha256) {
  throw new Error('PROBE_BUNDLE_INTEGRITY');
}
const mammoth = require(bundle);
const chunks = [];
let size = 0;
process.stdin.on('data', chunk => {
  size += chunk.length;
  if (size > 2 * 1024 * 1024) process.exit(2);
  chunks.push(chunk);
});
process.stdin.on('end', async () => {
  try {
    const input = Buffer.concat(chunks);
    const arrayBuffer = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    const result = await mammoth.convertToHtml({ arrayBuffer }, {
      externalFileAccess: false, includeEmbeddedStyleMap: false,
    });
    if (typeof result.value !== 'string' || Buffer.byteLength(result.value) > 8 * 1024 * 1024) {
      throw new Error('OUTPUT_LIMIT');
    }
    process.stdout.write(JSON.stringify({ html: result.value, warningCount: result.messages.length }));
  } catch {
    process.stdout.write(JSON.stringify({ error: 'PROBE_DOCX_CONVERSION_FAILED' }));
    process.exitCode = 2;
  }
});

// Trusted acceptance I/O adapter. The product signing chain already owns its
// broker; isolated Python signature code receives bytes, never a disk target.
import { execFileSync } from 'node:child_process';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withCaseLock, normalizedDigest } from '../../desktop/electron/case/commit-store.ts';
import { exists } from '../../desktop/electron/workspace/recovery-io.ts';
import { classifySignatureTarget } from '../../desktop/shared/sensitive-contract.ts';
import { signatureCalculationSchema } from '../../desktop/electron/release/release-sign-engine-session.ts';
const repo = fileURLToPath(new URL('../..', import.meta.url));
const fail = code => { throw Object.assign(new Error(code), { code }); };
function checkedTarget(target) {
  if (typeof target !== 'string') fail('SENSITIVE_SIGN_TARGET_FORBIDDEN');
  const original = classifySignatureTarget(target);
  if (!original.ok) fail(original.code);
  const absolute = resolve(target);
  const result = classifySignatureTarget(absolute);
  if (!result.ok) fail(result.code);
  return { target: absolute, root: dirname(dirname(absolute)) };
}
async function boundRead(broker, target, fence) {
  if (!await exists(target)) return { bytes: null, identity: null };
  const info = await broker.inspect(target, fence);
  if (info.directory) fail('SENSITIVE_SIGN_WRITE_FAILED');
  return { identity: info.identity, bytes: await broker.read(target, { ...fence, identity: info.identity, maxBytes: 1_048_576 }) };
}
export async function writeSignatureLedger(records, target, { afterRead } = {}) {
  // Copy caller-owned inputs before any target classification or asynchronous I/O.
  const copied = JSON.parse(JSON.stringify(records));
  const path = checkedTarget(target);
  return await withCaseLock(path.root, async broker => {
    const anchor = await broker.inspect(path.root);
    const fence = { anchor: path.root, anchorIdentity: anchor.identity };
    const before = await boundRead(broker, path.target, fence);
    const raw = execFileSync(join(repo, '.runtime/python/python.exe'), ['-B', 'tools/sensitive/prepare-signature-append.py'], {
      cwd: repo, windowsHide: true, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024,
      input: JSON.stringify({ records: copied, ledgerBase64: before.bytes?.toString('base64') ?? null }),
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    const prepared = JSON.parse(raw);
    if (prepared.ok !== true) fail(prepared.code);
    if (typeof prepared.line !== 'string' || !prepared.line.endsWith('\n') ||
        Buffer.byteLength(prepared.line) > 1_048_576) fail('SENSITIVE_SIGN_INPUT_INVALID');
    const lines = prepared.line.slice(0, -1).split('\n');
    if (lines.length !== prepared.count) fail('SENSITIVE_SIGN_INPUT_INVALID');
    for (const line of lines) signatureCalculationSchema.parse({ line: `${line}\n`, record: JSON.parse(line) });
    await afterRead?.(); // Local attack tests only; the closed CLI has no hook field.
    const bytes = Buffer.from(prepared.line);
    if (before.bytes === null) await broker.writeNew(path.target, bytes, fence);
    else await broker.append(path.target, bytes, { ...fence, identity: before.identity,
      expectedBytes: before.bytes.length, expectedDigest: normalizedDigest(before.bytes) });
    return prepared.count;
  });
}
export async function readSignatureRecords(target) {
  const path = checkedTarget(target);
  return await withCaseLock(path.root, async broker => {
    const anchor = await broker.inspect(path.root);
    const result = await boundRead(broker, path.target, { anchor: path.root, anchorIdentity: anchor.identity });
    if (result.bytes === null) return [];
    if (result.bytes.length && result.bytes.at(-1) !== 10) fail('SENSITIVE_SIGN_LEDGER_TRUNCATED');
    return result.bytes.toString('utf8').split('\n').filter(Boolean).map(line =>
      signatureCalculationSchema.parse({ line: `${line}\n`, record: JSON.parse(line) }).record);
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    let text = ''; for await (const chunk of process.stdin) text += chunk;
    const request = JSON.parse(text);
    if (!['write', 'read'].includes(request.op) ||
        Object.keys(request).some(key => !['op', 'target', 'records'].includes(key))) fail('SENSITIVE_SIGN_INPUT_INVALID');
    const result = request.op === 'write' ? { count: await writeSignatureLedger(request.records, request.target) }
      : { records: await readSignatureRecords(request.target) };
    console.log(JSON.stringify({ ok: true, ...result }));
  } catch (error) {
    const code = typeof error.code === 'string' && /^(PATH_|BUSY$|SENSITIVE_SIGN_)/.test(error.code)
      ? error.code : 'SENSITIVE_SIGN_WRITE_FAILED';
    console.log(JSON.stringify({ ok: false, code }));
  }
}

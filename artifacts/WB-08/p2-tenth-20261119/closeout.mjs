import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertCloseProof, digest} from './local-tools/prepare.mjs';
import {readVerifiedResult} from './verify-result.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));

export function cleanupDisposition({summary, canUseBoundCleanup, hasCleanupReceipt}) {
  if (summary.closeStatus === 'UNKNOWN') return 'HOLD_UNPROVEN_CLOSE';
  if (!canUseBoundCleanup) return 'HOLD_BOUND_CLEANUP_UNVERIFIED';
  return hasCleanupReceipt ? 'BOUND_TASK_CLEANUP_VERIFIED' : 'BOUND_TASK_CLEANUP_READY';
}

export function verifyTaskCleanup({receipt, xmlBytes, task}) {
  assert.equal(receipt.ok, true);
  assert.equal(receipt.data.exitCode, 0);
  const xml = xmlBytes.toString('utf8');
  const registration = [...xml.matchAll(/<URI>([^<>]+)<\/URI>/gu)];
  const command = [...xml.matchAll(/<Command>([^<>]+)<\/Command>/gu)];
  const argumentsInXml = [...xml.matchAll(/<Arguments>([^<>]+)<\/Arguments>/gu)];
  assert.deepEqual(registration.map(match => match[1]), ['\\' + task.taskName]);
  assert.deepEqual(command.map(match => match[1]), [String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`]);
  assert.deepEqual(argumentsInXml.map(match => match[1]), [task.argument]);
  const principals = [...xml.matchAll(/<UserId>([^<>]+)<\/UserId>/gu)].map(match => match[1]);
  assert.equal(principals.length, 1);
  assert.ok(['S-1-5-21-2495684262-3924623351-999977332-1001', 'DESKTOP-NTBK127\\小李', '小李'].includes(principals[0]));
  assert.match(xml, /<LogonType>InteractiveToken<\/LogonType>/u);
  assert.doesNotMatch(xml, /<RunLevel>HighestAvailable<\/RunLevel>/u);
  return {taskUnregistered: true, xmlSha256: digest(xmlBytes)};
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  assert.ok([undefined, 'archive'].includes(process.argv[2]));
  const {summary, documents, attempt, received, task} = readVerifiedResult(directory);
  let canUseBoundCleanup = false;
  try {
    assertCloseProof(documents['result.json'], {recorder: documents['recorder-report.json'], close: documents['close-proof.json']});
    canUseBoundCleanup = true;
  } catch (error) {
    if (error.message !== 'P2_CLOSE_NOT_PROVEN') throw error;
  }
  const cleanupPath = path.join(attempt, 'task-cleanup.json');
  const xmlPath = path.join(received, 'task.xml');
  const hasCleanupReceipt = fs.existsSync(cleanupPath) && fs.existsSync(xmlPath);
  let cleanup = {taskUnregistered: false, xmlSha256: null};
  if (hasCleanupReceipt) {
    assert.ok(canUseBoundCleanup);
    const receipt = JSON.parse(fs.readFileSync(cleanupPath, 'utf8'));
    const transport = fs.readdirSync(attempt).filter(name => name.startsWith('transport-cleanup-01-'));
    assert.equal(transport.length, 1);
    assert.deepEqual(receipt, JSON.parse(fs.readFileSync(path.join(attempt, transport[0]), 'utf8')));
    cleanup = verifyTaskCleanup({receipt, xmlBytes: fs.readFileSync(xmlPath), task});
  }
  const closeout = {run: summary.run, manifestSha256: summary.manifestSha256, resultSha256: summary.resultSha256,
    task: task.taskName, taskArgumentSha256: digest(task.argument), closeStatus: summary.closeStatus,
    samePidStartExitVerified: summary.samePidStartExitVerified, remainingChecked: summary.remainingChecked,
    remaining: summary.remaining, disposition: cleanupDisposition({summary, canUseBoundCleanup, hasCleanupReceipt}), ...cleanup};
  if (process.argv[2] === 'archive') {
    fs.writeFileSync(path.join(directory, 'closeout-verification.json'), JSON.stringify({...closeout, utc: new Date().toISOString()}, null, 2) + '\n', {flag: 'wx'});
  }
  console.log(JSON.stringify(closeout));
}

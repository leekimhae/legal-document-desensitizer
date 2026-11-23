import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha} from './assemble.mjs';
import {run} from './plan.mjs';

const comparator = fileURLToPath(new URL('./payload/runner/protection-compare.ps1', import.meta.url));
const quote = value => "'" + value.replaceAll("'", "''") + "'";

export function auditFetchedProtection(directory, expectedRun = run) {
  const leaves = ['before', 'after', 'guest-before', 'guest-after', 'startup-workspace-recovery', 'result'];
  const file = leaf => path.join(directory, leaf + '.json');
  const archive = Object.fromEntries(leaves.map(leaf => [leaf, fs.readFileSync(file(leaf))]));
  const hashes = Object.fromEntries(leaves.map(leaf => [leaf, sha(archive[leaf])]));
  const host = archive.before.equals(archive.after) ? 'MATCH' : 'MISMATCH';
  const guestBytesMatch = archive['guest-before'].equals(archive['guest-after']);
  const command = [
    "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'",
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
    'function Read-Archive([string]$File){[IO.File]::ReadAllText($File,[Text.Encoding]::UTF8)|ConvertFrom-Json}',
    '. ([scriptblock]::Create([IO.File]::ReadAllText(' + quote(comparator) + ',[Text.Encoding]::UTF8)))',
    '$before=Read-Archive ' + quote(file('guest-before')),
    '$after=Read-Archive ' + quote(file('guest-after')),
    '$recovery=Read-Archive ' + quote(file('startup-workspace-recovery')),
    '$terminal=Read-Archive ' + quote(file('result')),
    '$exit=if($terminal.closes.Count){$terminal.closes[0].exitProof}',
    'Compare-R18GuestProtection $before $after $recovery.startup $exit ' + quote(expectedRun) + ' | ConvertTo-Json -Compress',
  ].join('\n');
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const guest = JSON.parse(execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(command, 'utf16le').toString('base64')], {encoding: 'utf8', windowsHide: true, timeout: 120_000}));
  // A formatting-only or unverifiable discrepancy is outside the exception.
  if (guest.rawUnchanged !== guestBytesMatch) guest.status = 'MISMATCH';
  return {host, guest, hashes};
}

export function assertProtectionAudit(result, audit) {
  assert.equal(audit.host, 'MATCH', 'R18_HOST_PROTECTION_CHANGED');
  assert(['MATCH', 'ATTRIBUTED_STARTUP_REGION_INPUT_CLEANUP'].includes(audit.guest.status),
    'R18_GUEST_PROTECTION_CHANGED');
  assert.deepEqual(result.protection, audit.guest, 'R18_GUEST_PROTECTION_AUDIT_DISAGREES');
  assert.equal(result.protectionUnchanged, audit.guest.rawUnchanged);
}

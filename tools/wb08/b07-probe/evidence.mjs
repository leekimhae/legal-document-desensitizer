import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const candidateSha256 = process.env.WB08_B07_CANDIDATE_SHA256 || '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30';
export const ttlMs = 300_000;
export const g3TtlMs = 840_000;
export const expiryMarginMs = 2_000;
export const clockToleranceMs = 1_000;

export const denialMessages = Object.freeze({
  PATH_REVOKED: '该授权已被撤权或会话已关闭。',
  PATH_EXPIRED: '该授权已到期，请重新授权。',
  PUBLICATION_CHANGED: '发布版本已变化，本次授权已失效，请重新申请授权。',
});

// This function is shared by the host verifier and the probe running in the delivered renderer.
export async function documentPath(releaseId, sourceId) {
  const encoder = new TextEncoder();
  const prefix = encoder.encode('WB04a-safe-document-v1\0' + releaseId);
  const source = encoder.encode(sourceId);
  const input = new Uint8Array(prefix.length + 4 + source.length);
  input.set(prefix);
  new DataView(input.buffer).setUint32(prefix.length, source.length, false);
  input.set(source, prefix.length + 4);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input)).slice(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  return 'versions/' + releaseId + '/documents/' + id + '.md';
}

export const uuid = value => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const exact = (value, fields) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));

export function requireFact(value, code) {
  if (!value) throw new Error(code);
}

export async function bindRunWorkspace(root, id) {
  requireFact(uuid(id), 'WORKSPACE_BINDING');
  const config = join(root, 'local', 'CaseRedactor', 'workspaces', id, '00_任务配置');
  const pointer = JSON.parse(await readFile(join(config, 'current.json'), 'utf8'));
  requireFact(pointer.workspaceId === id && Number.isSafeInteger(pointer.revision)
    && pointer.revision > 0 && pointer.revision <= 99999999, 'WORKSPACE_BINDING');
  const bytes = await readFile(join(config, 'versions', String(pointer.revision).padStart(8, '0') + '.json'));
  const manifest = JSON.parse(bytes);
  const expected = join(root, 'case', '02_Agent脱敏材料');
  requireFact(createHash('sha256').update(bytes).digest('hex') === pointer.manifestSha256
    && manifest.schemaVersion === 2 && manifest.workspaceId === id && typeof manifest.publishRoot === 'string'
    && resolve(manifest.publishRoot).toLowerCase() === expected.toLowerCase()
    && (await realpath(expected)).toLowerCase() === expected.toLowerCase(), 'WORKSPACE_BINDING');
  return id;
}

const common = ['action', 'requestId', 'sent', 'received', 'ok'];
const version = ['releaseId', 'manifestSha256'];
const sameVersion = (a, b) => a.releaseId === b.releaseId && a.manifestSha256 === b.manifestSha256;
const sequence = [
  ['v1', 'release.status', version],
  ['g1', 'access.grant', [...version, 'grantSha256', 'ttlMs']],
  ['p1', 'access.read', ['grantSha256', 'path', 'documentSha256', 'bytes']],
  ['revoke', 'access.revoke', ['grantSha256']],
  ['d1', 'access.read', ['grantSha256', 'path', 'code']],
  ['g2', 'access.grant', [...version, 'grantSha256', 'ttlMs']],
  ['p2', 'access.read', ['grantSha256', 'path', 'documentSha256', 'bytes']],
  ['d2', 'access.read', ['grantSha256', 'path', 'code']],
  ['g3', 'access.grant', [...version, 'grantSha256', 'ttlMs']],
  ['p3', 'access.read', ['grantSha256', 'path', 'documentSha256', 'bytes']],
  ['before', 'access.read', [...version, 'grantSha256', 'path', 'pointerSha256']],
  ['publish', 'release.publish', [...version, 'requestedReleaseId', 'planDigest', 'previewDigest']],
  ['v2', 'release.status', version],
  ['d3', 'access.read', ['grantSha256', 'path', 'code']],
  ['g4', 'access.grant', [...version, 'grantSha256', 'ttlMs']],
  ['after', 'access.read', [...version, 'grantSha256', 'path', 'pointerSha256']],
  ['p4', 'access.read', ['grantSha256', 'path', 'documentSha256', 'bytes']],
  ['cleanup', 'access.revoke', ['grantSha256']],
];

export async function verifyEvidence(evidence) {
  requireFact(exact(evidence, ['workspaceId', 'sourceId', 'steps'])
    && uuid(evidence.workspaceId) && uuid(evidence.sourceId)
    && exact(evidence.steps, sequence.map(([key]) => key)), 'EVIDENCE_SHAPE');
  const rows = evidence.steps;
  let previous, epoch;
  const requestIds = new Set();
  for (const [key, action, fields] of sequence) {
    const row = rows[key];
    requireFact(exact(row, [...common, ...fields]) && row.action === action
      && uuid(row.requestId) && !requestIds.has(row.requestId)
      && row.ok === !fields.includes('code'), 'RECEIPT_SHAPE');
    requestIds.add(row.requestId);
    for (const moment of [row.sent, row.received]) {
      const wall = Date.parse(moment?.utc);
      requireFact(exact(moment, ['utc', 'monoMs']) && Number.isFinite(wall)
        && new Date(wall).toISOString() === moment.utc
        && Number.isFinite(moment.monoMs) && moment.monoMs >= 0
        && (!previous || (moment.monoMs >= previous.monoMs && wall >= Date.parse(previous.utc))), 'RECEIPT_TIMING');
      epoch ??= wall - moment.monoMs;
      requireFact(Math.abs(wall - moment.monoMs - epoch) <= clockToleranceMs, 'CLOCK_DRIFT');
      previous = moment;
    }
    for (const field of fields) {
      if (field.endsWith('Id')) requireFact(uuid(row[field]), 'VERSION_BINDING');
      if (field.endsWith('Sha256') || field.endsWith('Digest')) requireFact(digest(row[field]), 'DIGEST_BINDING');
    }
  }
  const { v1, g1, p1, revoke, d1, g2, p2, d2, g3, p3, before, publish, d3, v2, g4, after, p4, cleanup } = rows;
  const grants = [g1, g2, g3, g4];
  requireFact([g1, g2, g4].every(grant => grant.ttlMs === ttlMs)
    && [ttlMs, g3TtlMs].includes(g3.ttlMs)
    && new Set(grants.map(grant => grant.grantSha256)).size === grants.length, 'INDEPENDENT_GRANTS');
  requireFact([g1, g2, g3, before].every(row => sameVersion(row, v1))
    && [publish, g4, after].every(row => sameVersion(row, v2))
    && publish.requestedReleaseId === v2.releaseId
    && v1.releaseId !== v2.releaseId && v1.manifestSha256 !== v2.manifestSha256
    && before.pointerSha256 !== after.pointerSha256
    && before.path === 'current.json' && after.path === 'current.json'
    && before.grantSha256 === g3.grantSha256 && after.grantSha256 === g4.grantSha256, 'PUBLICATION_BINDING');
  for (const [grant, positive, denied] of [[g1, p1, d1], [g2, p2, d2], [g3, p3, d3], [g4, p4, null]]) {
    requireFact(positive.path === await documentPath(grant.releaseId, evidence.sourceId)
      && positive.grantSha256 === grant.grantSha256 && Number.isSafeInteger(positive.bytes) && positive.bytes > 0
      && (!denied || (denied.path === positive.path && denied.grantSha256 === positive.grantSha256)), 'MATERIAL_BINDING');
  }
  requireFact(p1.documentSha256 === p2.documentSha256 && p2.documentSha256 === p3.documentSha256
    && p3.documentSha256 !== p4.documentSha256, 'MATERIAL_CONTENT_BINDING');
  requireFact(revoke.grantSha256 === g1.grantSha256 && d1.code === 'PATH_REVOKED'
    && cleanup.grantSha256 === g4.grantSha256, 'REVOKE_PROOF');
  function within(grant, row) {
    return row.received.monoMs - grant.sent.monoMs < grant.ttlMs
      && Date.parse(row.received.utc) - Date.parse(grant.sent.utc) < grant.ttlMs;
  }
  requireFact(within(g1, d1), 'A1_NOT_LIVE');
  requireFact(within(g2, p2) && ['PATH_REVOKED', 'PATH_EXPIRED'].includes(d2.code)
    && d2.sent.monoMs - g2.received.monoMs >= g2.ttlMs + expiryMarginMs
    && Date.parse(d2.sent.utc) - Date.parse(g2.received.utc) >= g2.ttlMs + expiryMarginMs, 'A2_EXPIRY_PROOF');
  requireFact(within(g3, d3) && d3.code === 'PUBLICATION_CHANGED', 'A3_SWITCH_PROOF');
  requireFact(within(g4, cleanup), 'A3_FRESH_GRANT_PROOF');
  return true;
}

import { z } from 'zod';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_FILE_BYTES, PUBLISH_MAX_MANIFEST_BYTES } from './publication-limits.ts';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const publishedPngName = `(?:${uuid}|[a-f0-9]{64})`;
const release = `versions/${uuid}/`;
const MiB = 1024 * 1024;
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') { for (const item of Object.values(value)) freeze(item); Object.freeze(value); }
  return value;
}
const rule = (id: string, kind: string, path: string, pattern: string, mediaType: string,
  classification: 'public-control' | 'deidentified', origin: 'main-generated' | 'redaction-pipeline', required: boolean, maxBytes = MiB) =>
  ({ id, kind, path, pattern, mediaType, classification, origin, required, maxBytes, imageApproval: kind === 'image' });

// The executable and exported policy share this immutable source. No caller-supplied
// policy, regex or additional permission can be loaded through this API.
export const agentDataPolicy = freeze({
  schemaVersion: 1, policyVersion: 1, id: 'case-redactor-agent-data-v1', defaultDecision: 'deny',
  rootName: '02_Agent脱敏材料', access: 'read-only', versionSelection: 'current-pointer-only',
  maxArtifacts: PUBLISH_MAX_ENTRIES + 2, maxTotalBytes: 8 * 1024 * MiB,
  forbiddenData: ['original-documents', 'raw-ocr', 'reversible-mapping', 'internal-configuration', 'database', 'cache', 'logs', 'keys', 'credentials'],
  requiredChecks: { review: 'approved', sensitiveScan: 'passed', metadataScan: 'passed', linkScan: 'passed', linkType: 'none' },
  trust: 'Main supplies verified declarations; declarations alone do not scan or sanitize bytes.',
  network: 'no-automatic-network-or-remote-mcp',
  rules: [
    rule('instructions','instructions','AGENTS.md','^AGENTS\\.md$','text/markdown','public-control','main-generated',true),
    rule('pointer','pointer','current.json','^current\\.json$','application/json','public-control','main-generated',true),
    rule('manifest','manifest','versions/<release-id>/manifest.json',`^${release}manifest\\.json$`,'application/json','public-control','main-generated',true,PUBLISH_MAX_MANIFEST_BYTES),
    rule('safety-report','safety-report','versions/<release-id>/safety-report.json',`^${release}safety-report\\.json$`,'application/json','public-control','main-generated',true,PUBLISH_MAX_FILE_BYTES),
    rule('index','index','versions/<release-id>/案件材料索引.md',`^${release}案件材料索引\\.md$`,'text/markdown','deidentified','main-generated',true,PUBLISH_MAX_FILE_BYTES),
    rule('document','document','versions/<release-id>/documents/<artifact-id>.md',`^${release}documents/${uuid}\\.md$`,'text/markdown','deidentified','redaction-pipeline',false,PUBLISH_MAX_FILE_BYTES),
    rule('table','table','versions/<release-id>/tables/<artifact-id>.json',`^${release}tables/${uuid}\\.json$`,'application/json','deidentified','redaction-pipeline',false,PUBLISH_MAX_FILE_BYTES),
    rule('png','image','versions/<release-id>/assets/<artifact-id>.png',`^${release}assets/${publishedPngName}\\.png$`,'image/png','deidentified','redaction-pipeline',false,PUBLISH_MAX_FILE_BYTES),
    rule('jpeg','image','versions/<release-id>/assets/<artifact-id>.jpg',`^${release}assets/${uuid}\\.jpg$`,'image/jpeg','deidentified','redaction-pipeline',false,8*MiB),
  ],
});

const sha256Schema = z.string().length(64).regex(/^[a-f0-9]{64}$/);
const releaseIdSchema = z.string().length(36).regex(new RegExp(`^${uuid}$`));
export const agentPointerSchema = z.union([
  z.strictObject({ schemaVersion: z.literal(1), releaseId: z.null(), manifestSha256: z.null() }),
  z.strictObject({ schemaVersion: z.literal(1), releaseId: releaseIdSchema, manifestSha256: sha256Schema }),
]);

const variants = agentDataPolicy.rules.map((item) => z.strictObject({
  relativePath: z.string().min(1).max(256).regex(new RegExp(item.pattern)),
  kind: z.literal(item.kind), mediaType: z.literal(item.mediaType), classification: z.literal(item.classification), origin: z.literal(item.origin),
  review: z.literal('approved'), sensitiveScan: z.literal('passed'), metadataScan: z.literal('passed'), linkScan: z.literal('passed'), linkType: z.literal('none'),
  bytes: z.number().int().positive().max(item.maxBytes), sha256: sha256Schema,
  ...(item.imageApproval ? { imageApproval: z.literal('approved') } : {}),
}));
export const agentArtifactSchema = z.union(variants);
export const publicationPlanSchema = z.strictObject({
  schemaVersion: z.literal(1), policyVersion: z.literal(1), releaseId: releaseIdSchema,
  artifacts: z.array(agentArtifactSchema).min(6).max(agentDataPolicy.maxArtifacts),
});
export type PublicationPlan = z.infer<typeof publicationPlanSchema>;
export type AgentPolicyCode = 'AGENT_POLICY_SCHEMA' | 'AGENT_POLICY_PATH' | 'AGENT_POLICY_RELEASE' | 'AGENT_POLICY_DUPLICATE' | 'AGENT_POLICY_REQUIRED' | 'AGENT_POLICY_LIMIT';
export class AgentPolicyError extends Error {
  readonly code: AgentPolicyCode;
  constructor(code: AgentPolicyCode) { super(code); this.name = 'AgentPolicyError'; this.code = code; }
}

export function classifyAgentPath(path: unknown): typeof agentDataPolicy.rules[number] | null {
  if (typeof path !== 'string' || path.length > 256 || path.normalize('NFC') !== path) return null;
  // Require the whole path; never normalize or reinterpret caller-supplied names.
  return agentDataPolicy.rules.find((item) => new RegExp(item.pattern).exec(path)?.[0] === path) ?? null;
}
export function evaluateAgentArtifact(raw: unknown): { allowed: true; ruleId: string } | { allowed: false; code: AgentPolicyCode } {
  const result = agentArtifactSchema.safeParse(raw);
  if (!result.success) return { allowed: false, code: 'AGENT_POLICY_SCHEMA' };
  const match = classifyAgentPath(result.data.relativePath);
  return match ? { allowed: true, ruleId: match.id } : { allowed: false, code: 'AGENT_POLICY_PATH' };
}

// Validates declarations, not source document contents. Only trusted Main may
// produce these declarations after actual review, scanning and byte hashing.
export function validateAgentPublicationPlan(raw: unknown): PublicationPlan {
  const result = publicationPlanSchema.safeParse(raw);
  if (!result.success) throw new AgentPolicyError('AGENT_POLICY_SCHEMA');
  const plan = result.data; const seen = new Set<string>(); let total = 0; let materials = 0;
  for (const artifact of plan.artifacts) {
    const match = classifyAgentPath(artifact.relativePath);
    if (!match) throw new AgentPolicyError('AGENT_POLICY_PATH');
    if (artifact.relativePath.startsWith('versions/') && artifact.relativePath.split('/')[1] !== plan.releaseId) throw new AgentPolicyError('AGENT_POLICY_RELEASE');
    if (seen.has(artifact.relativePath)) throw new AgentPolicyError('AGENT_POLICY_DUPLICATE');
    seen.add(artifact.relativePath); total += artifact.bytes;
    if (['document','table','image'].includes(artifact.kind)) materials++;
  }
  if (total > agentDataPolicy.maxTotalBytes) throw new AgentPolicyError('AGENT_POLICY_LIMIT');
  if (!materials || agentDataPolicy.rules.filter(item => item.required).some(item => !seen.has(item.path.replace('<release-id>',plan.releaseId)))) throw new AgentPolicyError('AGENT_POLICY_REQUIRED');
  return freeze(plan);
}

export function isAgentReadPathAllowed(path: unknown, currentReleaseId: string | null): boolean {
  const match = classifyAgentPath(path);
  if (!match || typeof path !== 'string') return false;
  return match.id === 'instructions' || match.id === 'pointer' ||
    (releaseIdSchema.safeParse(currentReleaseId).success && path.split('/')[1] === currentReleaseId);
}

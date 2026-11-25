import assert from 'node:assert/strict';
import { digest, keys, metadataLimit, parseJson, plainPath, readPinned, record, under, validPin } from './pinned-files.mjs';

const descriptorName = 'generation-descriptor.json';
export const freshId = value => typeof value === 'string' && /^c04-[a-z0-9][a-z0-9-]{0,58}$/u.test(value);
export const currentRootPattern = /^artifacts\/WB-08\/c04-[a-z0-9][a-z0-9-]*\/generation$/u;

export function assertDescriptor(raw, { originRoot, originGenerationRoot, config, configRaw }) {
  const descriptor = parseJson(raw);
  assert.ok(keys(descriptor, ['schemaVersion', 'generationId', 'originRoot', 'originGenerationRoot', 'configRawSha256'])
    && descriptor.schemaVersion === 1 && freshId(config.generationId)
    && descriptor.generationId === config.generationId, 'DESCRIPTOR_GENERATION_MISMATCH');
  assert.ok(descriptor.originRoot === originRoot && descriptor.originGenerationRoot === originGenerationRoot, 'DESCRIPTOR_ORIGIN_MISMATCH');
  assert.equal(descriptor.configRawSha256, digest(configRaw), 'CONFIG_DIGEST_MISMATCH');
}

// The caller supplies an independently reviewed root and raw pins. There is no
// default descriptor, old-generation path, writer, or canonical-tree fallback.
export async function openCurrentGeneration({ originRoot, generationId, generationRoot, config: configPin, descriptor, allowedMembers }) {
  assert.ok(freshId(generationId) && currentRootPattern.test(generationRoot), 'CONFIG_GENERATION_MISMATCH');
  assert.ok(validPin(configPin) && validPin(descriptor) && /^contracts\/acceptance\/c04-[a-z0-9-]+\.json$/u.test(configPin.path),
    'INDEPENDENT_GENERATION_PINS_REQUIRED');
  assert.ok((await plainPath(originRoot)).isDirectory(), 'ORIGIN_ROOT_REQUIRED');
  const configPath = under(originRoot, configPin.path);
  const originGenerationRoot = under(originRoot, generationRoot);
  const descriptorPath = under(originGenerationRoot, descriptorName);
  const configRaw = (await readPinned(configPath, configPin, { bufferLimit: 65536 })).data;
  const config = parseJson(configRaw);
  assert.ok(keys(config, ['schemaVersion', 'generationId', 'generationRoot', 'members']) && config.schemaVersion === 1
    && config.generationId === generationId && config.generationRoot === generationRoot, 'CONFIG_GENERATION_MISMATCH');
  assert.ok(Array.isArray(allowedMembers) && allowedMembers.length && record(config.members), 'CONFIG_MEMBER_REFUSED');
  const permitted = new Set(allowedMembers);
  assert.ok(permitted.size === allowedMembers.length && keys(config.members, allowedMembers), 'CONFIG_MEMBER_REFUSED');
  for (const [logical, member] of Object.entries(config.members)) {
    under(originGenerationRoot, logical);
    assert.ok(logical.startsWith('artifacts/') && keys(member, ['kind', 'role']) && member.kind === 'file'
      && member.role === 'generated-output', 'CONFIG_MEMBER_REFUSED');
  }
  async function recheck() {
    await readPinned(configPath, configPin);
    const raw = (await readPinned(descriptorPath, descriptor, { bufferLimit: 16384 })).data;
    assertDescriptor(raw, { originRoot, originGenerationRoot, config, configRaw });
  }
  await recheck();
  return Object.freeze({
    generationId,
    configRawSha256: configPin.sha256,
    async read(logical, pin, bufferLimit = metadataLimit) {
      assert.ok(permitted.has(logical), 'MEMBER_REFUSED');
      const result = await readPinned(under(originGenerationRoot, logical), pin, { bufferLimit });
      await recheck();
      return result.data;
    },
  });
}

import { createHash } from "node:crypto";
import { realpath, lstat, readFile } from "node:fs/promises";
import "node:fs";
import { join, isAbsolute, resolve, parse, sep, relative } from "node:path";
const CONFIG_LOGICAL = "contracts/acceptance/current-generation.json";
const GENERATION_ID = "generation-01";
const GENERATION_LOGICAL = "artifacts/WB-08/RG64-20261024/generation-01";
const DESCRIPTOR_NAME = "generation-descriptor.json";
const SEAL_MARKER_NAME = "generation-seal.json";
const POLICY = /* @__PURE__ */ new Map([
  ["artifacts/T01.1", "tree"],
  ["artifacts/T01.2", "tree"],
  ["artifacts/T01.3", "tree"],
  ["artifacts/T01.4", "tree"],
  ["artifacts/T02.1", "tree"],
  ["artifacts/T02.2", "tree"],
  ["artifacts/T02.3", "tree"],
  ["artifacts/T02.4", "tree"],
  ["artifacts/T03.2", "tree"],
  ["artifacts/T03.3", "tree"],
  ["artifacts/T03.4", "tree"],
  ["artifacts/T04.1", "tree"],
  ["artifacts/T04.2", "tree"],
  ["artifacts/T04.3", "tree"],
  ["artifacts/T04.4", "tree"],
  ["artifacts/T04.5", "tree"],
  ["artifacts/T06.1", "tree"],
  ["artifacts/T06.2", "tree"],
  ["artifacts/T06.3", "tree"],
  ["artifacts/T06.4", "tree"],
  ["artifacts/T06.5", "tree"],
  ["artifacts/T06.6", "tree"],
  ["artifacts/T07.5", "tree"],
  ["artifacts/T08.1", "tree"],
  ["artifacts/T08.2", "tree"],
  ["artifacts/T08.3", "tree"],
  ["artifacts/T08.4", "tree"],
  ["artifacts/T09.1", "tree"],
  ["artifacts/T09.3", "tree"],
  ["artifacts/T09.5", "tree"],
  ["artifacts/WB-05", "tree"],
  ["releases/portable/release-core-0.1.0", "tree"],
  ["releases/portable/release-full-0.1.0", "tree"],
  [".runtime/t09.1-mutation-output", "tree"],
  ["contracts/release/portable-delivery-v1.json", "file"],
  ["references/markitdown/offline-bundle.json", "file"],
  ["references/mineru/offline-bundle.json", "file"],
  ["releases/markitdown/markitdown-0.1.7-cp312-win_amd64-offline.zip", "file"],
  ["releases/mineru/mineru-3.4.5-vlm-cpu-win-x64-offline.zip", "file"],
  ["releases/mineru/mineru-3.4.5-vlm-cpu-win-x64-offline.zip.sha256", "file"],
  ["releases/portable/legal-redactor-portable-core-0.1.0.zip", "file"],
  ["releases/portable/legal-redactor-portable-full-0.1.0.zip", "file"],
  ["releases/portable/legal-redactor-portable-full-wb05-candidate.zip", "file"],
  [".runtime/t09.1-mutation-backup/categories.mjs", "file"],
  [".runtime/t09.1-mutation-backup/full-regression-acceptance.json", "file"]
]);
function fail(code) {
  throw new Error(code);
}
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function exactKeys(value, keys) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}
function logicalName(value) {
  if (typeof value !== "string" || !value || isAbsolute(value) || /[\\:\u0000-\u001f<>"|?*]/u.test(value)) fail("INVALID_LOGICAL");
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || /[. ]$/u.test(part) || /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(part))) fail("INVALID_LOGICAL");
  return value;
}
function underneath(root, logical) {
  const target = resolve(root, ...logical.split("/")), local = relative(root, target);
  if (!local || local === ".." || local.startsWith(".." + sep) || isAbsolute(local)) fail("OUTSIDE_GENERATION");
  return target;
}
function assertPlainEntry(info, parent) {
  if (info.isSymbolicLink()) fail("LINK_REFUSED");
  if (info.isFile() && info.nlink > 1) fail("HARD_LINK_REFUSED");
  if (parent && !info.isDirectory()) fail("PARENT_NOT_DIRECTORY");
}
function assertControlFile(info, maxBytes) {
  if (!info?.isFile()) fail("NOT_REGULAR_FILE");
  if (maxBytes !== void 0 && info.size > maxBytes) fail("CONTROL_FILE_TOO_LARGE");
}
function assertCurrentDescriptor(descriptorBytes, repoRoot, generationRoot, configBytes) {
  const descriptor = json(descriptorBytes, "DESCRIPTOR_INVALID_JSON");
  if (!record(descriptor) || !exactKeys(descriptor, ["schemaVersion", "generationId", "originRoot", "originGenerationRoot", "configRawSha256"]) || descriptor.schemaVersion !== 1 || descriptor.generationId !== GENERATION_ID) fail("DESCRIPTOR_GENERATION_MISMATCH");
  if (descriptor.originRoot !== repoRoot || descriptor.originGenerationRoot !== generationRoot) fail("DESCRIPTOR_ORIGIN_MISMATCH");
  const configRawSha256 = createHash("sha256").update(configBytes).digest("hex");
  if (descriptor.configRawSha256 !== configRawSha256) fail("CONFIG_DIGEST_MISMATCH");
}
function matchingMember(config, logical, mode) {
  const matches = Object.entries(config.members).filter(([name, member]) => member.kind === "file" ? logical === name : within(logical, name));
  if (matches.length === 0) fail("UNREGISTERED_MEMBER");
  if (mode === "write" && matches.some(([, member]) => member.role === "generated-input")) fail("READ_ONLY_MEMBER");
  return matches.find(([name]) => name === logical)?.[1];
}
function assertMemberInfo(info, exact) {
  if (info !== null) {
    if (exact?.kind === "file" && !info.isFile()) fail("NOT_REGULAR_FILE");
    if (exact?.kind === "tree" && !info.isDirectory()) fail("NOT_DIRECTORY");
    if (!info.isFile() && !info.isDirectory()) fail("NOT_REGULAR_FILE");
  }
}
async function inspectPlain(path, missingCode, allowMissing = false) {
  const absolute = resolve(path), head = parse(absolute).root;
  const parts = absolute.slice(head.length).split(sep).filter(Boolean);
  let current2 = head;
  for (let index = 0; index <= parts.length; index++) {
    if (index) current2 = join(current2, parts[index - 1]);
    let info;
    try {
      info = await lstat(current2);
    } catch (error) {
      if (error.code === "ENOENT") {
        if (allowMissing) return null;
        fail(missingCode);
      }
      throw error;
    }
    assertPlainEntry(info, index < parts.length);
    if (index === parts.length) return info;
  }
  return null;
}
async function regularBytes(path, missingCode, maxBytes) {
  const info = await inspectPlain(path, missingCode);
  assertControlFile(info, maxBytes);
  return await readFile(path);
}
function json(bytes, code) {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return fail(code);
  }
}
function within(logical, root) {
  return logical === root || logical.startsWith(root + "/");
}
function policyAllows(logical, kind) {
  try {
    logicalName(logical);
  } catch {
    return false;
  }
  for (const [root, maximum] of POLICY) {
    if (maximum === "file" && logical === root && kind === "file") return true;
    if (maximum === "tree" && (logical === root && kind === "tree" || logical.startsWith(root + "/"))) return true;
  }
  return false;
}
function validateAcceptanceGenerationConfig(value) {
  if (!record(value) || !exactKeys(value, ["schemaVersion", "generationId", "generationRoot", "members"]) || value.schemaVersion !== 1 || value.generationId !== GENERATION_ID || value.generationRoot !== GENERATION_LOGICAL) fail("CONFIG_GENERATION_MISMATCH");
  if (!record(value.members) || Object.keys(value.members).length === 0) fail("CONFIG_MEMBER_REFUSED");
  const members = /* @__PURE__ */ Object.create(null);
  for (const [name, member] of Object.entries(value.members)) {
    if (!record(member) || !exactKeys(member, ["kind", "role"]) || member.kind !== "file" && member.kind !== "tree" || !policyAllows(name, member.kind) || member.role !== "generated-input" && member.role !== "generated-output") fail("CONFIG_MEMBER_REFUSED");
    members[name] = { kind: member.kind, role: member.role };
  }
  return { schemaVersion: 1, generationId: GENERATION_ID, generationRoot: GENERATION_LOGICAL, members };
}
async function current(options) {
  if (typeof options.repoRoot !== "string" || !isAbsolute(options.repoRoot)) fail("ABSOLUTE_REPO_ROOT_REQUIRED");
  const requestedRoot = resolve(options.repoRoot);
  const info = await inspectPlain(requestedRoot, "REPO_ROOT_MISSING");
  if (!info?.isDirectory()) fail("REPO_ROOT_NOT_DIRECTORY");
  const repoRoot = await realpath(requestedRoot);
  const configBytes = await regularBytes(underneath(repoRoot, CONFIG_LOGICAL), "CONFIG_MISSING", 65536);
  const config = validateAcceptanceGenerationConfig(json(configBytes, "CONFIG_INVALID_JSON"));
  const generationRoot = underneath(repoRoot, config.generationRoot);
  const descriptorBytes = await regularBytes(join(generationRoot, DESCRIPTOR_NAME), "DESCRIPTOR_MISSING", 16384);
  assertCurrentDescriptor(descriptorBytes, repoRoot, generationRoot, configBytes);
  return { repoRoot, generationRoot, config };
}
async function acceptanceGenerationPath(options) {
  const logical = logicalName(options.logical);
  if (options.mode !== "read" && options.mode !== "write") fail("INVALID_MODE");
  const context = await current(options);
  const exact = matchingMember(context.config, logical, options.mode);
  if (options.mode === "write") {
    const marker = await inspectPlain(join(context.generationRoot, SEAL_MARKER_NAME), "SEAL_MARKER_MISSING", true);
    if (marker !== null) fail("GENERATION_WRITES_SEALED");
  }
  const target = underneath(context.generationRoot, logical);
  const info = await inspectPlain(target, "MEMBER_MISSING", options.mode === "write");
  assertMemberInfo(info, exact);
  return target;
}
export {
  acceptanceGenerationPath as a
};

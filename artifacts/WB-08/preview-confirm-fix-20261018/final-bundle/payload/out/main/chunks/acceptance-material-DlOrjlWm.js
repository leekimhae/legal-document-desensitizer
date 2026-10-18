import { mkdir, writeFile, chmod } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { join } from "node:path";
async function prepareCaseMaterial(caseRoot, workspaceId, text, appVersion, extension = ".txt", sequence = 1) {
  const batchId = randomUUID();
  const materialId = randomUUID();
  const bytes = typeof text === "string" ? Buffer.from(text, "utf8") : text;
  const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
  const materialDir = join(caseRoot, "01_原始材料", batchId);
  await mkdir(materialDir, { recursive: true });
  const materialPath = join(materialDir, `${materialId}${extension}`);
  await writeFile(materialPath, bytes);
  await chmod(materialPath, 292);
  const stamp = (/* @__PURE__ */ new Date()).toISOString();
  await mkdir(join(caseRoot, "00_任务配置", "imports"), { recursive: true });
  await writeFile(join(caseRoot, "00_任务配置", "imports", `${batchId}.json`), JSON.stringify({
    schemaVersion: 1,
    workspaceId,
    batchId,
    sequence,
    importedAt: stamp,
    appVersion,
    files: [{
      materialId,
      name: `材料${extension}`,
      bytes: bytes.length,
      sha256: sha256(bytes),
      extension,
      importedAt: stamp,
      sourcePath: `C:////source////材料${extension}`,
      selectionRoot: "C:////source",
      relativeSource: `材料${extension}`,
      sourceSha256: sha256(bytes),
      mime: extension === ".pdf" ? "application/pdf" : "text/plain",
      sourceIdentity: { device: "1", inode: "1", mtimeNs: "1", ctimeNs: "1" }
    }],
    rejected: []
  }) + "\n");
  return materialId;
}
export {
  prepareCaseMaterial as p
};

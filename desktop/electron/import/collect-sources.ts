import { opendir } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { extensionSchema, importLimits, type ImportRejection } from '../../shared/import-contract.ts';
import { displayName, importCode, inspectSource, refuse, within } from './source-path.ts';
import type { Candidate } from './source-copy.ts';

export async function collectSources(selections: string[], forbiddenRoots: string[], alive: () => boolean): Promise<{ files: Candidate[]; rejected: ImportRejection[] }> {
  if (!selections.length || selections.length > importLimits.batchFiles) refuse('IMPORT_LIMIT');
  const files: Candidate[] = []; const rejected: ImportRejection[] = []; const visited = new Set<string>();
  let entries = 0;
  const visit = async (path: string, selectionRoot: string, depth: number) => {
    if (!alive()) refuse('IMPORT_CANCELLED');
    if (++entries > importLimits.entries || depth > importLimits.depth) refuse('IMPORT_LIMIT');
    try {
      const stat = await inspectSource(path);
      // Also reject ancestor selections, which would otherwise recursively reach protected roots.
      if (forbiddenRoots.some((root) => within(root, path) || (stat.isDirectory() && within(path, root)))) refuse('IMPORT_PATH');
      const key = `${stat.dev}:${stat.ino}`;
      if (visited.has(key)) refuse('IMPORT_DUPLICATE'); visited.add(key);
      if (stat.isDirectory()) {
        const directory = await opendir(path);
        for await (const entry of directory) await visit(join(path, entry.name), selectionRoot, depth + 1);
      } else {
        if (!extensionSchema.safeParse(extname(path).toLowerCase()).success) refuse('IMPORT_TYPE');
        if (stat.size > BigInt(importLimits.fileBytes)) refuse('FILE_TOO_LARGE');
        if (stat.size < 1n) refuse('IMPORT_LIMIT');
        // Candidates have not passed content validation yet. Successful-copy quotas
        // belong to importSelected, so a rejected candidate cannot displace a valid one.
        files.push({ path, selectionRoot, relativeSource: relative(selectionRoot, path).replaceAll('\\', '/') || basename(path) });
      }
    } catch (error) {
      if (importCode(error) === 'IMPORT_CANCELLED') throw error;
      rejected.push({ name: displayName(path), code: importCode(error) });
      if (rejected.length > importLimits.batchFiles) refuse('IMPORT_LIMIT');
    }
  };
  for (const selection of selections) await visit(selection, selection, 0);
  return { files, rejected };
}

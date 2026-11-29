import { basename, dirname, isAbsolute, join } from 'node:path';
import { isPublishRootName, LEGACY_PUBLISH_ROOT_NAME } from '../../shared/publish-root.ts';
import { exists } from './recovery-io.ts';

export function isCanonicalPublishRoot(path: string): boolean {
  return isAbsolute(path) && isPublishRootName(basename(path)) && join(dirname(path), basename(path)) === path;
}

// A date or timestamp alone is a valid user-selected parent. A V2 marker identifies an
// actual publication tree, even when the marker is damaged or the tree renamed.
export async function isInsidePublishRoot(directory: string): Promise<boolean> {
  for (let current = directory; ; current = dirname(current)) {
    if (basename(current).toLowerCase() === LEGACY_PUBLISH_ROOT_NAME.toLowerCase() ||
        await exists(join(current, 'publication-format.v2.json'))) return true;
    if (current === dirname(current)) return false;
  }
}

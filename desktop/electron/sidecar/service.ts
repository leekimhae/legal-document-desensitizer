import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MinerU shares the native ACL mutex. Allow its bounded 60 s mutex wait plus
// revocation work; conversion deadlines and prompt cancellation stay unchanged.
export const SHARED_ACL_CLEANUP_TIMEOUT_MS = 120000;

export function installationRoot():string {
  const here=dirname(fileURLToPath(import.meta.url));
  return resolve(here,here.endsWith('sidecar')||here.endsWith('chunks')?'../../..':'../..');
}

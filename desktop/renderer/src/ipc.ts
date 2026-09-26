import { createClient } from '../../shared/ipc-client.ts';
import type { CaseRedactorBridge } from '../../shared/ipc-contract.ts';

declare global {
  interface Window {
    caseRedactor: CaseRedactorBridge;
    // The renderer must validate its view of a reply before using it. Importing
    // the release schema here would pull Node-only publish contracts into Vite.
    caseRelease: { request(input: unknown): Promise<unknown> };
  }
}

export const applicationIpc = createClient(window.caseRedactor);

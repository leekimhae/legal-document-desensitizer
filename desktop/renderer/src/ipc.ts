import { createClient } from '../../shared/ipc-client.ts';
import type { CaseRedactorBridge } from '../../shared/ipc-contract.ts';

declare global {
  interface Window { caseRedactor: CaseRedactorBridge }
}

export const applicationIpc = createClient(window.caseRedactor);

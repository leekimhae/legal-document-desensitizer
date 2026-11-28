import type {ErrorCode} from '../../shared/ipc-contract.ts';

// These terminal failures belong to one document. Native supervision must still
// certify process/profile cleanup; uncertain cleanup becomes ISOLATION_REQUIRED
// and never enters this set. Grant cleanup failure independently hard-taints the
// service in its finally block, including when the terminal error was ordinary.
export const cleanDocumentFailures:ReadonlySet<string>=new Set<ErrorCode>([
 'CANCELLED','TIMEOUT','INTERNAL_ERROR','MODEL_LOAD_FAILED','MEMORY_LIMIT',
 'RESOURCE_LIMIT','PDF_ENCRYPTED','INVALID_PDF','DOCUMENT_LIMIT_EXCEEDED','DOCUMENT_CONVERSION_FAILED','UNSUPPORTED_TEXT_ENCODING',
]);

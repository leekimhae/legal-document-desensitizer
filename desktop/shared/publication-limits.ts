import { SENSITIVE_REGION_MAX_CASE_PAGES } from './region-contract.ts';

export const PUBLISH_MAX_SAFE_PAGES = SENSITIVE_REGION_MAX_CASE_PAGES;
// This includes the raster assets, text documents and fixed release files.
export const PUBLISH_MAX_ENTRIES = 4352;
export const PUBLISH_MAX_FILE_BYTES = 32 * 1024 * 1024;
export const PUBLISH_MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
export const PUBLISH_MAX_OWNERSHIP_BYTES = 8 * 1024 * 1024;

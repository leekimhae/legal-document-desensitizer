const dismissedStorageKey = (workspaceId: string): string =>
  `case-redactor:dismissed-parsing-materials:${workspaceId}`;

export function loadDismissedParsingMaterials(workspaceId: string): Set<string> {
  try {
    const raw = globalThis.localStorage?.getItem(dismissedStorageKey(workspaceId));
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

export function saveDismissedParsingMaterials(workspaceId: string, ids: Set<string>): void {
  try {
    if (ids.size === 0) globalThis.localStorage?.removeItem(dismissedStorageKey(workspaceId));
    else globalThis.localStorage?.setItem(dismissedStorageKey(workspaceId), JSON.stringify([...ids]));
  } catch {
    /* ignore storage errors */
  }
}

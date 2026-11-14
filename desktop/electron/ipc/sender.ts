import type { IpcMainInvokeEvent, WebContents } from 'electron';

// Windows file URLs carry whatever case produced them: the renderer's own frame reports
// `file:///C:/app/index.html`, while the trusted URL built from a lowercase launch directory
// is `file:///c:/app/index.html`. Comparing raw hrefs therefore rejected the application's own
// window - the workspace bridge answered FORBIDDEN and the status bridge did the same, with no
// attacker involved. Only the path is compared case-insensitively, and only on Windows, whose
// filesystem is case-insensitive; scheme, host and query must still match exactly, so a
// different origin can never become trusted.
export function isTrustedDocumentUrl(url: string, trustedUrl: string): boolean {
  if (!URL.canParse(url) || !URL.canParse(trustedUrl)) return false;
  const actual = new URL(url);
  const expected = new URL(trustedUrl);
  if (actual.protocol !== expected.protocol || actual.host !== expected.host || actual.search !== expected.search) return false;
  return process.platform === 'win32'
    ? actual.pathname.toLowerCase() === expected.pathname.toLowerCase()
    : actual.pathname === expected.pathname;
}

export function isTrustedSender(event: IpcMainInvokeEvent, contents: WebContents, trustedUrl: string): boolean {
  try {
    if (contents.isDestroyed() || event.sender !== contents || !event.senderFrame || event.senderFrame !== contents.mainFrame) return false;
    return isTrustedDocumentUrl(event.senderFrame.url, trustedUrl);
  } catch {
    return false;
  }
}

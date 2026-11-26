export function currentReleaseId(document, previousId) {
  const panel = '[data-release-panel] > .release-workspace';
  const publishTab = `${panel} [data-release-tab="publish"]`;
  const status = Array.from(document.querySelectorAll(`${publishTab} > p`))
    .map(row => row.textContent.trim())
    .filter(text => text.startsWith('当前版本：'));
  if (status.length !== 1 || document.querySelector(`${panel} > p[role="alert"]`)) return null;

  const match = /^当前版本：([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/iu.exec(status[0]);
  const id = match?.[1].toLowerCase();
  if (!id || id === previousId?.toLowerCase()) return null;

  const refresh = Array.from(document.querySelectorAll(`${publishTab} button`))
    .find(button => button.textContent.trim() === '读取发布状态');
  const banner = Array.from(document.querySelectorAll(`${panel} > p[role="status"]`))
    .some(row => row.textContent.trim() === `已发布版本 ${match[1]}。`);
  return refresh && !refresh.disabled && banner ? id : null;
}

export function observePublication(panel, button, readReleaseId, timeout) {
  return new Promise(resolve => {
    const finish = id => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(id);
    };
    const check = () => {
      const id = readReleaseId();
      if (id) finish(id);
    };
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => finish(null), timeout);
    observer.observe(panel, { subtree: true, childList: true, characterData: true, attributes: true });
    button.click();
    check();
  });
}

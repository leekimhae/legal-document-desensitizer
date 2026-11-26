// Runs in the renderer. Resolve the current node and start the action in the same DOM turn.
export function withEnabledControl(document, locate, act, { emptyWorkspace = false, timeoutMs = 900_000 } = {}) {
  return new Promise((resolve, reject) => {
    const observer = new document.defaultView.MutationObserver(check);
    const timer = setTimeout(() => {
      observer.disconnect();
      resolve({ ready: false });
    }, timeoutMs);
    function check() {
      try {
        if (document.querySelector('[data-workspace-state="busy"], [aria-busy="true"], .stat-card[data-busy="true"]')) return;
        if (emptyWorkspace && !document.querySelector('[data-workspace-state="empty"]')) return;
        const element = locate();
        if (!element || element.disabled || element.matches(':disabled, [aria-disabled="true"], [aria-disabled="true"] *')) return;
        observer.disconnect();
        clearTimeout(timer);
        Promise.resolve(act(element)).then(value => resolve({ ready: true, value }), reject);
      } catch (error) {
        observer.disconnect();
        clearTimeout(timer);
        reject(error);
      }
    }
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    check();
  });
}

export function setControlValue(element, value) {
  const select = element.tagName === 'SELECT';
  const prototype = select ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
}

export const screenScales = [125, 150];
export const windowSizes = ['960x640', '1366x768', '1920x1080'];
export const stages = ['import', 'recognize', 'review', 'publish'];
export const releaseTabs = ['publish', 'sign', 'access', 'recover'];

export function watchKeyboard(key) {
  // Collect only Tab movement and the resulting focus, never the input value or text.
  const state = { count: 0, focus: null };
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const previous = document.activeElement;
    window.setTimeout(() => {
      if (document.activeElement !== previous) {
        state.count++;
        state.focus = document.activeElement;
      }
    });
  }, true);
  Object.defineProperty(window, key, { value: state });
}

export function readLayout(key) {
  const rect = element => {
    if (!element?.checkVisibility({ visibilityProperty: true })) return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  };
  const scrolling = (element, id) => ({ id, ...rect(element), overflow: getComputedStyle(element).overflowY,
    top: element.scrollTop, height: element.clientHeight, total: element.scrollHeight,
    width: element.clientWidth, totalWidth: element.scrollWidth });
  const root = document.querySelector('.workspace');
  const selectors = ['.workspace', '.material-list', '.recognition-list', '.release-read-result',
    '[data-review-preview] pre', '[data-release-tab] ul'];
  const regions = selectors.flatMap(selector => [...document.querySelectorAll(selector)]
    .filter(element => rect(element)).map((element, index) => scrolling(element, `${selector}:${index}`)));
  const lists = ['.material-list', '.recognition-list', '[data-release-tab] ul'].flatMap(selector =>
    [...document.querySelectorAll(selector)].filter(element => rect(element)).map((element, index) => {
      const region = element.closest('.material-list') || root;
      const tail = rect(element.lastElementChild), bounds = rect(region);
      return { id: `${selector}:${index}`, count: element.children.length, height: rect(element).height,
        tailVisible: Boolean(tail && bounds && tail.y >= Math.max(bounds.y, 0) - 1
          && tail.y + tail.height <= Math.min(bounds.y + bounds.height, innerHeight) + 1) };
    }));
  const tabs = [...document.querySelectorAll('.release-tabs button')].map((element, index) => {
    const style = getComputedStyle(element);
    return { index, selected: element.getAttribute('aria-current') === 'page', hovered: element.matches(':hover'),
      focused: element === document.activeElement, color: style.color, background: style.backgroundColor };
  });
  const active = document.activeElement;
  const activeRect = rect(active);
  const focusStyle = getComputedStyle(active);
  const x = (activeRect?.x ?? 0) + (activeRect?.width ?? 0) / 2;
  const y = (activeRect?.y ?? 0) + (activeRect?.height ?? 0) / 2;
  const keyboard = window[key];
  return {
    stage: document.querySelector('.workflow-rail [aria-current="step"]')?.getAttribute('href').slice(1),
    releaseTab: [...document.querySelectorAll('[data-release-tab]')].find(element => rect(element))?.dataset.releaseTab,
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, zoom: visualViewport.scale },
    pageOverflow: document.documentElement.scrollWidth - innerWidth, pageScrollTop: document.scrollingElement.scrollTop,
    chrome: Object.fromEntries(['.titlebar', '.workflow-rail', '.task-board', '.stage-navigation', '.app-statusbar']
      .map(selector => [selector, rect(document.querySelector(selector))])),
    disclosures: [...document.querySelectorAll('.workspace details')].filter(element =>
      element.open && rect(element)).length,
    regions, lists, tabs,
    focus: { document: document.hasFocus(), tag: active.tagName, tabCount: keyboard.count,
      fromTab: keyboard.focus === active, rect: activeRect, visible: active.matches(':focus-visible'),
      hit: active.contains(document.elementFromPoint(x, y)), outline: focusStyle.outlineStyle,
      outlineWidth: parseFloat(focusStyle.outlineWidth) },
  };
}

const width = rect => rect.Right - rect.Left;
const height = rect => rect.Bottom - rect.Top;

export function assessSample(sample, expected) {
  const { native, layout, screenshot } = sample;
  const { viewport, focus } = layout;
  const [requestedWidth, requestedHeight] = expected.size.split('x').map(Number);
  const scale = native.dpi / 96;
  const near = (left, right, tolerance) => Math.abs(left - right) <= tolerance;
  const fits = native.outer.Left >= native.monitorRect.Left - 1 && native.outer.Top >= native.monitorRect.Top - 1
    && native.outer.Right <= native.monitorRect.Right + 1 && native.outer.Bottom <= native.monitorRect.Bottom + 1;
  const checks = {
    foreground: native.foreground && focus.document,
    systemScale: screenScales.includes(expected.scale) && native.scale === expected.scale
      && near(scale * 100, native.scale, 0.01),
    physicalScreen: fits && near(native.monitor.width, width(native.monitorRect), 1)
      && near(native.monitor.height, height(native.monitorRect), 1),
    windowSize: windowSizes.includes(expected.size) && near(width(native.outer), requestedWidth * scale, 2)
      && near(height(native.outer), requestedHeight * scale, 2),
    viewport: near(viewport.dpr, scale, 0.01) && near(viewport.zoom, 1, 0.01)
      && viewport.width > 0 && viewport.height > 0
      && near(viewport.width * scale, width(native.client), 2)
      && near(viewport.height * scale, height(native.client), 2),
    image: near(screenshot.width, width(native.client), 2) && near(screenshot.height, height(native.client), 2),
    stage: stages.includes(layout.stage),
  };
  const chrome = Object.values(layout.chrome);
  const workspace = layout.regions.find(region => region.id === '.workspace:0');
  const scrollLayout = workspace?.overflow === 'auto' && workspace.totalWidth - workspace.width <= 1
    && layout.pageOverflow <= 1 && layout.pageScrollTop === 0 && chrome.every(bounds =>
      bounds && bounds.y >= -1 && bounds.y + bounds.height <= viewport.height + 1);
  return { checks, eligible: Object.values(checks).every(Boolean), scrollLayout,
    keyboardFocus: focus.tabCount > 0 && focus.fromTab && focus.hit && focus.visible
      && focus.outline !== 'none' && focus.outlineWidth > 0,
    releaseColors: assessReleaseColors(layout) };
}

export function assessReleaseColors({ releaseTab, tabs }) {
  const selected = releaseTabs.indexOf(releaseTab);
  if (selected < 0 || tabs.length !== releaseTabs.length) return null;
  return tabs.every((tab, index) => {
    if (tab.index !== index || tab.selected !== (index === selected)) return false;
    if (tab.selected) return tab.color === 'rgb(255, 255, 255)';
    if (tab.hovered || tab.focused) return false; // Capture the default unselected state separately.
    return tab.color === 'rgb(0, 80, 125)';
  });
}

export function assessScrollPair(top, end) {
  const first = top.layout, last = end.layout;
  const sameView = top.native.hwnd === end.native.hwnd && top.native.boot === end.native.boot
    && top.native.device === end.native.device && first.stage === last.stage && first.releaseTab === last.releaseTab
    && first.disclosures === last.disclosures && JSON.stringify(first.viewport) === JSON.stringify(last.viewport);
  const chromeStable = Object.entries(first.chrome).every(([id, before]) => {
    const after = last.chrome[id];
    return before && after && Object.entries(before).every(([key, start]) => Math.abs(start - after[key]) <= 1);
  });
  const scrolls = last.regions.flatMap(region => {
    const before = first.regions.find(item => item.id === region.id);
    const max = region.total - region.height;
    return before && region.overflow === 'auto' && max > 1 && Math.abs(before.top) <= 1
      && Math.abs(region.top - max) <= 1 ? [region.id] : [];
  });
  const workspace = last.regions.find(item => item.id === '.workspace:0');
  const reachableLists = last.lists.filter(list => {
    const before = first.lists.find(item => item.id === list.id);
    return before && before.count === list.count && !before.tailVisible && list.tailVisible
      && (scrolls.includes(list.id) || (workspace && list.height > workspace.height && scrolls.includes(workspace.id)));
  }).map(list => list.id);
  return { sameView, chromeStable, scrolls, reachableLists,
    eligible: Boolean(top.assessment.eligible && end.assessment.eligible
      && top.assessment.scrollLayout && end.assessment.scrollLayout && sameView && chromeStable && scrolls.length) };
}

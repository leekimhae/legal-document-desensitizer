import assert from 'node:assert/strict';
import test from 'node:test';
import { assessReleaseColors, assessSample, assessScrollPair,
  releaseTabs, screenScales, windowSizes } from '../../tools/wb08/c03/ui-evidence.mjs';

function sample(scale, size) {
  const [width, height] = size.split('x').map(Number);
  const ratio = scale / 100;
  const nativeRect = (width, height) => ({ Left: 0, Top: 0, Right: width, Bottom: height });
  const outer = nativeRect(width * ratio, height * ratio);
  const viewport = { width: width - 8, height: height - 24, dpr: ratio, zoom: 1 };
  const screenshot = { width: viewport.width * ratio, height: viewport.height * ratio };
  const layout = { stage: 'review', viewport, pageOverflow: 0, pageScrollTop: 0,
    chrome: { title: { y: 0, height: 45 } }, tabs: [],
    regions: [{ id: '.workspace:0', overflow: 'auto', width: 700, totalWidth: 700 }],
    focus: { document: true, tabCount: 2, fromTab: true, hit: true, visible: true, outline: 'solid', outlineWidth: 2 } };
  const native = { dpi: 96 * ratio, scale, foreground: true, outer,
    client: nativeRect(screenshot.width, screenshot.height), monitorRect: nativeRect(3840, 2160),
    monitor: { width: 3840, height: 2160 } };
  return { native, layout, screenshot };
}

test('each of the six C03 window rows binds Win32 scaling, a fitting physical monitor and the CSS viewport', () => {
  for (const scale of screenScales) for (const size of windowSizes) {
    const value = sample(scale, size);
    assert.equal(assessSample(value, { scale, size }).eligible, true);
    value.native.scale = 100;
    value.native.dpi = 96;
    assert.equal(assessSample(value, { scale, size }).checks.systemScale, false,
      'renderer DPR by itself cannot prove Windows scale');
  }
});

test('browser zoom, wrong physical size, clipped monitor and lost foreground each fail eligibility', () => {
  const expected = { scale: 150, size: '1920x1080' };
  for (const [check, alter] of [
    ['viewport', value => { value.layout.viewport.dpr = 1.875; }],
    ['viewport', value => { value.layout.viewport.zoom = 1.25; }],
    ['windowSize', value => { value.native.outer.Right -= 50; }],
    ['physicalScreen', value => { value.native.monitorRect.Bottom = 1080; value.native.monitor.height = 1080; }],
    ['foreground', value => { value.native.foreground = false; }],
    ['image', value => { value.screenshot.width = 800; }],
  ]) {
    const value = sample(expected.scale, expected.size);
    alter(value);
    const result = assessSample(value, expected);
    assert.equal(result.eligible, false);
    assert.equal(result.checks[check], false);
  }
});

test('layout notes distinguish a Tab-reached control from scripted or obscured focus and page drift', () => {
  const expected = { scale: 125, size: '960x640' };
  const value = sample(expected.scale, expected.size);
  assert.equal(assessSample(value, expected).keyboardFocus, true);
  assert.equal(assessSample(value, expected).scrollLayout, true);
  value.layout.focus.fromTab = false;
  assert.equal(assessSample(value, expected).keyboardFocus, false);
  value.layout.focus.fromTab = true;
  value.layout.focus.hit = false;
  assert.equal(assessSample(value, expected).keyboardFocus, false);
  value.layout.pageScrollTop = 10;
  assert.equal(assessSample(value, expected).scrollLayout, false);
});

test('every publish tab has white selected text and a separately observed blue default state', () => {
  for (const [selected, releaseTab] of releaseTabs.entries()) {
    const tabs = releaseTabs.map((_, index) => ({ index, selected: index === selected,
      color: index === selected ? 'rgb(255, 255, 255)' : 'rgb(0, 80, 125)' }));
    assert.equal(assessReleaseColors({ releaseTab, tabs }), true);
    tabs[(selected + 1) % tabs.length].color = 'rgb(255, 255, 255)';
    assert.equal(assessReleaseColors({ releaseTab, tabs }), false);
    tabs[(selected + 1) % tabs.length].color = 'rgb(0, 80, 125)';
    tabs[(selected + 1) % tabs.length].focused = true;
    assert.equal(assessReleaseColors({ releaseTab, tabs }), false);
  }
});

test('scroll proof requires a stable window and can distinguish a reachable long list from a short list', () => {
  const expected = { scale: 125, size: '960x640' };
  const top = sample(expected.scale, expected.size);
  Object.assign(top.native, { hwnd: '16', boot: 'same', device: 'same' });
  Object.assign(top.layout.regions[0], { height: 400, total: 900, top: 0 });
  top.layout.lists = [{ id: '.recognition-list:0', count: 24, height: 500, tailVisible: false },
    { id: '.recognition-list:1', count: 2, height: 80, tailVisible: false }];
  top.assessment = assessSample(top, expected);
  const end = structuredClone(top);
  end.layout.regions[0].top = 500;
  for (const item of end.layout.lists) item.tailVisible = true;
  assert.deepEqual(assessScrollPair(top, end), { sameView: true, chromeStable: true,
    scrolls: ['.workspace:0'], reachableLists: ['.recognition-list:0'], eligible: true });
  end.layout.chrome.title.y += 8;
  assert.equal(assessScrollPair(top, end).eligible, false);
  end.layout.chrome.title.y -= 8;
  end.native.hwnd = '32';
  assert.equal(assessScrollPair(top, end).eligible, false);
});

// demo-standalone 自检：单文件自包含、关键板块锚点齐全、虚构数据声明在位；
// 方案 B 配色变体额外校验品牌蓝/香槟金令牌与旧红色移除。
// 运行：node demo-standalone/verify.mjs ；退出码 0 为通过。
// 说明：本文件是演示目录的附属校验脚本，不属于产品回归测试（不在 TEST_ROOTS 内）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(here, name), 'utf8');

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok, detail });

const FILES = ['index.html', 'index-brand-b.html', 'index-v2-long.html'];
const stageIds = ['data-stage="0"', 'data-stage="1"', 'data-stage="2"', 'data-stage="3"'];
const anchors = ['workflow-rail', 'fileRows', 'routeList', 'catGrid', 'findings',
  'docOriginal', 'docSanitized', 'journal', 'gates', 'releaseBanner', 'assurance-strip'];
const catIds = ['person', 'company', 'court', 'caseNo', 'address', 'account',
  'idNumber', 'phone', 'bankCard', 'email', 'plate', 'uscc'];

for (const file of FILES) {
  const html = read(file);
  const tag = `[${file}]`;

  // 1. 自包含：不得引用任何外部资源（http/https 链接、外链 script/link/img）。
  const externalRefs = html.match(/(?:src|href)\s*=\s*"https?:\/\/[^"]*"/gi) ?? [];
  check(`${tag} 无外部资源引用`, externalRefs.length === 0,
    externalRefs.length ? `发现 ${externalRefs.length} 处：${externalRefs[0]}` : 'script/style 全部内联');

  // 2. 四步流程锚点。
  const stageMissing = stageIds.filter((s) => !html.includes(s));
  check(`${tag} 四步流程区块齐全`, stageMissing.length === 0,
    stageMissing.length ? `缺少 ${stageMissing.join('、')}` : '导入/解析识别/律师复核/受控发布');

  // 3. 关键板块锚点。
  const anchorMissing = anchors.filter((a) => !html.includes(a));
  check(`${tag} 关键板块锚点齐全`, anchorMissing.length === 0,
    anchorMissing.length ? `缺少 ${anchorMissing.join('、')}` : `${anchors.length} 个锚点全部在位`);

  // 4. 虚构数据与演示声明。
  check(`${tag} 虚构数据声明在位`, html.includes('数据均为虚构') && html.includes('演示'),
    '标题栏与演示横幅');

  // 5. 12 类敏感类别定义齐全。
  const catMissing = catIds.filter((c) => !html.includes(`['${c}',`));
  check(`${tag} 12 类敏感类别定义齐全`, catMissing.length === 0,
    catMissing.length ? `缺少 ${catMissing.join('、')}` : '12 类全部定义');
}

// 6. 方案 B 变体配色令牌：品牌蓝与香槟金在位，旧品牌红已移除。
{
  const variant = read('index-brand-b.html');
  check('[index-brand-b.html] 品牌蓝 #003452 在位', variant.includes('#003452'), '主色令牌');
  check('[index-brand-b.html] 香槟金 #C9A96A 在位', variant.includes('#C9A96A'), '点缀令牌');
  check('[index-brand-b.html] 旧品牌红 #8f2430 已移除', !variant.includes('#8f2430'), '红色退出状态与品牌层');
  check('[index-brand-b.html] 状态四色色板在位',
    ['#FAEEDA', '#854F0B', '#EAF3DE', '#27500A', '#E6F1FB', '#0C447C'].every((c) => variant.includes(c)),
    '待确认琥珀/已确认绿/人工蓝');
}

// 7. 方案 B 简洁版结构：固定操作条、技术详情折叠、旧分散按钮已收口。
{
  const variant = read('index-brand-b.html');
  check('[index-brand-b.html] 固定底部操作条在位', variant.includes('id="actionBar"') && variant.includes('position: sticky; bottom: 0'),
    '全页唯一主按钮位置');
  check('[index-brand-b.html] 技术详情折叠在位', variant.includes('id="techDetails"') && variant.includes('<details'),
    '步骤 2 默认只显示结论');
  check('[index-brand-b.html] 旧分散按钮已收口',
    !variant.includes('btnPlan') && !variant.includes('btnPublish') && !variant.includes('data-goto'),
    '发布四按钮与页脚跳转已合并进操作条');
  check('[index-brand-b.html] 单行可展开清单在位', variant.includes('data-toggle-find'),
    '复核清单默认单行、点击展开');
}

// 8. v2 长材料版：方案 v2 风险修正与长内容锚点。
{
  const v2 = read('index-v2-long.html');
  const tag = '[index-v2-long.html]';
  check(`${tag} hidden 不留可见盒`, v2.includes('[hidden] { display: none !important; }'), '方案 v2 UI-R06');
  check(`${tag} 查看范围与识别策略分离`, v2.includes('查看范围') && v2.includes('识别策略') && v2.includes('btnSaveStrategy'),
    '方案 v2 UI-R03');
  check(`${tag} 发布后改动可重新检查`, v2.includes('重新检查并生成新版本'), '方案 v2 UI-R04');
  check(`${tag} 授权 TTL 为 5 分钟`, v2.includes('5 分钟') && !v2.includes('30 分钟'), '方案 v2 UI-R05');
  check(`${tag} 复核人标识无默认值`, v2.includes('placeholder="请输入复核人标识"') && !v2.includes('value="李律师'),
    '必填、不预填姓名');
  check(`${tag} 批量为计划+确认两步`, v2.includes('确认应用计划') && v2.includes('btnBatchApply'),
    '不由主按钮或置信度直接写决定（UI-R01）');
  check(`${tag} 长材料锚点在位`, v2.includes('187 页') && v2.includes('共 18 项') && v2.includes('paper-scroll'),
    '187 页扫描件 / 18 项清单 / 长文书独立滚动');
  check(`${tag} 清单定位联动在位`, v2.includes('data-mark=') && v2.includes('scrollIntoView'),
    '点击条目 → 双栏定位高亮');
  check(`${tag} 冲突分组与指定代称在位`, v2.includes('data-group') && v2.includes('data-alias'),
    '同名冲突分组、指定代称入口');
}

// 9. v3 现行产品对齐版：四步新名称、折叠面板、底部步骤栏、发布四分页、UI-R07 显示规则。
{
  const v3 = read('index-v3-current.html');
  const tag = '[index-v3-current.html]';

  // 9.1 自包含与虚构声明（与通用循环同标准）。
  const externalRefs = v3.match(/(?:src|href)\s*=\s*"https?:\/\/[^"]*"/gi) ?? [];
  check(`${tag} 无外部资源引用`, externalRefs.length === 0,
    externalRefs.length ? `发现 ${externalRefs.length} 处：${externalRefs[0]}` : 'script/style 全部内联');
  check(`${tag} 虚构数据声明在位`, v3.includes('数据均为虚构') && v3.includes('演示'), '演示横幅');

  // 9.2 步骤改名（对齐 shell-model.ts；步骤名由 JS 数据渲染，断言数据层字面量）。
  check(`${tag} 四步新名称在位`,
    ['添加材料', '自动解析', '复核结果', '导出材料'].every((s) => v3.includes(`label: '${s}'`)),
    '添加材料/自动解析/复核结果/导出材料');
  check(`${tag} 步骤注解在位`,
    ['添加待处理的案件文件', '点击开始，本机处理', '确认替换或保留原文', '检查后发布安全材料']
      .every((s) => v3.includes(s)), 'rail note 与正式产品逐字一致');

  // 9.3 外壳结构：标题栏/流程栏/仅主区滚动/底部步骤栏。
  check(`${tag} 仅主区滚动`, v3.includes('html, body { height: 100%; overflow: hidden; }')
    && v3.includes('.workspace { grid-column: 2; grid-row: 2; overflow-y: auto;'),
    '顶栏、流程栏、底部步骤栏固定');
  check(`${tag} 底部步骤栏在位`, v3.includes('<footer class="stage-navigation"')
    && v3.includes('浏览步骤不会执行材料处理')
    && v3.includes('data-action="previous-stage"') && v3.includes('data-action="next-stage"'),
    'stage-navigation 与上一步/下一步');
  check(`${tag} hash 路由四锚点`, ["id: 'import'", "id: 'recognize'", "id: 'review'", "id: 'publish'"]
    .every((h) => v3.includes(h)) && v3.includes('location.hash'),
    'stageFromHash 对齐');
  check(`${tag} 步骤切换有 JS 兜底`, v3.includes('function gotoStage') && v3.includes('history.pushState')
    && v3.includes("addEventListener('hashchange', renderRoute)")
    && v3.includes("railNav.addEventListener('click'"),
    '预览容器拦截 hash 跳转时点击仍可切换（已实测）');
  check(`${tag} 跳到主要内容在位`, v3.includes('跳到主要内容'), 'skip-link');

  // 9.4 折叠面板：案件与工作区 / 补充遗漏内容。
  check(`${tag} 案件与工作区折叠面板在位`, v3.includes('<details class="workspace-tools"')
    && v3.includes('<strong>案件与工作区</strong>'), 'workspace-tools details');
  check(`${tag} 人工工具折叠在位`, v3.includes('<details class="advanced-tools" data-manual-tools>')
    && v3.includes('补充遗漏内容（人工选词与规则）'), 'advanced-tools 默认收起');

  // 9.5 配色令牌（对齐 styles.css）。
  check(`${tag} 配色令牌在位`,
    ['--brand-blue: #003452', '--page-background: #f7f5f1', '--focus-blue: #0c447c', '--gold: #C9A96A']
      .every((t) => v3.includes(t)), '品牌蓝/象牙白/焦点蓝/香槟金');

  // 9.6 发布页四分页与相位。
  check(`${tag} 发布四分页在位`,
    ['data-tab="publish"', 'data-tab="sign"', 'data-tab="access"', 'data-tab="recover"']
      .every((t) => v3.includes(t)) && v3.includes('切换标签页不会执行发布或恢复'),
    '发布/签署/授权读取/恢复');
  check(`${tag} 发布后改动可重新检查`, v3.includes('重新检查并生成新版本') && v3.includes('旧版本保持不变'),
    '方案 v2 UI-R04（沿用）');
  check(`${tag} 授权 TTL 为 5 分钟`, v3.includes('授权有效期 5 分钟') && v3.includes('5 * 60 * 1000')
    && !v3.includes('30 分钟'), '方案 v2 UI-R05（沿用）');
  check(`${tag} 复核人标识无默认值`, v3.includes('placeholder="请输入复核人标识"')
    && v3.includes('value=""'), '必填、不预填姓名（UI-R05）');
  check(`${tag} 授权到期清除显示`, v3.includes('本次授权已到期，已清除显示内容'), 'ReleasePanel 文案一致');

  // 9.7 UI-R07：授权正文按 headingOrigin 只显示一次标题。
  check(`${tag} headingOrigin 规则在位`, v3.includes('headingOrigin: first-paragraph')
    && v3.includes('标题只显示一次'), 'UI-R07 授权正文不重复标题');

  // 9.8 长材料与 v2 修正沿用。
  check(`${tag} hidden 不留可见盒`, v3.includes('[hidden] { display: none !important; }'), 'UI-R06');
  check(`${tag} 长材料锚点在位`, v3.includes('187 页') && v3.includes('paper-scroll') && v3.includes('共 18 项'),
    '187 页扫描件 / 18 项清单 / 长文书栏内滚动');
  check(`${tag} 批量为计划+确认两步`, v3.includes('生成批量应用计划') && v3.includes('确认应用计划')
    && v3.includes('btnBatchApply'), 'UI-R01（沿用）');
  check(`${tag} 查看范围与识别策略分离`, v3.includes('查看范围') && v3.includes('不改变识别策略'), 'UI-R03（沿用）');
  check(`${tag} 清单定位联动在位`, v3.includes('data-mark=') && v3.includes('scrollIntoView'),
    '点击条目 → 双栏定位高亮');
  check(`${tag} 冲突分组与指定代称在位`, v3.includes('data-group=') && v3.includes('data-alias='),
    '同名冲突分组、指定代称入口');
}

let failed = 0;
for (const c of checks) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
  if (!c.ok) failed += 1;
}
console.log(`\n${checks.length - failed}/${checks.length} 项通过`);
process.exit(failed === 0 ? 0 : 1);

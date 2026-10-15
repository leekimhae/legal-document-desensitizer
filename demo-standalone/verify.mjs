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

let failed = 0;
for (const c of checks) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
  if (!c.ok) failed += 1;
}
console.log(`\n${checks.length - failed}/${checks.length} 项通过`);
process.exit(failed === 0 ? 0 : 1);

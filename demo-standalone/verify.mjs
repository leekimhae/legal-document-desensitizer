// demo-standalone 自检：单文件自包含、关键板块锚点齐全、虚构数据声明在位。
// 运行：node demo-standalone/verify.mjs ；退出码 0 为通过。
// 说明：本文件是演示目录的附属校验脚本，不属于产品回归测试（不在 TEST_ROOTS 内）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, 'index.html'), 'utf8');

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok, detail });

// 1. 自包含：不得引用任何外部资源（http/https 链接、外链 script/link/img）。
const externalRefs = html.match(/(?:src|href)\s*=\s*"https?:\/\/[^"]*"/gi) ?? [];
check('无外部资源引用', externalRefs.length === 0,
  externalRefs.length ? `发现 ${externalRefs.length} 处：${externalRefs[0]}` : 'script/style 全部内联');

// 2. 四步流程锚点。
const stageIds = ['data-stage="0"', 'data-stage="1"', 'data-stage="2"', 'data-stage="3"'];
const stageMissing = stageIds.filter((s) => !html.includes(s));
check('四步流程区块齐全', stageMissing.length === 0,
  stageMissing.length ? `缺少 ${stageMissing.join('、')}` : '导入/解析识别/律师复核/受控发布');

// 3. 关键板块锚点。
const anchors = ['workflow-rail', 'fileRows', 'routeList', 'catGrid', 'findings',
  'docOriginal', 'docSanitized', 'journal', 'gates', 'releaseBanner', 'assurance-strip'];
const anchorMissing = anchors.filter((a) => !html.includes(`id="${a}"`) && !html.includes(a));
check('关键板块锚点齐全', anchorMissing.length === 0,
  anchorMissing.length ? `缺少 ${anchorMissing.join('、')}` : `${anchors.length} 个锚点全部在位`);

// 4. 虚构数据与演示声明。
check('虚构数据声明在位', html.includes('数据均为虚构') && html.includes('独立演示'),
  '标题栏与演示横幅');

// 5. 12 类敏感类别定义齐全。
const catIds = ['person', 'company', 'court', 'caseNo', 'address', 'account',
  'idNumber', 'phone', 'bankCard', 'email', 'plate', 'uscc'];
const catMissing = catIds.filter((c) => !html.includes(`['${c}',`));
check('12 类敏感类别定义齐全', catMissing.length === 0,
  catMissing.length ? `缺少 ${catMissing.join('、')}` : '12 类全部定义');

let failed = 0;
for (const c of checks) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`);
  if (!c.ok) failed += 1;
}
console.log(`\n${checks.length - failed}/${checks.length} 项通过`);
process.exit(failed === 0 ? 0 : 1);

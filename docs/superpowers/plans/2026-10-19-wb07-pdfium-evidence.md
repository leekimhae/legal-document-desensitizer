# WB-07 PDFium 证据收口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用来源与精确构建绑定的材料判断两个现有 PDFium 二进制的通知覆盖，保留无法证实项。

**Architecture:** 已保存的 83 输入复核保持历史不变；新审计器读取有界、哈希固定的构建/源码/条款覆盖清单，输出逐项判断。先评估证据路线，不能闭合时交付具体缺口和另行自建评审入口。

**Tech Stack:** CPython 3.12.10 标准库、官方 PDFium/pypdfium2 发布及源码材料、SHA-256、unittest。

**Spec:** [已批准设计](../specs/2026-10-19-wb07-dependency-exit-design.md)；整合见[执行主计划](2026-10-19-wb07-docx-worker.md)。状态：计划待审阅，生产实施未开始。

## Global Constraints

- `functionalAcceptance=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`；WB-09 仍未就绪。
- 两个目标固定为 pypdfium2 5.10.1 / PDFium 7891 与 5.13.0 / PDFium 7999；不替换 DLL。
- 官方 wheel 身份、保存 DLL 字节、已收文本、精确构建通知完整性分别判断，不能互相替代。
- 完整超集必须有可追溯的覆盖依据，不能仅因体积更大或文件名含 full 即判定完整；构建配置无法对应的项登记为 unknown。
- 未运行、超时、取消、跳过及未知不得写为通过；材料数量不是许可完整性证明。
- 不以等待上游个人回复为唯一途径，不发送 GitHub/邮件消息，不自动启动自建或模型安装。
- 新证据单独存放，历史收据只读；每项完成的工具/文档改动含测试、本地 commit，不推 GitHub。
- 每个任务按主计划同时更新并明确暂存操作日志与本轮验收记录。

## Review Focus

1. 同版本源码但有效 GN/工具链库并非同次构建：PDF-01 缺绑定仍 unknown。
2. 主 LICENSE 齐但第三方头文件/数据/子目录有例外：PDF-01 未覆盖坐标拒绝 pass。
3. 人为把“有文件/人工勾选完整”变成证明：PDF-01 所有判断从已核摘要和覆盖关系推导。
4. 超集含其他构建文件：PDF-02 逐项说明归属/保守纳入依据，不按总数判完整。
5. 证据合格但 final ZIP 中通知不可达或行为条件未核：PDF-02 保留 release-check，交 REL-01 实际核验。

---

## 文件责任

| Create/Modify | Responsibility |
| --- | --- |
| 新建 `tools/wb07/pdfium_coverage.py` | 只读覆盖校验与固定状态输出；不执行下载包/构建脚本 |
| 新建 `python-core/tests/test_wb07_pdfium_coverage.py`、`tests/product/wb07-pdfium-coverage.test.mjs` | 构建身份/覆盖/路径/摘要/状态负例与标准库 wrapper |
| 新建 `artifacts/WB-07/pdfium-closure-20261019/{inputs.json,coverage.json,pdfium-evidence-closure.json,sources/}` | 新鲜精确来源原文、摘要、覆盖关系与判定；日期是计划命名，不伪写采集时间 |
| 修改 `docs/verification/WB07-重新收口与依赖替换验证-20261019.md`、`docs/操作日志.md` | 实际结果、缺口与明确的下一决策点 |

不改 `tools/wb07/reentry_audit.py` 的固定历史状态以制造“本轮全绿”；新文件依据新证据。sources 只保存必要的有界官方原文，庞大源码归档仅记准确来源/摘要和已核选取范围，不能把选取范围伪称全树审计。

<a id="pdf-01"></a>
### PDF-01：可拒绝不完整输入的覆盖审计器

**Files:** 新建上述覆盖工具、Python 测试和 Node wrapper；人工输入结构定义在工具 docstring 与最小测试 fixture，不额外引入第三方依赖。

**Interfaces:** `evaluate_coverage(root:Path,manifest:dict) -> dict`；CLI `--inputs <path> --coverage <path> --output <new-path>`，先把已核 inputs 与 coverage 组成同一 manifest。输入 build 必须含 `pdfiumBuild,pypdfium2Version,binarySha256,checkout,gnArgs,toolchainInputs`，每个证据引用含安全相对 path/bytes/sha256/origin；覆盖行含 `sourceCoordinate,requiredTextSha256,noticeCoordinate,basisRefs`。输出 `items:dict[str,{status,evidenceRefs,gaps}]`（键为 item id）和 `releaseChecks:list[str]`，所有整体门禁仍 false。

- [ ] 写 `assertEqual(result['items']['actual-build-inputs']['status'],'unknown')`（缺 GN/工具链绑定），`assertEqual(...['exceptional-third-party-coverage']['status'],'unknown')`（缺头文件/数据条款）；匹配的最小合成闭包才允许对应项 pass。`assertRaises(CoverageError, evaluate_coverage,...)` 覆盖摘要替换、路径/junction 越界、重复坐标、伪造 pass 布尔、错 DLL/版本与过大文本。
- [ ] 红测运行 `.runtime/python/python.exe -I -B python-core/tests/test_wb07_pdfium_coverage.py -v`，预期缺新工具/实现 FAIL，保存退出码。
- [ ] 实现 `CoverageError` 和上述接口，复用现有 `checked_file/scoped_file` 的有界摘要检查并补实际 reparse 负例；默认每项 unknown，仅当全部输入与覆盖依据可核对才转对应 pass。算法不能依赖输入自报 `complete=true`；有效 GN 不可得时不推定构建等同。
- [ ] 运行同一 Python 测试与 `node --test tests/product/wb07-pdfium-coverage.test.mjs`，预期全部 exit 0；现有 11 项 reentry 单测仅在复用工具接口有变化时追加，不无理由重复。
- [ ] 明确 `git add -- tools/wb07/pdfium_coverage.py python-core/tests/test_wb07_pdfium_coverage.py tests/product/wb07-pdfium-coverage.test.mjs`，`git commit -m "wb07: validate PDFium build and notice coverage"`。

<a id="pdf-02"></a>
### PDF-02：官方补证、逐项判断与停止条件

**Files:** 新建上述 pdfium-closure 证据目录；更新 WB-07 本轮验收、操作日志与 `test_wb07_pdfium_coverage.py` 的来源绑定案例。

**Interfaces:** 消费 PDF-01 manifest/coverage schema，产出 `pdfium-evidence-closure.json` 给 REL-01。PDFium 7891/7999 的保存 DLL SHA 必须分别等于 `e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e` / `fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e`；最终运行树/包还须重新证明同一字节。

- [ ] 写补证测试：同版本但不同 checkout/GN、缺第三方数据条款、覆盖依据断链均 `unknown`；`assertEqual(report['distributionAllowed'],False)`；`assertIn('delivered-notice-reachability', report['releaseChecks'])`。证据工具成功退出只表示审计执行完成，不代表所有项 pass。
- [ ] 跑红测，仅新增尚未保存来源/覆盖的 fixture 绑定应 FAIL；原始缺口仍可正常输出 unknown，不能以将 unknown 强行设 pass 制造绿测。
- [ ] 从已保存官方资料及必要的官方发布/源码/构建材料定点补取同构建通知、有效构建输入、第三方条款；记录实际采集时间/原 URL/bytes/SHA、保存原文与 diff。对每一 sourceCoordinate 指明所需文本、版权与 notice 位置，对超集余项写归属依据；缺材料如实留 unknown，不联系他人、不大规模拉取/构建。
- [ ] 执行 `.runtime/python/python.exe -I -B tools/wb07/pdfium_coverage.py --inputs artifacts/WB-07/pdfium-closure-20261019/inputs.json --coverage artifacts/WB-07/pdfium-closure-20261019/coverage.json --output artifacts/WB-07/pdfium-closure-20261019/pdfium-evidence-closure.json`，再运行新增来源绑定测试，预期命令 exit 0、每项证据可复算且未升整体门禁。
- [ ] 登记两条分支之一：能证明的项记 pass，并把准确通知位置/行为条件交给 REL-01；仍有 unknown 则交付精确缺口，停止许可收口，不批准分发。后一分支只能另拟固定源码、工具链、GN、通知收集、渲染/坐标/性能回归的自建书面设计，另经审阅才启动，不在本计划追加大构建。
- [ ] 仅暂存新原文/输入/覆盖/报告、相关测试与本轮文档，`git commit -m "wb07: record bounded PDFium coverage decision"`。PDF-02 完成表示补证判断完成；有 unknown 仍不能关闭 WB-07，内部候选与分发许可继续分开。

自审：设计第 6 节与第 7 节许可 DoD 已覆盖；五项 Review Focus 均有对应负例或 REL-01 实包检查。回退只撤新工具/材料提交，原 DLL、83 输入和历史收据保留。

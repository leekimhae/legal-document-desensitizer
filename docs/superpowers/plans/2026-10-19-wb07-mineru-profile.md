# WB-07 MinerU PDF-only Profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用如实命名的 PDF-only 派生运行时移除完整 MinerU Office/Mammoth/cobble 依赖，同时保留实际 CPU OCR 行为。

**Architecture:** 从真实选用的 MinerUClient/Transformers/PDF 组件声明显式根，保留每个上游 wheel 的原 METADATA。产品校验独立 profile，不伪造 `mineru` dist-info；安装探针与实际 OCR 一起迁移。

**Tech Stack:** CPython 3.12.10、基线 MinerU 3.4.5、mineru-vl-utils 1.2.1、torch 2.10.0+cpu、transformers 4.57.6、现有模型和 pypdfium2 5.10.1。

**Spec:** [已批准设计](../specs/2026-10-19-wb07-dependency-exit-design.md)；依赖与最终合并见[执行主计划](2026-10-19-wb07-docx-worker.md)。状态：计划待审阅，生产实施未开始。

## Global Constraints

- `functionalAcceptance=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`；WB-09 仍未就绪。
- 保留原模型、CPU Transformers、`mineru_vl_utils` 和实际 PDF 渲染/图片依赖。
- 不删除或篡改上游 `Requires-Dist` 来假装原包闭包完整；不保留仅满足版本查询的伪造上游 dist-info。
- 不放宽 MinerU 的 Python audit hook；不新增 JS 或 Office 入口，不变更 synthetic-only、置信度、坐标、表格、资产与来源绑定。
- MinerU 原资源合同维持单进程 12 GiB、Job 14 GiB、进程数 2；不误套用普通 DOCX 的 1/2 GiB 限额。
- 锁工具同时校验 profile 根闭包与禁止项；最终打包实际文件、wheel 缓存和嵌套归档中均不得残留 Python Mammoth/cobble。
- 缺模型/准确 wheel 是前置未满足，不能以 mock、静态未命中或仅初始化冒充真实 OCR 通过。
- 不重写旧 T04.x 回执；每个完成任务测试并本地 commit，不推 GitHub，真实原生测试串行。
- 任务提交同时明确暂存主计划规定的操作日志/本轮验收更新；不收取其他工作。

## Review Focus

1. 安装探针仍 import 完整 MinerU：OCR-01 同时迁移 `probe.py` 与 deployment 检查。
2. 只删 wheel 但 closure/SBOM 仍声称原产品：OCR-01 校验显式根、版本身份与原 metadata。
3. 某页/表格路径才延迟 import Office 包：OCR-02 真实 PDF/图片/表格 OCR，并监视实际加载模块。
4. 运行树干净但离线包带旧 wheel/许可证：OCR-01 精确打包成员，最终 REL-01 再检查三个归档。
5. 新锁沿用旧来源证据或失败后残留资产：OCR-02 来源绑定与取消/崩溃排空测试。

---

## 文件责任

| Create/Modify | Responsibility |
| --- | --- |
| 新建 `references/mineru/pdf-only-profile.json` | 独立 profile 身份、基线、显式根、选中模块、移除项与变更工具摘要 |
| 修改 `tools/mineru/{lock,integrity,prepare,bundle}.py` | roots/closure、锁身份、原子安装、准确归档成员 |
| 修改 `tools/mineru/{probe,verify_deployment}.py`、`tools/mineru/install.ps1` | 实际选中模型路径探针、安装/部署校验，移除 ModelSingleton/full mineru 假设 |
| 修改 `references/mineru/{runtime-lock.json,sbom.cdx.json,supplemental-licenses.json,vulnerability-review.json,offline-bundle.json}`、`python-core/requirements-mineru.lock` | 派生身份、真实闭包与许可/来源清单 |
| 修改 `python-core/desensitizer_core/mineru_adapter.py`、`tools/windows/build-mineru-host.mjs` | profile/组件版本检查及其 host pin |
| 修改 `references/mineru/README.md`；按闭包维护 `references/mineru/licenses/` | 安装/能力说明与原始许可；当前无独立 MinerU NOTICE，不假定已有文件 |

现有 prepare 支持 `--source --destination --lock --verify-only`，沿用其不覆盖与同卷暂存/rename。网络维护明确使用 lock 的 `--online-maintenance`；新运行时目标独立，不能现场删当前使用树。

<a id="ocr-01"></a>
### OCR-01：可安装、可核验的 PDF-only 闭包

**Files:** 上述文件责任表；测试更新 `python-core/tests/{test_mineru_lock,test_mineru_integrity,test_mineru_install,test_mineru_bundle,test_mineru_sources,test_mineru_adapter,test_mineru_policy}.py`、`tests/product/mineru-management.test.mjs`；新建 `python-core/tests/test_mineru_profile.py`。

**Interfaces:** 在 `tools/mineru/integrity.py` 定义 `validate_profile(profile:dict,packages:list[dict]) -> None`，供 `validate_lock(lock)` 和 adapter 统一使用。`profileId='case-redactor-mineru-pdf-only-v1'`、`baselineMineru='3.4.5'`；`roots` 是 name→extras，`components` 是实际 package/version。继续使用 `dependency_closure(packages,roots)` 和 `prepare(source,destination,lock)`，输出准确文件树清单。

- [ ] 写 `assertNotIn('mineru', selected)`、`assertTrue({'mammoth','cobble'}.isdisjoint(selected))`、`assertEqual(profile['profileId'],'case-redactor-mineru-pdf-only-v1')`、`assertEqual(originalMetadataSha, packagedMetadataSha)`；closure 缺包/多余包/隐含 Mammoth、伪 dist-info/基线被当实际包版本均拒绝。测试修改 probe import 后不出现 `mineru.backend` 或 `version('mineru')`。
- [ ] 红测运行 `.runtime/python/python.exe -I -B python-core/tests/test_mineru_profile.py -v`，预期当前完整 MinerU 闭包或缺 profile 校验 FAIL。先提供固定 packaging wheel/metadata 测试输入，不能因旧 wheelhouse 缺失算测试完成。
- [ ] 定向记录 `MinerUClient`、adapter、OCR 的真实导入树，保留模型与 PDF/图像组件；初始根集合从 `mineru-vl-utils/torch/torchvision/transformers/pypdfium2/pdftext` 和实际被直接调用组件求闭包，未使用项拒绝。任何需完整 MinerU 的引用必须列出调用处并评审调整，不能直接删 `Requires-Dist`。生成独立 profile 与准确锁/requirements/SBOM/漏洞来源材料。
- [ ] 替换 adapter 与 `tools/mineru/probe.py` 中 full MinerU 版本/ModelSingleton 检查，probe 改用产品同一 `MinerUClient` Transformers 路径；同步 verify_deployment/install 的 profile、路径、锁摘要与 host pin。保留上游源身份；派生名称进入离线包名，bundle 新增不覆盖既有文件的 `--out` 参数，只收准确选择的 wheel/模型/法律材料，清理已退出包副本，不改旧归档。
- [ ] 在新候选目录调用 prepare 并 `--verify-only`；运行 profile 单测与 `node --test --test-concurrency=1 tests/product/mineru-management.test.mjs`，预期 closure/完整性/安装/法律材料测试全 exit 0。安装来源测试新增本代际记录，旧历史仍可回看，不放松摘要断言。
- [ ] 本地提交明确的 profile、源码/工具、requirements/references、测试和新安装证据，`git commit -m "wb07: define honest PDF-only MinerU runtime profile"`；候选模型和 wheel 下载目录不入 Git。

<a id="ocr-02"></a>
### OCR-02：真实 OCR、资源与产物来源复验

**Files:** 更新 `python-core/tests/{test_mineru_adapter,test_mineru_worker,test_mineru_ocr,test_mineru_geometry,test_mineru_scored}.py`、`tests/product/{mineru-adapter,mineru-ocr,mineru-ocr-evidence,mineru-native}.test.mjs`；按新代际更新现有 `tools/acceptance/run-mineru-{native-tree,ocr,quality}.mjs` 的输出选择，不重写旧证据。

**Interfaces:** 消费 OCR-01 profile/lock 和实际 `mineru_adapter.initialize(progress)`/现有 worker 协议，不变更 OCR 返回的文字、页号、框坐标、置信度及内部资产类型。新证据固定到 `artifacts/WB-07/replacement-candidate/ocr/`，含 source/runtime/model/host SHA、命令、exit、资源、清理与 limitations。

- [ ] 增加真实运行断言：`assert.equal(report.profileId,'case-redactor-mineru-pdf-only-v1')`、`assert.equal(report.loadedPythonMammoth,false)`、`assert.equal(report.oldMineruPackageLoaded,false)`、`assert.equal(report.coordinateContractUnchanged,true)`、`assert.equal(report.assetsSourceBound,true)`；原合成扫描 PDF、图片、表格样本逐项维持已有文字/页号/坐标/置信度 oracle，不用输出非空代替质量。
- [ ] 红测仅先跑新增身份/报告契约用例，预期旧证据缺本代 profile/来源字段 FAIL；不为制造红测反复启动重模型。静态前置全过后才准备一次实际 OCR。
- [ ] 构建本代 MineruHost，对同模型/输入执行 `node tools/acceptance/run-mineru-ocr.mjs`、`node tools/acceptance/run-mineru-quality.mjs` 与 `node tools/acceptance/run-mineru-native-tree.mjs`；预期真实推理及取消/超时/崩溃均结束、原资源限额不变、进程树/ACL/profile/临时区归零。输入相同的可共享运行证据，不能重复加载模型只为多份报告。
- [ ] 运行 `node --test --test-concurrency=1 tests/product/mineru-adapter.test.mjs tests/product/mineru-ocr.test.mjs tests/product/mineru-ocr-evidence.test.mjs tests/product/mineru-native.test.mjs`，预期新 profile/真实来源/质量断言全 exit 0；有延迟 full MinerU import 或资产/质量变化立即停止，登记具体模块/差异，回 OCR-01 评审，不以 mock 修绿。
- [ ] 更新本轮验收范围后，仅暂存本任务测试、runner 的必要变更与新证据，`git commit -m "wb07: verify real OCR on PDF-only runtime"`。交给 [REL-01](2026-10-19-wb07-docx-worker.md#rel-01) 核对三个归档；本任务成功不单独准予分发。

回退时一起恢复 adapter、profile/lock、运行树与 MineruHost pin；旧模型、旧包和旧回执保留。自审：设计第 5 节全部有 OCR-01/02 归属，五项 Review Focus 各有对应测试；本计划不包含模型更换、OCR 算法优化或 Office 功能。

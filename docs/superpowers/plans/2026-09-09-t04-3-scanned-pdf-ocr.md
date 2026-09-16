# T04.3 扫描 PDF OCR Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development. Python worker 与 Main/native 的职责明确分开，由主任务完成集成和验收；执行已获批准。

**Goal:** 页面图像、表格和段落均可回到原 PDF 页码与坐标。
**Architecture:** 固定本地 MinerUClient + AppContainer/Job；Main 提供最小路径授权并验证全部产物。只允许列入哈希策略的合成 PDF，正式案件门禁保持。
**Tech Stack:** TypeScript/Zod、C# Win32、Python 3.12、MinerU 3.4.5、固定 PDFium/Pillow。
**Spec:** `docs/superpowers/specs/2026-09-09-t04-3-scanned-pdf-ocr-design.md`

## Global Constraints

- 不改 T04.1 安装树、锁、模型和离线包。结果 `productionReady:false`。
- 原生限制沿用单进程 12 GiB、作业 14 GiB、最多 2 进程、CPU 50%。执行最多 840000 ms。
- 授权仅限当前已导入输入和当前 job 输出；无网络 capability，不接受外部模型、程序或 URL。
- 仅本地 Git commit，不推送；保留用户 WPS 锁文件。每个新增行为先写回归并确认失败，再实现。

### Task 1: Python OCR 与 worker

Files: 新增 `python-core/desensitizer_core/mineru_ocr.py`、`python-core/tests/test_mineru_ocr.py`；修改 `mineru_worker.py`、`test_mineru_worker.py`，如确有需要最小修改 `mineru_adapter.py`。

Interfaces: `ocr(params,progress)` 返回 spec 中 OCR result；`normalize_blocks` 负责严格块转换；worker 接受 `mineru.ocr` 并保留初始化协议。主任务提供 `references/mineru/ocr-policy.json` 与 TS/native。

- [x] 写测试：字面期望 bbox `[20,40,100,120]` 在 200×200 图像中对应归一化 `[.1,.2,.5,.6]`；矩阵 `[1,0,0,-1,10,210]` 得 PDF 四角 `[30,170,110,170,110,90,30,90]`。拒绝 NaN、越界、反向框、重复 ID；表格移除脚本/事件/外部链接；不伪造单元格坐标。
- [x] 运行 `python-core/tests/test_mineru_ocr.py`，确认缺少实现导致失败。
- [x] 实现固定页渲染、PDFium 仿射矩阵、两步识别、paragraph/table/image 产物、严格相对路径、manifest 最后写入。政策按 sourceSha256 allowlist；输入文件身份及哈希先验，输出目录身份检查复用路径模块，不允许链接。
- [x] 扩展 worker 帧、进度、结果校验及取消/超时；运行 OCR/worker/adapter Python 测试并记录。子任务不提交共享工作区，主任务集成后提交。

### Task 2: Main/native 契约与完成收据

Files: `desktop/shared/ocr-contract.ts`、`desktop/shared/sidecar-contract.ts`、`desktop/electron/ipc/sidecar-codec.ts`、`desktop/electron/sidecar/mineru-ocr-service.ts`、`desktop/native/SidecarHost.cs`、`tools/windows/build-mineru-host.mjs`，对应 `tests/product/mineru-ocr.test.mjs`。

- [x] 测试 `ocrSchema.safeParse` 对坐标/矩阵/页码/相对路径/重复 ID 的拒绝；跨方法结果、伪完成收据、产物篡改和超预算拒绝。
- [x] 实现 schema、native 固定 OCR request/result、Main grant/检查/撤权/恢复/完成收据。初始化仍使用旧结果及阶段。
- [x] 导出 schema，构建固定宿主，运行定向回归。

### Task 3: 真实验收与交付

Files: `tools/acceptance/run-mineru-ocr.mjs`、`tools/office/build-ocr-fixtures.py`、`references/mineru/ocr-policy.json`、`tests/fixtures/T04.3/`、`artifacts/T04.3/`、`docs/verification/T04.3-扫描PDF-OCR验收.md`。

- [x] 生成只有图像层的中文扫描样例，人工核查图像及预期区域；策略仅列合成样例 SHA-256。
- [x] 无网络 AppContainer 中实际调用模型。断言段落文字、表格内容、图像块和原页坐标，输出叠加图检查；实际取消/超时及清理回收均验收。
- [x] 独立审查 Python task 和最终全部变更，修复重要问题；只在变更影响时重测。
- [x] 静态、构建、schema、全部产品/Demo 回归通过；更新状态、验收、操作日志并本地提交。

## 执行裁定与进展

Ruling: 用户已批准方案并要求开始，设计文档为已批准方案的具体化，不新增等待确认。沿用本机安装目录，在新功能分支实施，避免复制大型固定运行时。
Ruling: SDD 的 bash 辅助脚本在 Windows 环境以等价的本地文件操作实现；任务分工与审查留在本计划对应的临时目录，不另建用户任务。
Preflight: Task 1 生产 JSON / Task 2 验证 JSON，字段以 spec 为准；Task 1 Worker / Task 2 C# 帧共享 method/result；Task 3 消费两者，先集成再运行。未发现互相矛盾。Python 子任务只改 Python 文件，主任务只改 TS/C#/策略/验收。

Task 1: Python 实现和回归 30/30 通过；实际 PDFium 旋转/裁剪坐标另外 2/2 通过。Task review 未发现额外 Python 路径绕过，但真实首次识别触发 0xC0000005；进入独立受限诊断，暂不把 OCR 标为完成。
Task 2: 主进程产物/契约 4/4、原生 OCR 请求拒绝 1/1 通过。独立审查发现准备阶段未纳入授权时限、清理中取消仍可能落完成收据、裁片尺寸未与 bbox 校验；交由独立修复子任务先补回归。
Ruling: manifest 上限收紧为 1 MiB，保持 NativePathBroker 现有读取限制；Markdown/图片仍 32 MiB，总产物 256 MiB。规格已同步，超限必须失败，不能截断。

Task 2 review fixes: 授权续期、清理中取消、裁片尺寸三项均通过独立复审。最终审查追加清单计入 Main 总体积的回归，红测失败、修复后通过。
Ruling: 禁用验收脚本的 --resume，旧通过记录不能改写为当前代码的证据；历史兼容验收独立存档，最终静态/构建与全部回归重新执行并检查期间源代码不变。
Ruling: 推理图像预算固定为 728×728 / 529984 像素，保持进程限制与原图坐标。固定 helper/processor 无模型回归通过，真实两页推理正在复验。首次失败和单页近内存上限诊断保留，不把推测写成已证实根因。
Ruling: Markdown 转义阻止原始文本创建外部图片/链接/引用；原始 block.text 保持完整。标题、列表和强调标记的显示语义仍由 Markdown 消费端解释，该非阻断显示限制留待复核界面实施，不宣称 Markdown 是逐字排版复本。

Ruling（覆盖此前 728 像素裁定）: 728 像素两页运行虽然正常退出，峰值 10825760768 字节，但第一页无块、第二页产生错误区域，未通过既定文字/区域验收。恢复原 1036×1036 版面及 1605632 像素预处理预算；改验证固定 Torch/Transformers 支持的 CPU SDPA 计算路径。保持模型权重、输入、预期区域和验收阈值不变；失败证据单独归档。

最终进展：SDPA 真实两页识别、取消/超时、初始化兼容、产物哈希/区域与人工叠加图核查均通过；核心源代码冻结且独立复审通过。全量 308 项初次 305 通过，过期路径/Agent 证据补跑后两项复验通过。仅任务书状态检查因文件 EBUSY 待完成。待用户保存关闭文档后运行 `.runtime/t043-work/update-roadmap.mjs`，复验 Demo 任务书与项目导航，记录最终验证结果并本地提交。不得删除用户 WPS 锁文件，不重复已经通过的模型/全量回归。

收尾：用户于 2026-09-10 确认关闭任务书，更新成功；任务书/Demo 与导航 12/12 通过。结合原全量及已刷新证据的定向复验，308 项均已通过。源代码哈希保持与真实验收一致，进入本地提交，不推送。

# 候选 10（Candidate 10）设计与 WB09 正式收口实施计划

日期：2026-11-27
基线起点：候选 09 冻结产品源码 `35d420c971d8abcc2ef9ee9efdf7cc2119b46d32`、工程收口提交 `fcbb30ad`（520/520 既有五轨回归 + 153/153 C05/WB07 回归全通）。
状态：**设计规划完成，待用户拍板 3 项关键决策（D1–D3）后开新分支实施**。

## 目标与红线

- **唯一目标**：产出全新可验证的**候选 10**便携包，一次性闭合候选 09 独立终验（[WB08-WB09-候选09独立终验结论-20261127.md](../../verification/WB08-WB09-候选09独立终验结论-20261127.md)）遗留的全部 4 块门禁（WB07 许可与 NOTICE、客机 C02 B09、客机 C03 环境/拒网/六格 DPI、同版正式 G/full 与生产 OCR 放行），最终具备签发 WB09 的真实证据。
- **硬红线**：
  1. 候选 09 全部历史归档、原 ZIP、49 个历史案件与 7 个发布目录保持只读冻结，绝不覆盖或篡改；
  2. 候选 10 必须在独立新分支（建议 `codex/candidate-10-wb09-release`）开发与出包，并绑定全新的 ZIP/清单/产品源码身份；
  3. 严禁放宽既有安全边界（AppContainer、PathBroker ACL、B07 撤销/过期/换版、fail-closed 校验）；
  4. 正式 G、正式 full、以及任何 GitHub 推送均须用户另行明确授权。

---

## 实施前须拍板的 3 项决策（D1–D3）

| 决策项 | 选项 A（推荐 / 彻底闭环） | 选项 B（折中 / 需书面豁免或法务签认） | 影响工作包 |
| --- | --- | --- | --- |
| **D1 · WB07 依赖处理** | ① 按 [DOCX Worker 计划](2026-10-19-wb07-docx-worker.md) 切 Mammoth.js 彻底移除 `cobble`；② 合并双套 PDFium（7999+8149）为单套并按 [PDFium 补证计划](2026-10-19-wb07-pdfium-evidence.md) 受控自建 | 保留现状由法务书面签认 `cobble 0.1.4`、官方 `BUILD_LICENSES` 与 `delvewheel` 改名 `msvcp140-*.dll`；仅先随包交付全套 `THIRD-PARTY-NOTICES.md` | WP-01 |
| **D2 · 中文安装路径与长路径** | 在 `SidecarHost.cs` / `PathBroker.cs` / 启动脚本修复 260 字符限制与中文安装根，彻底满足 C03 原始要求 | 仅修复 260 字符限制，中文安装根改为正式文档声明“仅支持 ASCII 安装路径”并在 WB09 书面豁免 | WP-03, WP-05 |
| **D3 · 生产 OCR 放行范围** | 解除 [ocr-policy.json](../../../references/paddle/ocr-policy.json) 的 4 份合成扫描 PDF 白名单，补齐真实扫描件质量回归与不可读页 fail-closed 处理，开放生产案件使用 | 保持仅面向内部/受控试点，不解除 `productionReady: false` | WP-04, WP-06 |

---

## 六个工作包（WP-01 ~ WP-06）

### WP-01 · WB07 合规打包与 NOTICE 随包交付
- **涉及文件**：
  - [tools/portable/profile.mjs](../../../tools/portable/profile.mjs)
  - [tools/portable/build-portable.mjs](../../../tools/portable/build-portable.mjs)
  - [references/licenses/THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md](../../../references/licenses/THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md)（升级为候选 10 正式 `THIRD-PARTY-NOTICES.md`）
  - [contracts/acceptance/wb07-9-unknowns-resolution-matrix.json](../../../contracts/acceptance/wb07-9-unknowns-resolution-matrix.json)
- **实施内容**：
  1. 在 `APP_ROOTS` / `FULL_ONLY_ROOTS` 纳入包根 `THIRD-PARTY-NOTICES.md`、`references/markitdown/{NOTICE.md,sbom.cdx.json,licenses/}`、`bce-python-sdk` Apache-2.0 原文及 `.runtime/paddleocr-cpu/models/LICENSE`（含三份官方模型 SHA-256 归属表）。
  2. 在 `使用说明.txt` 生成逻辑中明确声明运行前置：`Windows 10/11 x64`、系统内置 `.NET Framework 4.8`、`Microsoft Visual C++ 2015–2022 Redistributable (x64)`，并提供 `THIRD-PARTY-NOTICES.md` 路径索引。
  3. 按 **D1** 决定执行 `cobble` 移除、双套 `PDFium` 去重及 `delvewheel` / OpenSSL 1.1.1 处置。
- **验收标准**：候选 10 ZIP 经 `audit-license-composition.mjs` 全量重扫后，包内 `candidateWideNotice` / `markitdownNotice` / `modelSpecificLicenseNotices` 全部由 `ABSENT` 转为 `PRESENT` 且摘要匹配；新增打包可达性测试全过。

### WP-02 · C02 / B09 受控前置观察点（不弱化安全边界）
- **涉及文件**：
  - [desktop/electron/release/protected-material-job.ts](../../../desktop/electron/release/protected-material-job.ts)
  - `desktop/electron/sidecar/host-transport.ts`、`desktop/native/SidecarHost.cs`
  - `tools/wb08/b09-*` 客机编排器与 `tests/product/wb08-b09-*.test.mjs`
- **实施内容**：
  1. 在 `runProtectedMaterialJob` 创建动态 `jobId` / `lease` 之后、`lease.apply(sid)` 与 `host.prepare` 之前，提供受控、仅在验收观测模式显式启用的同步预检回调/事件输出（仅输出脱敏后的 `jobId`、目标路径与 PID/创建时间，绝不泄露文档正文或绕过 ACL 隔离）。
  2. 独立安全复审确认默认生产运行零开销、零绕过、无法被恶意进程注入利用。
- **验收标准**：本机单元与管理员 ETW 回归全过（含既有 207 项 + 4/4 ETW）；满足 [客机 B09 执行手册](../../verification/WB08-C02-P3-适配器复审与客机B09执行手册-20261125.md) 全部前置契约。

### WP-03 · 长路径与中文安装路径加固
- **涉及文件**：
  - `desktop/native/SidecarHost.cs`、`desktop/native/PathBroker.cs`、`tools/windows/build-*.mjs`
  - `tools/portable/build-portable.mjs`、`tools/portable/portable-start.mjs`
- **实施内容**：
  1. 为四个 `.NET Framework 4.x` 原生宿主补齐 `longPathAware` 应用清单（或显式长路径处理），消除深目录 `PathTooLongException`（260 字符上限）。
  2. 若 **D2 选 A**：排查并修复 `start-portable.cmd`（`chcp 65001` / UTF-8 参数传递）、`SidecarHost.cs` 编码、PaddleOCR / OpenCV 非 ASCII 路径读取，确保中文安装根（如 `C:\测试安装\法律文书脱敏助手`）可完整自检、导入、OCR 与发布。
- **验收标准**：本机深路径（>260 字符）与中文安装根自动化冒烟通过，无 `HOST_IO` / `ISOLATION_REQUIRED`。

### WP-04 · 生产 OCR 策略与质量回归（按 D3 执行）
- **涉及文件**：
  - [references/paddle/ocr-policy.json](../../../references/paddle/ocr-policy.json)
  - `python-core/desensitizer_core/paddle_ocr.py`、`python-core/desensitizer_core/ocr_quality.py`
- **实施内容**：
  1. 若 **D3 选 A**：解除 4 份合成扫描 PDF 的硬编码 SHA-256 白名单，替换为面向真实案件扫描件的通用离线 OCR 策略与不可读页/低置信度页显式告警（fail-closed，不静默丢页）。
  2. 补充多版式合成/脱敏扫描件质量回归测试与 `MineruHost.exe` 完整性绑定重编。
- **验收标准**：OCR 质量回归全过；`MineruHost.exe` 哈希绑定与 `便携清单.json` 一致；打包产出候选 10 完整 ZIP。

### WP-05 · 客机环境调整与候选 10 串行实测（C01 + C02 + C03）
- **前置环境调整（`DESKTOP-NTBK127`）**：
  1. 为 VM 添加/启用具备有效防火墙 Profile 的**仅主机（Host-Only）虚拟网卡**，搭配受控本地不可出网测试端点（用于实证 `WSAEACCES` / WFP 阻断）；
  2. 调大 VM 虚拟显示器分辨率，使物理屏可容纳最大 `2880×1620` 窗口外框；
  3. 准备无 `Python 3.10.11 x64` 等开发依赖的干净普通用户环境（或独立快照）。
- **串行执行顺序（单次运行账本 + 保护快照）**：
  1. **C01 · B07 复验**：按候选 10 新身份在客机普通会话跑一次自动化 UI 驱动验证（A1/A2/A3/G4 全通，`VERIFIED / CLOSED / exit 0`）。
  2. **C02 · B09 客机实测**：用 WP-02 观察点串行运行两次真实 `Main`，保存 PID/创建时间/recovery root/Native job 帧与退出证据、重启后旧访问拒读与 ACL/profile/lease/journal 清理回执，取得 `VERIFIED`。
  3. **C03 · 环境、拒网与六格 DPI**：采齐 7 规则直接拒绝证据（`WSAEACCES`/WFP）、真实 `125%` 和 `150%` × 三分辨率六格原图、普通窗口 `launch` 与 `auxiliary` 业务回执、干净机与中文安装根（按 D2）回执，确保 `verify-evidence-pack.mjs` 退出 `0`。

### WP-06 · 同版正式 G → 正式 full → WB09 独立终验签发
1. 备齐四格式正式输入（将 `REPRODUCIBLE_NOT_STAGED` 的正式 PDF 落盘并核对摘要）。
2. 绑定候选 10 同版 C01 + C02 通过回执，在取得用户**单次正式 G 明确授权**后按限额执行最多 1 次 init + 1 次正式 G。
3. 正式 G 通过后，核对 full 队列与预算，取得用户**单次正式 full 明确授权**后执行 1 次同版 full。
4. 刷新 WB09 交接索引与校验器，交由全新上下文独立审阅复跑全套回归与原件核验，签发 `distributionAllowed=true`、`productionReady=true`、`wb09Signed=true`。

---

## 依赖拓扑

```mermaid
flowchart LR
  D["用户拍板 D1/D2/D3"] --> WP01["WP-01 WB07 合规打包"]
  D --> WP02["WP-02 C02/B09 观察点"]
  D --> WP03["WP-03 长路径/中文安装"]
  D --> WP04["WP-04 生产 OCR 策略"]
  WP01 --> BUILD["构建候选 10 ZIP"]
  WP02 --> BUILD
  WP03 --> BUILD
  WP04 --> BUILD
  BUILD --> WP05["WP-05 客机 C01/C02/C03 串行实测"]
  WP05 --> WP06["WP-06 正式 G -> full -> WB09 独立终验"]
```

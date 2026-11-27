# WB08 C05：WB07 九组 UNKNOWN 核查与 NOTICE 草案（2026-11-27）

日期：2026-11-27。对象：冻结候选 09（源码 `35d420c971d8abcc2ef9ee9efdf7cc2119b46d32`，原 ZIP SHA-256 `52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30`）。

## 边界声明

- 本次**不修改**产品源码（`desktop/`、`python-core/` 零差异）、不修改原 ZIP、不改写历史审计文件 [composition-license-audit.json](../../artifacts/WB-08/c05-wb07-20261125/composition-license-audit.json)。
- 因为候选 09 ZIP 已冻结且包内尚未打入 `THIRD-PARTY-NOTICES.md` 与缺失许可原文，**候选 09 的 `distributionAllowed=false`、`productionReady=false`、`wb09Signed=false` 保持不变**。
- 本次产出面向**候选 10 打包与法务终签**的完整核查矩阵 [wb07-9-unknowns-resolution-matrix.json](../../contracts/acceptance/wb07-9-unknowns-resolution-matrix.json) 与候选级通知草案 [THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md](../../references/licenses/THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md)。

## 九组 UNKNOWN 逐组核查结论

| # | 原始 UNKNOWN 组 | 当前状态 | 核查结论 | 候选 10 闭合动作 |
| --- | --- | --- | --- | --- |
| 1 | `PDFIUM_7999_COMPOSITION` | 需受控自建或法务签认 | `pypdfium2 5.13.0`（BSD-3/Apache-2.0）+ PDFium 7999（`pdfium-binaries`，含 16 份 `BUILD_LICENSES`），预编 DLL 缺构建参数/静态链接密码学绑定 | 与 8149 去重合并为单套；按 [PDFium 补证计划](../superpowers/plans/2026-10-19-wb07-pdfium-evidence.md) 受控自建或由法务签认官方 `BUILD_LICENSES` |
| 2 | `PDFIUM_8149_COMPOSITION` | 需受控自建或法务签认 | `pypdfium2 5.15.2` + PDFium 8149（`sourcebuild-toolchained`，含 37 份跨平台超集 `BUILD_LICENSES`），缺 Windows x64 精确 GN/链接绑定 | 同上，建议候选 10 仅保留一套 PDFium |
| 3 | `COBBLE_MAIN_LICENSE` | 溯源已查清，待候选 10 处理 | `mwilliamson/python-cobble 0.1.4` 在 PyPI/conda-forge/FreeBSD/AUR 均标为 `BSD-2-Clause`，但上游仓库与 wheel 自身未附独立 `LICENSE` 文件 | **推荐**：按 [DOCX Worker 计划](../superpowers/plans/2026-10-19-wb07-docx-worker.md) 切 Mammoth.js 彻底移除 Python `mammoth`/`cobble`；或取得法务接受 |
| 4 | `MARKITDOWN_NOTICE_DELIVERY` | 溯源已清，待候选 10 打入包 | 仓库已有 `references/markitdown/{NOTICE.md,sbom.cdx.json,licenses/}`（含 `markitdown` MIT、`flatbuffers` Apache-2.0、`magika` Apache-2.0 原文），仅未由 `build-portable.mjs` 打入 ZIP | 修改 `tools/portable/build-portable.mjs` 随包交付 |
| 5 | `PADDLE_MODEL_LICENSE_BINDING` | 溯源已清，待候选 10 打入包 | 三份官方模型（`PP-OCRv6_small_det`、`PP-OCRv6_small_rec`、`PP-LCNet_x1_0_textline_ori`，均来自百度官方 BCEBOS `paddlex/official_inference_model/paddle3.0.0/`）经官方 PaddleOCR/PaddleX 文档与模型卡确认均为 **Apache-2.0** | 在包内 `.runtime/paddleocr-cpu/models/LICENSE` 与根 `THIRD-PARTY-NOTICES.md` 写入 Apache-2.0 原文及三模型 SHA-256 归属表 |
| 6 | `MAGIKA_MODEL_NOTICE_DELIVERY` | 溯源已清，待候选 10 打入包 | `google/magika 0.6.3` 源码与 `standard_v3_3/model.onnx`（SHA-256 `fe2d2eb4...`）均受 Google **Apache-2.0** 许可覆盖；本地已有 `references/markitdown/licenses/magika/LICENSE` | 在候选 10 打入 `licenses/magika/LICENSE` 与根 `THIRD-PARTY-NOTICES.md` |
| 7 | `RUNTIME_NATIVE_COMPOSITION` | 成分已全量清点，有 3 项合规动作 | **124 个 Python 包中零强传染（GPL/AGPL）**；查出 **6 项弱传染 LGPL**（`crc32c`、`python-bidi`、`autocommand`、`shapely/geos*.dll`、`opencv_videoio_ffmpeg4100_64.dll`、`paddle/libs/libquadmath-0.dll`）、**2 项 MPL-2.0**（`certifi`、`tqdm`）、GCC Runtime Exception（`libgcc_s_seh-1.dll`/`libgfortran-3.dll`）、Intel ISSL（`mklml.dll`/`libiomp5md.dll`）、`bce-python-sdk 0.9.79`（Apache-2.0，缺 dist-info LICENSE）；另发现 **OpenSSL 1.1.1（Python 3.10.11）已 EOL** 与 **`delvewheel` 改名 `msvcp140-*.dll`** 合规提示 | 打入 `bce-python-sdk` Apache-2.0 与 LGPL/MPL/ISSL 通知；法务确认 `delvewheel` 改名 `msvcp140-*.dll` 处置方案；评估将 Paddle Python 从 3.10.11 升级以脱离 OpenSSL 1.1.1 EOL |
| 8 | `NATIVE_PREREQUISITES` | 机制已查清，待文档与授权核验 | 四个自研原生宿主（`MineruHost`/`SidecarHost`/`PathBroker`/`SecretPrompt`）全部由 `Framework64/v4.0.30319/csc.exe` 编译为 x64 `.NET Framework 4.x`，**不随包重分发任何 `.NET` 运行时**，依赖 Windows 10/11 系统自带 .NET Framework 4.6–4.8。VC++ 运行库需遵守 Microsoft Visual Studio REDIST 条款（须持有有效 VS 许可且不得修改/重命名 DLL） | 在 `使用说明.txt` 明示系统前置（Windows 10/11 x64 + 系统 .NET Framework 4.8 + VC++ 2015–2022 Redistributable x64）；核验 VS 许可并评估移除 `delvewheel` 改名 DLL 改用官方 `vc_redist.x64.exe` |
| 9 | `FINAL_NOTICE_OBLIGATIONS` | 草案已就绪，待候选 10 随包交付与终签 | 已起草覆盖全栈的 [THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md](../../references/licenses/THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md)（含归属、LGPL/MPL 源码链接与非代言条款） | 候选 10 将正式版 `THIRD-PARTY-NOTICES.md` 打入包根，在 `使用说明.txt` 和应用“关于/许可”界面可达，并在法务终签后放行 |

## 关键发现摘要

1. **无强传染（GPL/AGPL）阻断**：全包 124 个 Python 包中 0 个 GPL/AGPL，不存在必须开源主程序源码的传染风险。
2. **4 组仅差“打包落盘”**：`MARKITDOWN_NOTICE_DELIVERY`、`PADDLE_MODEL_LICENSE_BINDING`、`MAGIKA_MODEL_NOTICE_DELIVERY`、`FINAL_NOTICE_OBLIGATIONS` 的上游许可均已核清且草案已备齐，在候选 10 接入 `build-portable.mjs` 即可闭环。
3. **3 项新暴露的实务合规要点**（此前笼统压在 `UNKNOWN` 下，现已精确显性化）：
   - 6 项 LGPL 动态库/组件（`crc32c`、`python-bidi`、`autocommand`、`shapely/geos`、`cv2/ffmpeg`、`paddle/libquadmath`）需在 `THIRD-PARTY-NOTICES.md` 中保留 LGPL 条款与上游源码链接，并维持动态链接/可替换形态；
   - `delvewheel` 哈希改名的 5 份 `msvcp140-*.dll` 与 Microsoft REDIST “不得重命名”条款存在张力，建议候选 10 与法务确认或改以官方 `vc_redist.x64.exe` 作为系统前置；
   - Paddle 侧嵌入式 Python 3.10.11 携带已 EOL 的 OpenSSL 1.1.1（`libcrypto-1_1.dll` / `libssl-1_1.dll`），虽离线运行但建议候选 10 评估升级。
4. **剩余两项硬决策（留给候选 10 / 法务）**：`cobble 0.1.4`（建议按现有计划换 Mammoth.js 清除）与双套 `PDFium` 7999/8149（建议去重为单套后受控自建或由法务签认官方 `BUILD_LICENSES`）。

# WB-07 组合许可来源核定（2026-10-10）

结论：SymPy 1.14.0 的实际聚合 SPDX 可以记录为 `BSD-3-Clause AND MIT`。pypdfium2 5.13.0 的实际 Windows 许可清单与相同 DLL 的官方构建原文完整一致；复杂通知应按本报告定义的 LicenseRef 保留。5.10.1 的实际 wheel 使用了较旧的原文快照，其中 ICU 新增通知缺失，原文完整性仍未关闭。

本报告核定来源及许可适用范围，不是法律意见，也不证明所有分发条件已经履行。没有修改产品源码、契约或已验收 ZIP，没有安装或执行下载物，没有全验收、Git commit 或推送。`distributionAllowed=false`、`formalAcceptance=false`、`productionReady=false`、`closed=false`。

两个 pypdfium2 的许可门禁均保持 `unknown-blocked`。LicenseRef 仅作为精确原文证据索引，不用于消除未知或将门禁转绿。5.13.0 的原文清单一致性与组合条件/通知义务全部满足是两个不同结论。

## 来源与精确身份

仅定点读取当前 fullzip 的中央目录，以及许可、元数据、版本、DLL 和少量源码成员。完整逐项的 bytes、SHA256、路径、官方 URL 与适用归属见 [机器报告](composite-license-review.json)、[原始实际证据](actual-evidence.json)、[wheel 比对](wheel-comparison.json)、[Windows 构建比对](build-match-analysis.json)。

| 组件 | 实际 PDFium | 官方 Windows wheel SHA256 | 实际 DLL SHA256 |
| --- | --- | --- | --- |
| pypdfium2 5.10.1 | 151.0.7891.0 | `58da5b51fb7884c7d21a05062ab13edb011d1a08dfd9694f3d5d685df62796b9` | `e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e` |
| pypdfium2 5.13.0 | 153.0.7999.0 | `47dcca2a8d507b5fd24f94c3c9d48fb379430f097bc20f01beff6c963ffbcedb` | `fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e` |

两份官方 wheel 的 58 个定点许可、元数据、版本、DLL 成员全部与当前包匹配。两份官方普通 Windows PDFium 发布档的 DLL 也分别逐字匹配。发布档 SHA256 为 7891=`1a5b95fde0eb446a5709ffc4a2e6691fa2b5ace224cee20dddd16c110c5ce60e`；7999=`55329d5cb5de8a379a2fc563106492d7f385a1f795d18970922c71f708f9fbb4`，均核对 GitHub 官方 asset digest。

原始来源：[5.10.1 PyPI](https://pypi.org/pypi/pypdfium2/5.10.1/json)、[5.13.0 PyPI](https://pypi.org/pypi/pypdfium2/5.13.0/json)、[7891 Windows 发布档](https://github.com/bblanchon/pdfium-binaries/releases/download/chromium/7891/pdfium-win-x64.tgz)、[7999 Windows 发布档](https://github.com/bblanchon/pdfium-binaries/releases/download/chromium/7999/pdfium-win-x64.tgz)。原文件与收据全部保存在本目录。

## pypdfium2 的适用范围

以下为本地保存官方原文件的 **1-based 行号**，不使用网页抽取器压缩后的行号。官方 [5.10.1 README](https://raw.githubusercontent.com/pypdfium2-team/pypdfium2/5.10.1/README.md) L947–963 和 [5.13.0 README](https://raw.githubusercontent.com/pypdfium2-team/pypdfium2/5.13.0/README.md) L889–904 分别要求区分自身双许可、文档 CC-BY-4.0、PDFium 和其构建依赖，并要求二进制分发携带对应原文；libgcc 要按实际构建核查。

实际 `pypdfium2/__init__.py` L1–2 明确为 `Apache-2.0 OR BSD-3-Clause`，两版本源成员均与官方 wheel SHA 匹配。README L947/L889 与这些源码头共同支持自身双许可。文档、示例及包内 METADATA 的 README 描述对应 CC-BY-4.0；不将 CC-BY-4.0 改认作运行代码许可。

两份官方发布档 `args.gn` L3–4 明确 `pdf_enable_v8=false`、`pdf_enable_xfa=false`，L8 明确 `target_os="win"`。它们的 `VERSION` 与实际 `version.json` 均对应上表。5.10.1 上游 `setup.py` L175 使用宽泛 `BUILD_LICENSES/**`；5.13.0 L171–178 可选择对应平台的 tarball 原文目录。

5.10.1 的 31 个实际许可文本中，3 份为自身/文档原文，16 份在匹配的普通 Windows 构建通知清单中存在对应项，另外 12 份不在该 Windows 清单中：Android 3 份、musl 2 份、V8/XFA 7 份。保留这些原始附件，不把其存在推断为 Windows 链接依赖。特别地，`BUILD_LICENSES/v8_xfa/simdutf.txt` 虽在 V8 目录，实际与普通 Windows 发布档的 `licenses/simdutf.txt` 对应，必须计入 Windows 通知。

5.13.0 的 19 份原文（自身/文档 3 + Windows 构建 16）全部适用当前的原文清单记录；Windows 16 份 raw SHA 均与 7999 发布档一致。

## 已识别表达与完整原文

| 原文 | 可以明确记录的标识或处理 |
| --- | --- |
| pypdfium 源码；文档 | `Apache-2.0 OR BSD-3-Clause`；`CC-BY-4.0`，按范围分列 |
| `pdfium.txt` | `BSD-3-Clause AND Apache-2.0`，采用上游 REUSE L69–70 所述保守 AND；不宣称已证实 OR |
| `abseil.txt` | `Apache-2.0` |
| `fast_float.txt`、`lcms.txt`、`simdutf.txt`、发布档 `LICENSE` | `MIT`；最后一份归属 PDFium binary builder |
| `freetype.txt` | `FTL`，保留完整原文并核对二进制文档致谢 L116–119 |
| `libopenjpeg.txt`、`libtiff.txt`、`zlib.txt` | `BSD-2-Clause`、`libtiff`、`Zlib` |
| `agg23.txt` | 原始 AGG 2.3 定制许可，定义 LicenseRef，不改成新版 AGG 或 GPL |
| `icu.txt` | Unicode V3 与完整第三方通知束；定义 LicenseRef，不将源文件/构建脚本条款直接赋给整个 DLL |
| `llvm-libc.txt` | Apache-2.0 + LLVM-exception L2/L208–223，另有 legacy UIUC 文本 L237–278；完整 LicenseRef 保留全部，内部对象归属未断言 |
| `libjpeg_turbo.ijg`、`libjpeg_turbo.md` | 完整 IJG README 和 API 范围声明保留为 LicenseRef；识别 IJG、BSD-3-Clause、Zlib，但不删除其原始适用说明 |
| `libpng.txt` | 版本 2 与历史版本 1 通知并存；完整 LicenseRef 保留，不凭关键字吞掉历史原文 |

[机器报告](composite-license-review.json) 为每个 LicenseRef 给出精确原文件、bytes、SHA256、来源发布档及归属，且为两个版本分别生成有效形式的 `AND` 聚合记录。该记录保留真实原文；它不代替 ICU 内部文件/数据/脚本或 LLVM legacy 对象的逐项许可适用判定，也不宣称纯标准 ID 表达已全部闭合。标准 ID 的名称由 SPDX 官方列表核对，例如 [FTL](https://spdx.org/licenses/FTL.html)、[libtiff](https://spdx.org/licenses/libtiff.html)、[libpng-2.0](https://spdx.org/licenses/libpng-2.0.html)、[LLVM exception](https://spdx.org/licenses/LLVM-exception.html)。

## 5.10.1 尚需补充的原文

5.10.1 官方 wheel 与当前包的许可原文一致，但与相同 DLL 的 7891 Windows 发布档并非都一致。12 个 raw 差异中，6 个在 CRLF/LF 规范化后相同；剩余是原文/版权/版本或注释格式差异。`pdfium.txt` 的主要差异是 BSD 部分 `//` 注释前缀；这不被报告为许可变化。

需要保留并关联官方实际构建原文：PDFium builder `LICENSE` 的版权年份，`libpng.txt` 的版权年份，`zlib.txt` 的版本/版权，`lcms.txt` 的版本/版权，尤其 `icu.txt` 的新增完整第三方通知。ICU L436–460 新增 nlohmann/json MIT；L464–495 新增 `aclocal.m4/pkg.m4` GPL-2.0-or-later 与 Autoconf 例外；`config.guess` L499–525 亦明确限定构建脚本及例外。不得据这些构建脚本通知或 musl 通知认定整个 Windows DLL 是 GPL，也不得删掉完整 ICU 原文。

当前包未包含这些 7891 完整更新原文，故 5.10.1 的 `originalCompletenessClosed=false`。本报告仅将原文下载保存为来源证据，没有更换 DLL、升级依赖或重建验收包。后续应将对应完整原文作为来源明确的附件补充，在新候选中重新核对发布门禁。

FTL 原文要求二进制文档说明使用了 FreeType；IJG 原文 L143–145 要求文档中的 IJG 致谢。应定点核对最终 NOTICE 实际是否满足。本次没有将这些履约条件标成通过。

## SymPy 1.14.0

[SymPy 专项报告](sympy/sympy-composite-license-report.json) 保存 26 个官方来源成员与两 runtime 共 52 个实际成员的 SHA256、CRC/长度比对，聚合表达为 `BSD-3-Clause AND MIT`。官方 [1.14.0 LICENSE](https://raw.githubusercontent.com/sympy/sympy/1.14.0/LICENSE) 与两 runtime 主原文逐字一致（7885 bytes、`07a5e9819f727b4986ad2829c7a29a6320d42575f720eb24d71b7fef573a0286`）。

主项目 L1–28、Diofant 移入补丁 L32–63、multipledispatch L67–97 都是 BSD-3-Clause；LaTeX 解析 L132–153 是 MIT。两 runtime 的 multipledispatch 各 9 个成员、LaTeX 各 14 个成员均与官方 wheel 逐字匹配。LaTeX 独立 MIT `LICENSE.txt` 是 1075 bytes、`007bc30a58fa40a996e772047120de4eaf31f5110e4f9c3b5f93fcdfbe2eaca1`。

PyDy 示例 L101–128 同为 BSD-3-Clause，实际和官方 wheel 中该示例目录均无成员；仍保留主许可全文。Diofant 逐文件补丁归属未核定，不影响已明确的聚合 BSD-3-Clause 与 MIT。AUTHORS 仅作为保留的通知/来源证据，不据作者字段推断许可。

## 验证范围

已执行证据本地重哈希、官方 wheel/current archive 定点成员 CRC/长度/摘要比对、两份匹配 DLL 的构建档原文核对，以及 SymPy 子树独立核验；均退出 0。可重跑本目录 `write-report.mjs` 和 `sympy/verify-sympy.mjs` 做离线证据验证。没有运行产品验收，因此这里的通过仅指本报告明示的来源证据范围。

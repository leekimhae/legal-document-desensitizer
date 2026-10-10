# pypdfium2 5.14.0 静态升级候选核查（2026-10-10）

结论：**只能列为待验证升级候选，不能列为许可问题已解决。** 本次静态核查未升级、安装、改运行时或锁、构建；候选证据的本地存档提交不推进 WB-07 许可收口。

## 候选身份与来源

- [PyPI 最新元信息](https://pypi.org/pypi/pypdfium2/json) 确认最新为 5.14.0；[同版元信息](https://pypi.org/pypi/pypdfium2/5.14.0/json) 给出的 Windows x64 wheel 上传时间为 `2026-10-04T15:19:16.302350Z`，未撤回。
- [官方 Windows x64 wheel](https://files.pythonhosted.org/packages/00/dc/ca7874924c9cfd701ad53f89529968523790e70473e0b71e834668316148/pypdfium2-5.14.0-py3-none-win_amd64.whl)：3,947,280 字节，SHA-256 `149fd5c6397b8df8bf7911a93506eff0be874f877afe7ac936cf5d37d21a6a06`，实际下载与 PyPI 摘要一致。
- wheel 内 `pypdfium2_raw/version.json` 为 PDFium `156.0.8076.0`、`origin=pdfium-binaries`、`flags=[]`。
- [官方 PDFium 8076 发布](https://github.com/bblanchon/pdfium-binaries/releases/tag/chromium%2F8076) 的 tag 绑定 builder commit `f2e9a1c45bb17b85b540abf1af30146ef65416ac`。
- [官方 Windows x64 PDFium 归档](https://github.com/bblanchon/pdfium-binaries/releases/download/chromium/8076/pdfium-win-x64.tgz)：3,826,721 字节，SHA-256 `808d36da9bc5a3104315fb307c80998121f565ee53953633bf33e80d7429e5ac`，实际与 GitHub asset digest 一致。
- wheel 与归档内 `pdfium.dll` 均为 SHA-256 `69f1e860f6742fbaafcc4db80e785eec9a4ee0da36ea6d1dc0867ea0f18baea6`；因此已绑定到同一实际 DLL，而非只依赖版本名称。

## 许可材料没有证明缺口被修复

[精确 builder 提交的 08-licenses.sh](https://raw.githubusercontent.com/bblanchon/pdfium-binaries/f2e9a1c45bb17b85b540abf1af30146ef65416ac/steps/08-licenses.sh) SHA-256 为 `25944e0d3c02d595283dd1cbde7b4aefdbece6e88eed919d00c3805590742724`。

脚本行 10 用 `[a-z0-9_-]*` 提取 `third_party` 名称，所以 `libc++` 会截成 `libc`；行 79–81 将 `libc` 放在 IGNORE 分支。脚本没有 `compiler_rt` 的复制分支；未知名称仅 WARNING，因此不能说 compiler-rt 许可已收集。更准确的区别是 libc++ 被截断后忽略，compiler_rt 未处理并警告。

新 wheel 有 15 份 `BUILD_LICENSES`，全部与官方归档对应原文逐字节一致；包括 `llvm-libc.txt`，没有 libc++ 或 compiler-rt 对应的独立材料。与仓库 MarkItDown 5.13.0 的 16 份 Windows 构建许可比较，**没有新增名称，只有 `libtiff.txt` 移除，保留的 15 份内容全部未变**。不能将 llvm-libc 文件的存在等同于 libc++/compiler-rt 实际组成及许可完整性被证明。

本次只验证关键构建脚本和实际归档，没有重新展开 8076 全部 DEPS、构建日志或静态链接闭包；因此没有证明这些组件已经不在新版 Windows 二进制中，也没有证明整个新构建许可集合完整。原上游/旧版缺口不因候选下载而解除。

## 项目版本约束

| 通道 | 项目直接锁 | 上游依赖约束 | 升级影响 |
| --- | --- | --- | --- |
| MarkItDown | `python-core/requirements-markitdown.lock:29` 固定 5.13.0 | pdfplumber 0.11.10 要求 `pypdfium2>=5.9.0` | 包级范围允许 5.14.0；仍需独立维护更新锁、许可/来源、SBOM、离线制品及受影响验证。 |
| MinerU | `python-core/requirements-mineru.lock:59` 固定 5.10.1 | mineru 3.4.5 允许 `>=4.30.0,<6.0.0`；**pdftext 0.7.1 固定 `==5.10.1`** | 不能单独升级 pypdfium2；需先评估匹配 pdftext 候选或有维护依据的适配方案，再验证完整依赖闭包。 |

约束来自既有 `references/mineru/runtime-lock.json`、`references/markitdown/runtime-lock.json` 的指定包记录；工具 `tools/mineru/lock.py` 会验证完整包级依赖闭包，故绕过 pdftext 固定声明不是正常可复现升级。现有锁与安装文件未改。

## 建议验证顺序与边界

1. 先取得 8076 对应 Windows 构建的实际 libc++/compiler-rt 组成或排除证据，以及精确版本原文/版权与分发条件；当前静态证据不足时保持待验证。
2. 许可闭环后，先单独评估 MarkItDown 候选；MinerU 同时评估 pdftext 兼容版本及其新增变更，不直接覆盖 DLL。
3. 获得实际更换授权后再更新锁/哈希/许可附件/SBOM/漏洞检查与离线制品，并运行相应 PDF 路由、文字提取、页面图像/OCR、取消/清理与打包验证。
4. 新候选绑定新来源与验收，不继承原运行时或 WB-07 包验收。静态检查通过不表示产品验收、可分发或生产就绪。

证据：`download-summary.json`、`builder-summary.json`、`license-list-comparison.json`、两份 `*-pypdfium-requirements.json`。验证由 `verify-static.py` 对缓存原文和归档执行，不调用网络、不导入下载包。**实查 40/40、失败 0、进程 exit 0**，见 `static-verification.json` 与 `static-verification.log`；这只证明已抓取的候选静态证据内部一致，不证明构建许可闭环。

首次 WindowsApps Python 别名不能启动及首次沙箱网络 `WinError 10013` 分别保留在 `initial-tool-failure.json`、`initial-fetch-failure.json`；随后仅用标准库原生静态下载。没有执行下载的构建脚本、Python 模块或 DLL。

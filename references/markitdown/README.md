# T03.1 MarkItDown 固定依赖与适配器

固定 `markitdown[docx,pdf]==0.1.7`，CPython **3.12.10 / Windows x64**。35 个 wheel（71,240,144 字节）和 4,211 个原始文件全部绑定 SHA-256。只允许 DOCX、TXT、HTML、文字型 PDF。

## 离线准备

已有仓库和 `.runtime/python` 基础运行时的机器，将依赖离线包解压到仓库根目录，然后在根目录运行：

```powershell
.runtime/python/python.exe tools/markitdown/prepare.py
node --test tests/product/markitdown-adapter.test.mjs
```

ZIP 是依赖覆盖包，不是可双击的完整应用安装包；不含 Python 基础运行时、Node 或 Electron。`offline-bundle.json` 记录 ZIP 及全部成员哈希。离线包内的 `references/markitdown/` 包含锁、SBOM、NOTICE、许可证和漏洞复核。

T03.2 接线后，运行时默认入口仍检查全部祖先路径。受控 worker 另使用仅限 AppContainer 与 Job Object 的固定安装根边界：原生宿主验证并锁定安装根之外的祖先，Python 完整校验安装树内部的链接、文件清单和 SHA-256。该方式不要求管理员修改系统目录权限。依赖版本保持不变；运行时接线代码有变化时，重新构建离线包并以 `offline-bundle.json` 的当前哈希为准。

准备工具不访问网络、不调用 pip、不执行 wheel 代码或安装脚本、不修改 Python 的 `_pth`。依赖先解到继承安装父目录 ACL 的暂存目录，校验全部文件后一次重命名发布。已有目标必须逐文件匹配；不自动修复或覆盖异常树。进程中断可能留下内部 `.markitdown-staging-*`，但不会出现半安装目标；重新准备会创建新的暂存目录。清理旧暂存目录需确认无活动准备进程。

## 内部接口

```python
from desensitizer_core.markitdown_adapter import convert_document
result = convert_document(document_bytes, "docx")
# result.markdown, result.format, result.source_sha256, result.adapter_version
```

由可信启动代码把 `python-core` 加入模块搜索路径。首次转换要求固定、隔离模式的嵌入式 Python；校验完整依赖树后才加载指定模块。拒绝用户/系统 site、提前导入的依赖、额外文件/目录、链接和哈希不一致；禁止写入 bytecode，不执行 `.pth` 或 `sitecustomize`。安装目录须由可信宿主管理，不能让解析进程或不可信账户修改。Python 内部校验不是对恶意同进程代码的沙箱，也不保证校验后的并发替换安全。

上游包初始化会导入所有转换器、Magika 和 ONNX，后者可触发 Windows 平台探测命令。本适配器以私有模块命名空间加载未修改的四个转换器源文件及其相对依赖，跳过上游两个 `__init__` 分发入口；不会导入 MarkItDown 通用分发器、Requests、Magika、ONNX、Azure/OpenAI/YouTube SDK。保留上游必要的完整包依赖闭包，并不代表启用它们的全部能力。

API 只接受不可变 bytes 与格式枚举；不接受路径、URL、客户端、插件、外部工具或额外参数。文档中的链接可以保留为 Markdown 文本，不抓取资源。DOCX 外部关系只允许 HTTP/HTTPS/mailto 超链接，禁止 DTD/实体、穿越、链接、重复/大小写碰撞、文件目录碰撞、宏及超限解压。输入上限 16 MiB；DOCX 最多 2,048 成员、64 MiB 展开量、单成员 16 MiB、压缩比 200；输出上限 32 MiB。

T03.3 适配器版本为 `markitdown-0.1.7/t03.3-v1`，上游版本和依赖保持固定。DOCX 回归覆盖段落、两级标题、编号/项目列表、普通表格、强调、链接、中文扩展字符与换行；修订、跨列/纵向合并单元格及 altChunk 明确拒绝，避免静默丢失结构。TXT 接受严格 UTF-8（含 BOM）及带 BOM 的 UTF-16 LE/BE，将 CRLF/CR 统一为 LF，保留空行和制表符；无声明的传统中文编码与 UTF-32 拒绝。HTML 另接受 meta charset 或 Content-Type meta 显式声明的 GB18030/GBK/GB2312，统一按 GB18030 解码；冲突、未知声明和非法字节拒绝。验证后统一 UTF-8 传入转换器，来源 SHA-256 始终对应原始字节。

HTML 使用严格结构转换，最大解析嵌套 128 层，允许少量未闭合标记，但大量省略结束标签也可能触发深度限制。过滤 script/style；空白 TXT、无可转换内容的 DOCX/HTML 不作为成功结果。回归夹具位于 `tests/fixtures/T03.3`，全为合成内容。导入仅对前 64 KiB 做格式识别并要求 HTML 文档标记；HTML 片段只覆盖适配器接口，完整编码与结构检查在隔离进程内进行。

T03.4 的当前适配器版本为 `markitdown-0.1.7/t03.4-v1`。PDF 在隔离进程中逐页检查（最多 200 页）：非空白字符少于 12、异常字符比例达到 2%、字母/数字比例低于 30%、长文本单字符占比达到 60%、或页面图像面积之和达到页面 65% 时转交 MinerU；无文字但有图形的页也转交。空白页不使其他合格页面失败，全空文档转交。最终 Markdown 再检查乱码和文字数量，保留不足原文本层 70% 或转换器失败时转交。指标是保守启发式，不等于 OCR 置信度或法律内容正确性证明；可能误转少字页面及大图插图。加密、损坏、超页数/资源限制明确失败，不自动绕过。

低质量 PDF 返回空 Markdown 与 `mineru_request`，包含来源 SHA-256、固定原因和各页纯数值指标；worker 原子生成内部 `mineru-request.json`，Main 独立校验后作为持久待处理请求。它不生成 `document.md`，不向管道发送原文或路径。`SidecarService.pendingMineru(workspaceId)` 在恢复后枚举并验证请求，交给后续 P04 固定版本消费者。当前 MinerU 运行时/模型尚未安装，状态严格为 `pending-runtime`；本次自动转交到内部收件队列，不声称已执行 OCR，也不自动联网下载模型。

返回的 Markdown 仍是**内部原文**，不能授予 Agent 或自动写入发布区。T03.2 提供 Main 的授权 I/O、无网络 AppContainer、Job Object、受控通信、超时与取消；T03.3/T03.4 验收上述结构、编码及 PDF 质量路由。目前没有新增解析 UI 入口。

## 升级与复核

联网仅允许显式构建维护过程，不能在产品首次运行或处理文档时自动执行。当前 wheel 来源与精确哈希见 `runtime-lock.json`。

1. 在独立候选 wheelhouse 中解析新版本，仅选择 `docx,pdf`；不要使用 `[all]`。构建 Python 可使用 pip 的 `download --only-binary=:all: --platform win_amd64 --python-version 3.12 --implementation cp --abi cp312`，不安装到产品基础运行时。
2. 复核上游源文件/API、额外依赖和许可证；更新维护工具中的预期版本与适配器命名空间，再用有 packaging 的构建 Python 执行 `tools/markitdown/lock.py --refresh-metadata`。该命令显式联网核对官方 PyPI wheel SHA-256 和已知公告，不执行包代码。
3. 生成新版本独立依赖目录；切换前先用旧宿主完成恢复和清理，关闭全部作业，再更新原生宿主的固定运行时/恢复目录并重新构建 `SidecarHost.exe`。运行全部转换/拒绝/隔离进程/离线重建测试与产品回归，更新 SBOM、NOTICE、制品清单和验证记录后提交，保留上个版本的 Git 与离线制品以便回滚。
4. 本地执行 `.runtime/python/python.exe tools/markitdown/bundle.py` 重建依赖 ZIP；复制二进制包时同时携带对应哈希清单。

## 供应链复核记录

`vulnerability-review.json` 对 35 个精确版本查询了 PyPI JSON 的已知漏洞字段，查询结果均为空；这是时点查询，不是无漏洞证明，升级和正式发行前需重新扫描。未把 T00.3 的候选源提交当作本次发布源码；本次 MarkItDown 发布标签 v0.1.7 对应提交 `fd239d5d2be43d9b68329730206b9312c7d5a388`，实际使用文件以官方 wheel SHA 与成员哈希为准。

31 个包的许可证/通知来自原 wheel。MarkItDown、Magika、FlatBuffers 的缺失许可证从对应固定官方提交补入；Cobble 0.1.4 的 wheel 和发布仓库均未附独立 LICENSE，其原始 README 明确声明 BSD-2-Clause，已保留该原文及 SPDX 标准模板，未自行编造上游版权声明。补充来源与 SHA-256 见 `supplemental-licenses.json`。原生依赖的随包许可证/第三方通知也原样保留。

本适配器源文件是产品自有代码；转换器源文件未修改，外部 SDK 未安装。依赖目录含上游默认依赖的模型/原生二进制，均包含在原始 wheel 和逐文件哈希中，不动态下载、不加载 Magika 模型。

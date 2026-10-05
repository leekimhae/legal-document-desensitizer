# T04.1 MinerU 固定版本与离线部署

本包只提供 **Windows x64 / CPU 的独立 Python、MinerU 依赖和固定 VLM 模型**。本任务安装完成不表示产品已经能执行 OCR：T04.2 接入隔离进程，T04.3 验收扫描材料的页码、坐标和识别结果。既有 PDF 待处理队列继续保持 `pending-runtime`。

**当前状态为 `restricted-maintenance-only`，`productionReady=false`。** Accelerate、PyTorch、Transformers 三个包存在 11 条原始公告（合并别名后 8 个问题），完整内容原样保留在 `vulnerability-review.json`。本包没有宣称修复这些漏洞，也没有批准生产使用。唯一受限探针强制 OS 禁网，只允许逐文件哈希匹配的固定单文件 safetensors/Qwen2VL 模型；不接受案件、用户模型、分片检查点、训练恢复、PT2/JIT 输入或保存模板。详细适用性、配置拒绝规则和后续门禁见 `advisory-policy.json`。MinerU 3.4.5 要求 Transformers <5，不能把公告所需的 5.x 修复版本直接替换进当前锁而仍声称兼容。

## 固定内容

- CPython 3.12.10 embedded；MinerU 3.4.5，官方 wheel 原样保留。
- PyTorch 2.10.0+cpu、torchvision 0.25.0+cpu、Transformers 4.57.6；共 85 个精确 wheel。依赖闭包按 Windows x64 / Python 3.12.10 的标记及递归 extras 检查。
- `opendatalab/MinerU2.5-Pro-2605-1.2B`，revision `bff20d4ae2bf202df9f45284b4d43681555a97ed`，13 个文件共 **2,328,028,720 字节**。主权重 SHA-256：`abf8681ca63b8dec7b67de257af47b821f179442f72998d0696ae2ed9232a5f0`。
- `runtime-lock.json` 固定压缩制品、模型、配置、词表及展开后的每个文件。`requirements-mineru.lock` 是带哈希的依赖记录；目标机器的安装工具不运行 pip。

## 安装方法

1. 复制 `mineru-3.4.5-vlm-cpu-win-x64-offline.zip` 和同名 `.sha256` 文件；以可信交付记录中的 SHA-256 核对 ZIP。来源可信是前提，同一来源的一对可改清单和文件不能自行证明身份。
2. 将 ZIP 完整解压到一个普通用户可写、没有目录链接的新目录，建议使用短路径，例如 `D:\MinerUOffline`。支持中文路径。不要把下载缓存或用户旧环境混入其中。
3. 双击 `Install.cmd`，或在 PowerShell 中执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install.ps1`。引导器先核对固定锁和官方 Python 压缩包，再验证引导解释器全部文件，然后运行无网络安装器。
4. 成功后运行环境位于 `.runtime\mineru-3.4.5-cpu`，含 `python`、`packages`、`models`。它不修改系统 PATH、用户 Python、现有 MarkItDown 环境或用户 MinerU 配置。安装器重复运行时仅验证已存在目标；遇到缺失、损坏、多余文件就拒绝，不覆盖修复。
5. 独立复验：`.runtime\bootstrap-python-3.12.10\python.exe tools\mineru\prepare.py --verify-only`。项目维护者也可用既有 `.runtime\python\python.exe` 调用同一脚本。

安装器只读取 `.runtime/mineru-artifacts`，不访问索引、不执行安装脚本、不运行 `.pth`、不下载缺失模型。先验证全部来源制品，保持同一文件句柄读取，解压到同卷暂存目录，按锁校验整树后才重命名发布。失败不会启用半安装目标。进程被强制终止可能遗留 `.mineru-3.4.5-cpu.staging-*`；确认没有活动安装进程后可删除这些临时目录。上一份可用环境保留。

## 首次安装空间

本配方来源制品合计 **2,606,212,526 字节（约 2.61 GB）**：模型 2,328,028,720、85 个 wheel 267,050,200、Python ZIP 11,133,606。首次产品运行不产生下载流量。

安装后 **25,764 个文件，共 3,230,830,454 字节（约 3.23 GB）**；引导 Python 另占 22,501,299 字节。精确记录见 `runtime-lock.json → totals.installedBytes`；ZIP 实际字节数及 SHA-256 见外部 `offline-bundle.json` 和 `.sha256`。安装时须同时容纳已解压的来源制品、完整的目标暂存树、引导 Python，以及保留在同盘的 ZIP。暂存树重命名为最终环境，不再复制一份。保留来源制品、引导器和 ZIP 的新安装合计约 8.5 GB，建议预留 **至少 12 GB 可用磁盘**；若保留上一版本回滚副本，还需另外加上该版本的安装占用。NTFS 分配单元、杀毒扫描及系统缓存会使磁盘实际分配与文件字节和不同。

维护期的分段缓存属于构建工作目录，不进入离线发行包。大模型以 ZIP64 封装，避免单成员 2 GB 限制；外层采用不重复压缩的方式，安装空间和包内容更易核对。

CPU 基线不要求安装 CUDA。模型加载探针使用 float32，会使约 2.3 GB 权重在内存中展开；建议至少 16 GB 内存。这是部署建议，CPU OCR 吞吐和生产资源限额仍由 T04.2/T04.3 实测确定。

## 许可、来源与安全边界

wheel 的上游许可证、NOTICE 与原生第三方通知随原 wheel 保留；缺失文件的补充原文、固定提交或 sdist 来源、SHA-256 见 `supplemental-licenses.json` 和 `licenses/`。MinerU 的自定义许可证与 Apache 全文、固定模型卡及 Apache 全文均在包内。需要对外发行或提供在线服务时，应按随附 MinerU 原文条款复核实际用途与适用条件；本安装验收不替代该判断。

`sbom.cdx.json` 记录 85 个依赖、Python 和模型；`vulnerability-review.json` 是固定版本的官方 PyPI 元数据时点查询，不是全面无漏洞保证。源包包含但本产品尚未启用的云端/HTTP SDK不等于允许外发数据。pipeline、vllm、lmdeploy、S3 extras 未选择；不把模型仓库 Python 或 pickle 权重作为执行入口。

后续受控适配器必须设置本地模型目录、`MINERU_MODEL_SOURCE=local`、`HF_HUB_OFFLINE=1`、`TRANSFORMERS_OFFLINE=1`、`trust_remote_code=False`、`local_files_only=True`，并使用既有进程级网络拒绝。此次探针在 OS 网络拒绝环境中检查本地 CPU 模型加载，Python audit hook 只作附加防护，不能替代产品沙箱。安装完整性是相对于可信锁的校验，不防恶意管理员在校验后并发更换运行时。

## 升级与回滚

维护期才允许联网；`acquire.py --online-maintenance` 固定获取模型/Python，`fetch_ranges.py` 为大制品提供分段运输，每段和完整 SHA-256 均须通过。`lock.py --online-maintenance` 核对 wheel 官方来源、Windows 依赖闭包、补充许可证与模型，并生成新清单。不得在产品运行时执行这些维护工具。

升级须在新的制品和运行时目录进行，重新审核模型格式、依赖、许可证及联网行为，运行离线重建和模型加载验收后再切换；不得只改版本号或沿用旧哈希。回滚使用对应 Git commit、旧离线包及旧锁。安装管理目前不会自动切换产品的 PDF 队列。

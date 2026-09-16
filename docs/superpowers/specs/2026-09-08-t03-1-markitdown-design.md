# T03.1 固定依赖与适配器

用户已确认本设计并授权实施。范围只覆盖 T03.1。

固定 MarkItDown 0.1.7，选择 docx、pdf extras；TXT、HTML 使用基础依赖。为 CPython 3.12 / Windows x64 生成精确版本、wheel SHA-256、来源、完整文件清单、NOTICE、CycloneDX SBOM 和漏洞复核记录。依赖置于独立目录，保持 T01.1 嵌入式 Python 文件清单不变。准备工具只从本地 wheelhouse 安装，联网获取为显式维护操作。

适配器只接收 bytes 和 docx/txt/html/pdf 枚举，直接调用四个指定转换器；不创建 MarkItDown 通用分发器，不发现第三方 entry point，不暴露 URL、云客户端、LLM、ExifTool 或任意 kwargs。缺少依赖、哈希不一致、额外文件、链接或不允许的格式一律拒绝。DOCX 预检拒绝危险 ZIP 路径、重复成员、链接及超限压缩内容。

转换返回私有 Markdown 和输入 SHA-256，不自行读写案件路径；T03.2 再通过已有最小路径授权和 AppContainer 接线到受控进程。禁止把本次 Python 层验证当作操作系统网络隔离。T03.3/T03.4 承担完整格式质量回归和 PDF 路由。

验收：真实四格式转换，错误格式/参数拒绝，模拟网络与客户端创建即失败，离线依赖重建及篡改拒绝，现有测试回归。完成后本地 git commit，不推送。

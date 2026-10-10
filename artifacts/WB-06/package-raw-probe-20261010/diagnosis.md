# WB-06 包失败诊断与原现场恢复

2026-10-10 按用户接续及有界编排修复确认执行。产品代码、运行时锁、原宿主和原失败回执未修改。formalAcceptance=false、closed=false；新的实际包与完整最终门禁尚待运行。

正确大端原宿主 prepare 探针返回 HOST_IO、exit 2、signal=null，无 prepared、无 worker请求。stdout/stderr 与退出信息先保存再解析，单独生成了自有 journal。原首次启动失败码 ISOLATION_REQUIRED 不提供底层异常位置，不能声称已捕获原首次失败的调用栈。

同宿主 Framework64 csc 编译目标的只读 v2 primitive 证明：两条实际 Unicode 路径与原输入逐字相等，长 268/266，默认 UseLegacyPathHandling=true、BlockLongPaths=true；Path.GetDirectoryName/File.GetAttributes 都抛 PathTooLongException。按锁内 25,764 项路径核对，只有两项达 260 字符。宿主 VerifyTree 必对完整清单路径调用 GetDirectoryName，因此此安装根存在确定的准备障碍；仍不定位原首次 throw。仅改 AppContext 开关没有使所有属性/ACL接口成功，不采用该办法。最初 primitive 输出存在控制台编码损失，v1 文件保留，精确路径结论以 v2 为准。

用户批准：复用已构建 ZIP、短前缀独立临时根、保留原隔离/缓存/清理门禁、补反例，再执行包及完整最终门禁；旧现场通过原 host.recover 处理，必要时仅对两个自有运行时文件临时同父目录短名后还原。两锁共 29,975 项，在当前实际 Temp 父目录使用 w-<六字符>，最长预测 254，完整新包验收尚未证明通过。

恢复前明确核对原 installRoot/installKey、原宿主哈希、两文件 regularfile/父目录 realpath/identity/大小/哈希/DACL、原生进程 0；原两 SID 不在这两个文件的 ACL 中。随机临时名最初长度仍超限被独立审查发现，在实际操作前修正为 w6-<8hex>.py；新增长度/越界反例先红后绿。改名前落盘 exact rename-plan，每次改名保存状态；纯注入测试证明第一还原失败仍尝试第二文件，最终回执保存。root 最终纯测试 11/11、exit 0。

实际短名后，同编译 default primitive 的 parent/attributes/ACL/enumeration 全通过。原宿主在原 installRoot 下串行恢复原 eea8c1e7 与诊断 c91ea2b7 两条 journal，各 recovered jobs=1、exit 0、signal=null、stderr 0，记录由宿主删除。两文件已恢复原名，file ID、大小、哈希及 DACL 完全相等，原宿主/运行时锁字节未变。profile 查询器初版将“已删除 profile”的 folder 查询错误当通用异常，原错误日志保留；v2 只接受 HRESULT FILE_NOT_FOUND/PATH_NOT_FOUND 等明确状态，且按原已记录系统派生 profile 路径逐项实查 lstat ENOENT。两个原 profile 均消失，两个文件无自有 SID ACE。

保全了自有失败 Temp 内全部非运行时现场及嵌套缓存：195 文件、674,032 字节 ZIP，逐项 SHA256/大小/CRC 与现场相等；包运行时本身由实查 ace66b6d…原 ZIP 保留。精确检查自有根路径/身份、全树无 reparse/sidecar journal 后，仅删除 wb05-final-temp-g6FkJJ 及其嵌套缓存 library-cache-Pp7mw7。原失败 isolated 回执仍 removed=false/cacheRemoved=false，没有回填；另存 cleanup-receipt。30,642 文件/3,852,357,397 字节旧 Temp 清理完成；原生进程 0，两个 profile 物理路径 absent。

恢复及清理后 1,319 项产品/测试/工具/生成来源逐项等于已验证修复候选，inventory SHA256 0159a9adb37797f157b76e37960203fe20ee378b90f1e26cce2c6d910df46b55。两个可维护状态文档不在该来源清单内。后续实际包必须使用新运行目录，不覆盖 7fea/07873 失败现场记录，不能继承旧 b10 全量读数或将这些定点观察称为完整验收。

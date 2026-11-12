# WB08 R2 payload materializer 独立审查

日期：2026-11-12。范围：只读审查 `tools/wb08/materialize-final-r2-payload.mjs` 与 `tests/product/wb08-final-payload-materialize.test.mjs`，按实际依赖定点查看 `tools/portable/zip-read.mjs`、`zip-write.mjs`；只新增本审查报告和合成验证记录，不修改实现、共享测试或主文档，不提交 Git。

## 结论与分级

- P0：未发现。
- P1：在下述限定用途和非恶意并发前提下，未发现阻止当前 R2 baseline 物化的缺陷。
- P2：初审发现一项失败诊断缺口，已独立复现；实现者修复后完成局部补审与定向验证，已关闭。当前没有未关闭的 P0/P1/P2。
- P3：身份与验证口径必须保留下面的有限保证；不把复制时摘要检查写成落盘后重新逐文件读取，也不把路径元数据核对写成源 fd 身份核对。

### [P2，已关闭] 残留主日志会在新输出创建后阻断，且没有本次结构化失败收据

位置：`materialize-final-r2-payload.mjs:218–225`，失败收据捕获范围在 `:290–295`。

`mkdirSync(outputRoot)` 之后的 `openSync(materialize-files.jsonl, 'wx')` 位于 `try` 之前。若调用者提供全新输出但复用已有 `materialize-files.jsonl` 的日志目录，调用会以 EEXIST 失败，保留新建输出目录和原日志，却不生成本次 `FAILED_STAGE_PRESERVED` 收据；若目录已有旧收据，它也仍是旧记录。因此，读者不能只凭固定路径收据存在就判断本次任务结果，必须绑定调用路径/退出码/时间与收据中的 outputRoot。

复现：本审查合成验证 `stale main log rejects without a new structured failure receipt`。断言 EEXIST、新输出目录存在、原日志原字节保留、本次 receipt 不存在，全部成立。无写入源文件、无静默 fallback、无误报成功。建议后续在创建输出前预检整组日志路径，或把首次日志创建纳入本次失败记录机制；保持拒绝覆盖和既有证据保留。当前 05 已通过这一步，故该项不是当前执行的阻塞条件。

补审：修订版 `:187–191` 在任何输出目录创建前拒绝 8 个本工具保留日志名，抛出 `LOG_COLLISION <name>`；`:226–231` 将 fileLog 的 wx 打开放入 try，并在尚未打开时保持 `fileLogClosed=true`，防止 catch 误关未定义句柄。新增共享回归 `wb08-final-payload-materialize.test.mjs:74–81` 验证旧日志原字节保留且新输出不存在。独立执行该项 1/1，通过；另独立检查 8 个日志名，每个均 LOG_COLLISION、输出未创建、旧字节未变，8/8，通过。因此该项按非恶意并发前提关闭。创建输出以后的一般日志打开错误仍由 catch 保留失败收据；不额外声称消除了恶意并发竞争。

本次补审实现 SHA256 `28885ed6620cbecb25b2ffcfd085fc59c3f70c2954bad399a5a757f56b64d2d0`；共享测试 SHA256 `6ecc9b8216fa3cf93fa6b08f9c4dae45dbb589e54c1ddf15510c1944dcdbcfe8`。当前 05 使用初审版进程内代码且已通过日志创建步骤，使用清洁日志根，因此无需为此启动前置修复中断或重跑复制。该描述由调用方提供，不作为本审查对实际05完成情况的证明。

## 已核对的边界

以下源码行号对应初审哈希；补审仅新增上述日志预检及 fileLog try 范围，后续定位行号随之移动（loader 修订版从 `:305` 开始）。未改动内容复制、ZIP_CORE、manifest 或输出清单逻辑。

1. 生产入口从固定小型 audit ZIP 读取原始 manifest，并核对 7,231,783 B、30,452 entries 和 SHA256 `1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b`（`:299–305`）。通用 API 的 manifest pin 由可信调用者提供；生产硬钉定由 loader 完成。
2. manifest 路径拒绝绝对路径、反斜杠、控制字符、Windows 特殊字符/设备名、空段、点段和尾随点/空格；拒绝大小写折叠后重名及文件/祖先冲突（`:25–32,162–172`）。固定 manifest 不包含由测试动态提供的任意路径。
3. 输出必须是 allowedOutputRoot 的严格子路径，已有输出拒绝复用；日志不得在输出内部。源/输出交叠和输出内部 carrier 来源被拒绝（`:173–197,214–221`）。已知 C→E 项目根别名先显式验证并规范化；Main 的 Electron 仅从既定 `node_modules/electron/dist` 解析，且实际目录仍须位于 Main 根内（`:204–216`）。
4. carrier map 与 verification 的 mapSha256 绑定，4279 条既有映射不由本工具改写。258 条 zod 派生 carrier 只取可信 manifest 的 dependency 行，限定 `node_modules/zod/`、唯一 ZIP 成员、成员 bytes 和 CRC；实际解压仍须通过可信行 SHA256（`:306–320`）。本次独立执行的 loader 测试核实 4279+258 数量及原 manifest SHA；未重跑大 archive 全体内容核验。
5. carrier 优先于 Main；每条 carrier 必须与可信 manifest 的 path/bytes/SHA 对应，ZIP 成员路径另行校验（`:189–202`）。Main 不在载体集合时才使用 Main 源；源文件与目标均只读/新建方式打开（`:62–86,206–230`）。
6. ZIP worker 用真实 PowerShell/.NET `ZipFile.OpenRead`，每 archive 缓存 central directory，精确 ordinal 成员名查找并拒绝同名重复、缺项、长度/CRC pin 不符和加密成员。输出使用 `FileMode.CreateNew`，流式累加 bytes/SHA256 后才记入结果（`:96–147`）。结果数量/去重/manifest pins 在父进程再次核对，非零 worker 退出拒绝成功（`:247–259`）。
7. Main 每文件对复制的同一 buffer 流式计算 SHA/bytes；ZIP 每文件对送往输出流的 buffer 计算 SHA/bytes。最后将 manifest 原始字节以 wx 写入，枚举输出普通文件、文件数与总字节相符后才保存成功收据（`:271–288`）。未逐文件重新读回输出大模型。
8. 普通复制或 ZIP worker 内失败进入 catch，保留 stage、已写字节及诊断，不做覆盖、源回退、目录删除或自动重试（初审 `:290–295`，修订版 `:296–301`）；初审首次日志创建例外已按上述补审关闭。合成 SHA 失败时目标中不合格字节也故意保留，须按失败 stage 处理，不可当交付件。

## 有限保证

- `copyPinned` 的 before/after identity 均来自 pathname `statSync`，字段是 size/mtimeNs/ino/dev（`:51–53,65,85`）；已打开源 fd 仅由 `fstatSync(...).isFile()` 核对类型（`:71`），没有比较 fd 的完整身份元组。该实现能发现通常的源路径元数据漂移，不等同于基于同一 fd 的身份绑定。
- job-local directory 缓存属于已批准性能选择。Node 路径预检使用 `lstat.isSymbolicLink()` 拒绝常规 symlink/junction；ZIP worker 另用 ReparsePoint 属性检查。该审查没有枚举验证 Windows 全部特殊 reparse tag，也不声称抵抗目录检查后的恶意 rename/替换竞争。
- 小 archive（≤16 MiB）有整文件 SHA 前后核对；较大 archive 只有 size/mtime/ino/dev 前后核对与每个实际使用成员的可信 SHA，不声称重新计算大 archive 整体 SHA（`:198–201,262–269`）。
- CLI 默认仍为 `r2-payload/法律文书脱敏助手-便携版`；05 是外部可信 API 调用显式选择的全新输出目录。未执行无参数生产 CLI，避免重复物化；独立验证只确认带额外参数时 CLI_NO_ARGUMENTS、exit 1，且在加载生产输入前拒绝。
- 本报告不裁定正在运行的 05 是否最终成功，也不提升产品功能、离线、干净环境、G/full、分发、生产或 WB09 门禁。未运行应用、OCR、模型或网络任务，未读取大模型内容，未干预物化进程。

## 独立验证证据

- Node v24.22.1。执行 `node --test --test-name-pattern 'copies exact|rejects a wrong|rejects path escape|refuses an existing|preserves failed|rejects a forged|CLI binds|production input loader|direct invocation' tests/product/wb08-final-payload-materialize.test.mjs`，exit 0，9/9。两项含 junction 的共享 fixture 未在本次受限 token 重跑；不把这 9 项称为 11/11。
- 执行 `node artifacts/WB-08/final-closeout-20261112/materialize-independent-review-fixture.mjs`，exit 0，7/7。真正启动固定 ZIP_CORE 的合成情形覆盖 >1 MiB 成员、Main 优先级拒绝、缺成员、重复成员、错误 CRC、错误 SHA 与失败保留；另外复现 P2，并验证 CLI 额外参数拒绝。详细结果见 `materialize-independent-review-fixture.json`；fixture 临时根保留在其中，未触及实际05目录。
- 上一条 7 项 fixture 是初审版本的原始证据，其中一项特意断言修复前的 P2 表现；修复后不把它当成当前验收套件重跑。新增补审执行 `node --test --test-name-pattern 'refuses stale log filenames' tests/product/wb08-final-payload-materialize.test.mjs`，exit 0，1/1，见 `materialize-independent-stale-log-GREEN.log`；执行 `node artifacts/WB-08/final-closeout-20261112/materialize-independent-review-logfix.mjs`，exit 0，8/8，见同名 `.json`。其余已绿 ZIP 情形未重复执行。
- 查阅实现者本地 `materialize-GREEN-12.log`，记录共享套件 12 tests / 12 pass / 0 fail；这是查阅到的实现者运行证据，与本审查独立执行的 9+7+1+8 项范围区分记录。
- 审查目标初始 SHA256：implementation `a04604790ac389b4e7a5546ef8fd1c687292247922477bba38377608c339ea6f`；shared tests `e04068296005ab0e5f2326fda48ca5ff638cbf99284b88941cd784fc30d3c849`。若目标后续变更，应按新 diff 重新评估受影响结论。

这是一份有限范围的独立工具审查；合成 fixture 通过证明上述行为，不替代实际 30,452 行物化收据与后续交付包核对。

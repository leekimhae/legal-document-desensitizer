# WB08-PADDLE-REPLACE-20261115：断网单件、六件通过

状态：**新完整包 `05c716…c147` 在物理断网客机的生产导入/解析服务验证中，单件及六件业务报告均PASS；六件Electron自然退出0，无新残留。第11次R4未启动，仍须用户批准。** 单件Electron当次精确退出码未采到，保留UNKNOWN及取证脚本错误，不把服务验证提升为UI/R4或整体验收。

## Bad Request 的归属及重试

原会话13:30:59及13:39:39、13:41:03两次重试均为Codex `task_complete.error`，不是传包、连接VM或业务接口返回的错误；对应原始内容相同：

```json
{"message":"{\"detail\":\"Bad Request\"}","codex_error_info":"other"}
```

原回合最后一个UI工具成功，先前传输的最终状态未得到证明。没有把未知记为传输成功。后续VM连接与重传成功：13:51:10请求 `66e05abc3a13468f9f3c3e3fdc6175a8` 返回 `ok:true, exitCode:0`；原553,915,345B完整包SHA `42e1e6eced0c485c605e5bf68d11f099627da9ab5fb97478296bf848a5df7495` 已在客机独立核对。原始归属、时间与重试记录见[错误审计](../../artifacts/WB-08/paddle-replacement-20261115/vm-transfer-20261115/bad-request-audit.json)。

## 已授权的进程结束与证据保护

仅按用户批准核对封存ZIP、报告和native诊断三SHA及PID路径、命令、父子和创建时间，结束客机Electron3984；子PathBroker7792随之退出，14:23:54后检两者均不在，三证据SHA保持。UTC转换/CIM精度导致的前两次校验失败均未终止进程，原始记录保留。

用户另批准本机测试PID33444，但15:46检查时进程已不存在，未执行Stop-Process；不得记成“已主动结束”。[记录](../../artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-03/authorized-host-test-stop.json)保留。未清理任何案件、目录或隔离证据。

## 两个已证实的根因及修复

- `ec21e32d`：`paddle_adapter.py` 校验真实AppContainer、Job及空TokenCapabilities；接受10013及连接阶段10050/10051/10065，实际errno/winerror以固定JSON进入私有stderr；成功连接、超时、未知码和配置/关闭阶段错误继续拒绝。19项红绿测试及独审通过。
- `ca396864`：隔离worker缺少PATH，Paddle实际抛出 `paddle/base/core.py:38 KeyError: 'path'`。只给OCR worker固定 `Windows\System32`，不继承用户/开发PATH，普通MarkItDown环境不变；4项新环境正负例及相关原生共22项通过。

旧 `cb497…be23` 包已正确识别10065，但首次单件MODEL_LOAD_FAILED；原报告、日志、目录和包不修改。两个独立诊断副本只发送initialize，不做OCR或业务验收：Diagnostic-01真实定位上述异常；同权限、同模型、固定PATH的Diagnostic-02加载三模型成功，worker退出0、Job回收及ACL/profile清理通过。诊断成功未冒充生产业务成功。

本次单件和六件均实际记录：

```json
{"event":"paddle-network-probe","attempt":"tcp-connect","outcome":"offline-unreachable","errno":10065,"winerror":10065}
```

## 最新完整包、传输与独立部署

构建 `paddle-20261115-05` 沿用冻结R10基线投影，仅合入已核变更，不带无关dirty源码；315基线/70pin保持，模型revision仍为 `56e749da3e646b7ab3bd0b337bda9393fbbac8aff7faa2974ca756c183e3faf7`。20,741成员、20,740载荷CRC/SHA逐项通过，包含Paddle运行时16,077项和MarkItDown运行时4,211项。

| 项目 | 实际值 |
| --- | --- |
| 完整ZIP大小 | **553,916,301 B** |
| SHA-256 | `05c716c9ce78286203c763a1576e9051943a933e33be238f71181ec74750c147` |
| 传输结果 | 16:41:27，`e47e475b95e345399c7e40fef541acbd`，`ok:true,exitCode:0` |
| 客机独立核验 | 16:43:51，全ZIP大小/SHA匹配，40旧目录冻结，新安装/测试根不存在 |
| 新英文部署目录 | `C:\PaddleCandidate-05\CaseRedactor-Paddle` |
| 新测试根 | `C:\Users\Public\Documents\PaddleProductTest-20261115-05c716c9ce78` |
| 普通用户部署 | `DESKTOP-NTBK127\小李`，Limited/非提升/IL8192/session1，20,740载荷SHA及自检exit0，任务Ready/0 |
| 手动交付副本 | `releases/portable/PaddleOCR-offline-path-fix-20261115-05c716c9ce78.zip`，同SHA，旁附清单及说明 |

用户先前手动复制的 `C:\PaddleManual-20261115\PaddleOCR-offline-probe-fix-20261115-cb497133abba.zip` 已核553,916,119B/SHA；该旧包与Diagnostic-01/02均保持原状。最新版已自动传入并部署，无需重拷旧包。

## 单件先行、六件后续的真实结果

两步都使用随包Electron Node模式、随包生产导入/解析服务；实际启动命令、应用入口、普通父子令牌和任务XML留存。未启动BrowserWindow、R4驱动或第11次。每步检查Ethernet0 Disconnected、0个Up网卡、HTTP不可达；six还要求single报告PASS及同完整包SHA。

| 范围 | 结果与时间 | 原始证据 |
| --- | --- | --- |
| 单件新两页扫描 | PASS；workspace `1f75caa5-4499-435b-b2eb-7eff2dc984ed`；batch88,979ms、route74,889ms、Paddle尝试63,753ms；141规范化字符、14块、两页正文逐字匹配，日期/金额/编号/公司字段及页图坐标通过；无回退 | [单件报告](../../artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-05/single-report.json) |
| 六件 | PASS；workspace `c6a5c943-02de-4b84-b746-73230aaf6c63`；batch122,898ms；双TXT/DOCX/HTML/文字PDF均MarkItDown0.1.7，扫描PaddleOCR3.7.0；六份正文校验通过，扫描同为141字符/14块/2页，单次Paddle尝试65,280ms | [六件终态报告](../../artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-05/six-final-report.json) |

单件OCR worker5744实际exit0，native-cleanup/cleaned/host-close通过，无新残留。Electron6888自然消失，但PowerShell带重定向的Start-Process返回对象未保留句柄，读到空ExitCode，原调度任务Ready/1及 `PROCESS_EXIT_` 错误保留。Security4689无匹配事件，所以精确退出码继续UNKNOWN；不从业务PASS推算0。

仅补验退出观测：相同客机、入口和重定向条件下，原写法将exit0和exit7均读成null；提前保留Handle后两者精确匹配。修正未来phase采集为保留Handle、Wait后立即缓存ExitCode、null独立拒绝，未重跑已过单件OCR。六件用修正脚本，Electron4716自然exit0、任务Ready/0。较早六件RUNNING快照也保留，另存终态PASS报告，不覆写快照。

## 最终保护、测试与限制

16:59:56客机后检：40个冻结目录file ID/SDDL全部相同；旧失败ZIP/报告/native三SHA及用户手动原包SHA保持；3984/7792不在、新包进程为空；Ethernet0仍Disconnected。第10次53个宿主证据文件大小/SHA全部一致。范围是所列目录身份/权限及指定证据摘要，并非全量旧案子文件审计。见[后检](../../artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-05/final-postcheck.json)及[原始封存](../../artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-05/paddle-retest-evidence-05-final.zip)。

Python累计覆盖 **1561 passed、4明确skip、0失败/错误**；skip为3个mklink权限不足、1个无第二可写卷，未把skip计为场景通过。已修复既有跨卷权限探针和过时stdio模型revision fixture；MarkItDown旧依赖包只有16→32MiB源码绑定陈旧，使用全新名字/manifest重建，CreateNew/冲突/失败保全6回归及原失败1项通过，旧ZIP/manifest字节、ID、mtime均保持。见[准确覆盖](../../artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-03/python-suite-final-coverage.json)。

本轮lint（71warning/0error）、两项typecheck、schema:check均exit0；Demo81项通过。新增原始证据一致性4项通过；导航4项通过、README字节预算失败压缩后仅失败项1/1通过（6101B）；模拟检出遗漏独立Git/index及准入文档fixture的4失败已先红后绿4/4，断言未放宽。定向原生22项与诊断worker6/controller5项已通过，不重复相加。

额外全产品补跑**未完成且存在失败**：751条已输出结果中有54条失败记录（含后来修好的4个导航fixture），尚未形成全套终态。日志出现历史验收源绑定断言、GBK输出错误和主机原生ISOLATION_REQUIRED，不能笼统认定全部既有或全部由本修复导致。停在parsing-batch-native后无新输出，日志/精确进程身份保全后，仅取消本轮自启的主机测试42496/38676；其3个PathBroker随父退出，后检均不在，没有目录或隔离证据清理。[未完成记录](../../artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-05/host-product-suite-incomplete.json)与原始日志保留；不记全项目PASS，不擅改旧验收原件。

代码与记录已本地提交（生产修复ec21e32d/ca396864，测试维护b0b81d4f/53673af8/72381331，完整业务证据19305d7c；最终检查另一本地提交），未经用户同意不推送GitHub；distributionAllowed及整体正式验收门禁不提升。

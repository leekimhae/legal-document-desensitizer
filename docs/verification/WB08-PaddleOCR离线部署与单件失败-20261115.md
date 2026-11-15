# WB08-PADDLE-REPLACE-20261115：传输、离线部署与单件首错

状态：**传输、客机 SHA 和新目录部署通过；拔掉 VMware 虚拟网线后，单件生产解析服务验证 FAIL（ISOLATION_REQUIRED），六件未启动，第11次完整R4未启动。** 未改产品、冻结候选或旧案件，不提升任何验收门禁。此前[独立 PaddleOCR 2.8.1 测试](WB08-PaddleOCR独立测试-20261115.md)不替代本次 PaddleOCR 3.7.0 产品接线验证。

## Bad Request 原始记录与重试

来源为原会话 `E:\CodexData\Home\sessions\2026\11\15\rollout-2026-11-15T11-57-43-01a1dd5a-951a-7d82-8a55-8bbe4f67390b.jsonl`。以下均为北京时间：

| 时间 / 原始行 | 事实 |
| --- | --- |
| 13:27:31 / 1637；13:29:48 / 1658 | 上轮 stage-file 开始，最后轮询仍为 session 35736、无输出及最终退出码；不能判定该次传输成功或失败 |
| 13:30:56–57 / 1680、1683 | 最后一次 VMware 菜单工具调用已成功返回 |
| 13:30:59.829 / 1685 | Codex task_complete.error，原文如下 |
| 13:39:39.006 / 1692；13:41:03.571 / 1698 | 两次继续请求均在工具调用前以同一错误终止 |

```json
{"message":"{\"detail\":\"Bad Request\"}","codex_error_info":"other"}
```

它记录在 Codex 回合终止层，并非 stage-file 或客机连接工具返回的结构化错误。原日志没有 HTTP 地址、状态码或后台请求 ID，不能进一步确定具体接口根因。另一次12:04:57的同文错误来自自动审批服务，12:05:16回收环境探针重试成功，与本次传包期间的回合错误分开记账。

本次13:45:28 ping成功；13:51:10重新stage-file成功，原始回执：

```json
{"requestId":"66e05abc3a13468f9f3c3e3fdc6175a8","ok":true,"data":{"exitCode":0,"output":""},"error":"","time":"2026-11-15T13:51:10.1837696+08:00"}
```

完整原文、时间和行号见[审计JSON](../../artifacts/WB-08/paddle-replacement-20261115/vm-transfer-20261115/bad-request-audit.json)。

## 客机验包、部署与断网

- 原冻结ZIP大小 **553,915,345 B**；源包、构建记录和客机收到的ZIP SHA-256均为 `42e1e6eced0c485c605e5bf68d11f099627da9ab5fb97478296bf848a5df7495`。客机13:53:05核对后才开始部署。
- 新英文安装目录 `C:\PaddleCandidate-02\CaseRedactor-Paddle`；新测试根 `C:\Users\Public\Documents\PaddleProductTest-20261115-42e1e6eced0c`，部署前均不存在。
- 13:59:41 READY；20,741成员/20,740载荷SHA核对通过，展开1,393,758,617 B；随包自检exit0，无缺件、无摘要不符。冻结模型版本及运行时见[构建核验](../../artifacts/WB-08/paddle-replacement-20261115/vm-transfer-20261115/archive-verification.json)。
- 首次调度受Windows默认Restricted脚本策略阻断，未创建安装目录；保留原错误及原任务定义。随后核SHA、按UTF-8读取脚本在既有命令通道执行，未修改执行策略，第二个普通权限任务完成部署。
- 用户手动断开VMware虚拟网线；客机Ethernet0=Disconnected、连接网卡0、HTTP域名解析失败。部署和测试实际令牌均为 `DESKTOP-NTBK127\小李`、session1、TokenElevation=false、完整性RID8192。

## 单件首错与停止位置

实际命令为包内 `runtime\electron\electron.exe out\main\paddle-smoke.js single <上述包SHA>`，工作目录为新安装根，`ELECTRON_RUN_AS_NODE=1`。这是真实客机、随包生产WorkspaceStore/import/ParsingBatchService验证，**未启动桌面BrowserWindow或完整R4驱动**，不称界面验收；实际命令、PID、令牌与任务XML均在本次证据中。

唯一输入为新两页合成扫描PDF（42675B，SHA `b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba`）。新workspace `03fbbc79-62f9-416f-8738-cf87a6697b9a`；route `22fd167f-a742-4f5e-8446-c165ce5ccba6`；worker job `9dea4908-022a-42cc-b839-d43a612bf03f`。

- 导入成功；两页IMAGE_DOMINANT/NO_TEXT_LAYER采样正确；唯一引擎尝试版本为paddleocr-3.7.0，失败码ISOLATION_REQUIRED。
- 批次69,654ms，route53,486ms，原生尝试40,096ms。worker PID1436以2退出；native runtime、ACL、prepared、started、native-cleanup、cleaned、host-close均有PASS原始事件。stdout/stderr均0B。
- checking10已发出，尚未loading-model40；结合冻结代码，失败定位至 `paddle_adapter.py:253–265` 的网络拒绝探针，只接受 `winerror/errno==10013`。物理断网不能保证该错误码；原事件未记录具体socket错误，不能宣称实际为某个errno，也不能据此认定AppContainer隔离失效。模型加载与OCR正文均未验证，未重试扫描。
- 报告14:01:49写入completed，同时close报隔离错误；14:08:26仍有本轮Electron3984→PathBroker7792。会话在隔离失败时保留broker锁，故报告终态不代表进程已退出。结束两个精确绑定进程的操作被自动审批拒绝，**未执行**；客机保持断网，不清理案件、目录或隔离证据。
- 六件目录不存在，第11次完整R4未发起。需要先修复并验证该隔离判定问题，再按新的明确安排接续，不将本次FAIL改写为通过。

## 保护、验证与剩余限制

31条旧目录路径的file ID和SDDL前后相同；宿主第10次53个证据文件大小/SHA前后相同。仅据此证明这些已核范围，不推断全部旧案子文件字节或完整ACL恢复。未移动、改名、归档或写入旧案、旧发布和第10次失败证据。

原始证据：[本轮目录](../../artifacts/WB-08/paddle-replacement-20261115/vm-transfer-20261115/)；[客机原始ZIP](../../artifacts/WB-08/paddle-replacement-20261115/vm-transfer-20261115/guest-evidence-final.zip)。聚焦smoke策略3项、证据一致性3项、导航5项及文档/字节差异检查用于本次记录验证；不重跑既有产品全套、旧单件或R4。见[验证结果](../../artifacts/WB-08/paddle-replacement-20261115/vm-transfer-20261115/verification.json)。

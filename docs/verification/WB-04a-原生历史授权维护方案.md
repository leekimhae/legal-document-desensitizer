# WB-04a 原生历史授权维护方案（已授权）

状态：用户于 2026-09-28 明确选择“按方案维护并继续验收”；维护 exit 0，权限与字节复核通过，原先失败的同一案件/文字 PDF 路由定点复测 exit 0、`succeeded/markitdown`、恢复日志为 0。维护和定点通过不等于 WB-04a 收口，继续串行全台验收。

执行结果：302 个具名旧账户中，1 个仍有正式日志的账户先经正式协议回收，另 301 个旧配置按本方案清理。扫描 4906 个固定目标，4901 个含旧显式授权的目标共撤除 1447505 条旧 ACE；文件身份、字节摘要与其他权限复核未变。[结果](../../artifacts/WB-04/native-history-maintenance/result.json)和[逐项记录](../../artifacts/WB-04/native-history-maintenance/applied.jsonl)保留。原始 SDDL 与身份/摘要完整备份保存在项目内 `.runtime/wb04a-native-history-maintenance/`，两个备份约 152 MB 各不入 Git；[备份索引](../../artifacts/WB-04/native-history-maintenance/backup-index.jsonl)记录路径和 SHA-256。

[执行器](../../tools/maintenance/maintain-historical-sidecar-acl.ps1)和[范围/权限保护测试](../../tests/product/historical-sidecar-acl-maintenance.test.mjs)随本轮保存。完整路由官方台、普通 Sidecar 进程树和 MinerU 服务随后均 exit 0；这些维护后读数不替代发布窗口与最终全量门禁。

## 已核验事实

- 路由官方台前四个分支成功，文字 PDF 重试失败；恢复后同一合成案件的定点重测再次在采样准备阶段失败。宿主没有发出 `prepared`，约 76 秒后被监督器终止，产品如实返回 `ISOLATION_REQUIRED`。
- 两个本轮失败作业已分别通过正式原生恢复协议回收，退出码 0、作业日志归零。失败报告、原始恢复日志及定点事件已留存。
- 三个固定文件的 ACL 账户并集有 **302** 个，注册账户名全部属于 `caseredactor.job.<uuid>`；其他或未知账户 **0**，检查时 Python/Electron/PathBroker/SidecarHost/MineruHost 活跃进程 **0**。Python 可执行文件有 302 条隔离账户规则，原子发布模块有 275 条。
- 清单见 [归属核验](../../artifacts/WB-04/resume-acl-owner-inventory.json)。这证明历史授权存在；其与准备超时的因果关系仍待验证。启动恢复期间两次 workspace `PATH_BUSY` 已被既有重试处理，不能把它们直接记作本次失败根因。

## 建议的一次性维护范围

1. 在全体原生作业停止时执行；若发现活跃宿主、Python 或 Electron，则拒绝清理。对本轮可追溯的恢复日志继续只走正式恢复协议。
2. 按普通 SidecarHost 的固定运行库、代码根、完整性清单及项目内祖先目录生成目标清单。检查路径归属和重解析点，逐项保存文件身份、字节摘要与原始 SDDL；备份放入本轮维护证据，不删历史测试产物。
3. 仅移除清单中已确认 `CaseRedactor.Job` 账户的显式 ACE，保留其他账户、继承规则和基础权限；通过 Windows 的具名 AppContainer 删除接口清理相应旧配置，不手工递归删除系统目录。任何身份、账户归属或活跃进程变化都停止并保留现场。
4. 核对文件字节摘要未变、原有基础权限未变、目标账户授权已撤除。本次维护不改变产品代码、业务超时、WB-03 冻结边界或模型文件。
5. 先定点复测文字 PDF 路由。通过后，再串行继续当前证据刷新、窗口、交付包旅程及最终 `--fresh` 回归；若仍失败，记录新的诊断，不宣称维护修好了根因。

## 为什么单独确认

本次维护涉及大量历史隔离账户与运行库权限，超出回收本轮两个具名失败作业的范围，因此单独展示方案并取得上述明确授权。WB-04a 仍进行中，不能收口或以部分测试代替全量门禁。

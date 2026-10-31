# 唯一观测执行的独立原件复核

独审代理：gate_audit。仅冷读原件并计算摘要；未运行测试、产品、ACL观察器、Native、模型、原G或新批次，未操作Git。本报告不授权重试。

原始场景：`E:/CodexData/Home/worktrees/wb08-batch-observation-01/observation-run`。来源固定7b59e84c4de3c500e41376752c944cc3a1739638，实际配置SHA256 `82cfca8e6638714f3a3bdf0a7a3139b2a0ebb1dbcbccb1bbf954a0a6d4b441dc`。一次标记 `attempt=1`，claim时间2026-10-31T04:59:43.455Z，Electron启动记录时间04:59:43.520Z、PID27356。

## 结论

本次是观测驱动在建案准备阶段未达到UI就绪，未进入顶部批量解析。不是四材料解析失败，也没有新的有效G任务或可测G清理区间。唯一授权执行已消耗，严禁重试或更换现场重新运行。

`result.json`明确finished=false、unsafeClosure=true；faults依次为DRIVER_FAILURE/UI_READY_MISSING、POSTCHECK_INCOMPLETE、SCREENSHOT/UnknownVizError。Electron自身exit=0/signal=null/error=null；Root执行终端记录wrapper exit4，与completion.complete=false及wrapper映射一致。未在本目录发现另一份独立wrapper退出码文件，不将Electron的exit0写成观测通过。

## UI与IPC事实

- UI事件恰好2条：unexpected-dialog，title=卷宗工作台，parentNs8600082005500；create-workspace点击，parentNs8600082716000。
- 顶部parse-pending点击0；选择材料对话框回执0；import-files请求/成功导入均0；route-batch请求0；ready-before-click记录0。
- IPC原件恰好3条：status请求、对应ok=true回复（workspace=null），以及create请求（caseLabel为受控合成案）；没有create回复。
- UI收据workspaceId/batchId/mode/productTimeoutMs/terminalBatch均null，submittedMaterialIds/importedDocuments/importMaterialIds均空。selectionPaths列出的4个路径来自预先准备的材料选择计划，不能反推真实文件对话框已选择、导入或解析。
- create点击到首个observer stopped的父进程单调时差60,019.5607ms，与UI等待期限失败收束一致；没有把该等待算作G清理。

## Native、任务与G

初始capture和will-quit最终capture均24条，事件逐项一致，无丢失前缀。组成是6条observer-frame，及3组spawn / stdin-write-call / stdin-write-return / command-accepted / stdout-frame / host-close。diagnostics.complete=true、faults={}；热路径记录开销33次，totalNs1632700、maxNs232800。这仅证明这组已捕获流完整。

| Native PID | 角色 | 实际命令/回复 | spawn→close父时钟ms | close |
| --- | --- | --- | ---: | --- |
| 28652 | mineru | host.recover / recovered jobs=0 | 97.5916 | 0/null |
| 12800 | ordinary | host.recover / recovered jobs=0 | 97.7467 | 0/null |
| 29920 | ordinary | host.recover / recovered jobs=0 | 91.7777 | 0/null |

这三次是启动恢复检查，不是host.probe或解析/OCR作业。host.prepare=0、host.run=0、业务request=0、host.cleanup=0；prepared/exited/cleaned事件均0；注册项为0，最终quit注册项也为空。

因此有效G job=0、实际job SID=0；不存在ordinary cleanup起止、MinerU prepare/prepared或对应first-ACE。两种严格>30且<120秒清理时长、原合取Mprepare≤Ocleanup<Mprepared≤Ocleaned及同job双first-ACE先于cleanup均无可评估原件。不得由observer存在约61秒、UI等待约60秒或上述约0.1秒恢复进程时长替代。

## 双ACL观察流及关闭证据

两份原始stdout各有3个JSON包，逐包与capture对应角色完全相同；stderr均0B。每个角色均为baseline(seq1)→ready(seq2，baselineSequence1)→stopped(seq3)，无notification或checkpoint。baseline/stop DACL原始字节相同、各6个ACE，DACL SHA256均`623fbdf5d6f7b101aafd88a4cd18ca0a6e6a48e2d09b0e8499b164502da0733d`，已独立回算base64原始字节摘要。

| Observer PID | 角色 | ready→stopped父单调时钟ms | 原始stdout bytes |
| --- | --- | ---: | ---: |
| 25160 | ordinary | 61,169.1362 | 4269 |
| 30156 | mineru | 61,168.4401 | 4264 |

原包UTC：baseline为04:59:45.1778341Z，ready为04:59:45.2217522Z，stopped为05:00:46.3918115Z。UTC仅列来源，不参与父时钟算术。观察包流和raw采集已闭合，rawObserverComplete=true；但无fresh job SID或ACE变化，也未单独归档每个observer的OS close(code,signal)字段，不能提升为原G双SID权限生命周期通过。

will-quit原件明确productWindowClosed=true、unsafeClosure=true，最终capture仍完整。native-postflight原始raw为空、error=null、complete=true，表示当次指定Native名称查询未见残留。退出后检查文件存在且独立pin正确，但workspaceId=null，checks.complete=false、error=POSTCHECK_WORKSPACE_ID；没有案件级journal/lease完整核验。postchecks.json仅complete=false。completion.json在RESULT_INCOMPLETE处即拒收，故其中quitArtifact/postquitArtifact为null；这不表示上述原文件不存在。

## 独立回算的原件摘要

已核result.files全部10个登记文件的bytes/SHA，并另外核will-quit与postquit独立pin；以下是关键原件实际读回值。

| 原件 | bytes | SHA256 |
| --- | ---: | --- |
| result.json | 2301 | ab351c30553848df5cf925af81174828d3a4d20546f05edee1570bf3c3fb444e |
| capture.json | 18745 | b2ad99e657e218375151a643b13b4935743e1040bb45f7a9022ef5328504d24a |
| at-product-quit.json | 14075 | a3b4edbf5082c66e15637901234f1a796b6a093742d992bbfa0ba6014b98dee0 |
| ipc.json | 769 | 417913b79008b6ce9969fc81547b8b188b2b3108dc345bf628456b072d397fa6 |
| ui-events.json | 208 | c73283b23a7e59c5b5b264cf8147fd040b3932ded726b1b4cf2bab3c42b65453 |
| ui-receipt.json | 658 | a5ce9dbcc0a2c9537e6756bdfd35ced058b9f6bcf4b1e2e9c82812458d247bf2 |
| observer-25160.stdout.bin | 4269 | c33d37d17cb0a66c890348b78246d92cd2610887dddda01e47504a7cbaa78c43 |
| observer-30156.stdout.bin | 4264 | b8fa29cb89c13cbc17023ddcca655d67aeb56fb14bceb0b3b0535e4281aa3400 |
| exit.json | 189 | 9ba8de16fc8222426b3e624479c394e7de6c4f9414bf333dae67fbde71aba8d4 |
| completion.json | 220 | c96c57d55a75d203f7118613884f658a864ca7e361e88402954532fe44278283 |
| native-postflight.json | 40 | 4e81987b41dd60453a02e703b558bb3c746e4ad99d6e10f1caed4ed510c3afab |
| postquit-checks.json | 392 | 53c548895147af1a682d58e5f27ad9e08a46503ce9ebeb4bc03e1d3c694a9a78 |

GPassed=false、corePredicateObserved不可提升、full=false、WB08=false、WB09=false。保留全部旧G与本次原失败，不启动完整回归或冻结。Root报告用户机器暂时离线，远程功能复验继续pending；这不是本次本机观测证明的远程状态。工具接口修正只能形成后续审查材料，本报告不授权再执行。

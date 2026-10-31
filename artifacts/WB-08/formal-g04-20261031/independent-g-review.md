# G04 正式独立复核：FAIL

独审 /root/gate_audit；run 919adc13-b7dc-43f6-8a67-7014a3585d1c；源 22642772a40daa7119657db4a26029c430c7acb0。
原 owning reader 真实冷读拒绝：Expected values to be strictly equal:  'failed' !== 'passed' 。原 assertCurrentContention 亦拒绝；inspect.valid=false / reproduced=false。

初始化一次 exit0，真实 G 一次 exit1；原父子终态 signal=null / timedOut=false。当前 owning 闭包与原前后绑定一致，父收据四成员摘要全部匹配，31条原事件/stdout逐字节一致。

首个失败是 ordinary-txt/TIMEOUT，发生于准备阶段。只有普通 TXT 与 MinerU 两个 prepare；host.run、业务 request、started、exited、worker-terminal 全为0。四格式完成0/4，MinerU initialize未发出；不能说四种解析器各自解析失败。

普通 prepare→prepared 100289.5272 ms，observer.spawn→delivery 101274.7592 ms，超过原60000 ms，delivery.reason=aborted。
普通 native cleanup 18531.9323 ms，未达严格>30000 ms；exit→cleaned因无exited不可计算。MinerU prepared在普通cleaned之后 91061.7938 ms，所需重叠式 M.prepare <= O.cleanup < M.prepared <= O.cleaned 为false。无同一完整作业满足双时长/重叠/双ACE。

两观察器各 spawn/ready/failed(ABORTED)/stopped/close0，共10条，但first-ace=0，完整规定生命周期=0，均在真实prepared/cleaned前退出。packet的after-cleaned-stop名称不能代替原始事件顺序。

两实际宿主最终cleaned(runtimeAclRemoved/profileDeleted=true)并close0；原聚合清理五项全false、ownedTemporary.removed=false。后检不能补运行时双ACE/时序或改原清理结果。

五个Native scratch重新构建摘要与当前out一致；当前 source/binary/raw域 126/5/77，前后及当前绑定不漂移。

receipt 54221B SHA256 b96724fd4926480cbf738845c42cd3c98bf606c4bd256d5c1a5d629f6847d90c；events 14620B SHA256 06bf7fe449d729b9935c842528a1452ce8ade076863cd781b951ada343d09cc6；parent terminal 52988B SHA256 c8926a3d83f51ae8adf6ecf7dbb536e4c2214cf919e5f2c98aee405f2c28b4fc。
claim SHA256 4b9e7c693cda359c93f611ef9ecd696c889d5106b5f777158a124fe94dffe5a2。本独审前后全部列出原件摘要一致。

正式结论：GPassed=false；禁止full、WB08/WB09收口或冻结。失败及唯一标记保留。本独审没有启动G、原生程序、模型、产品、UI或完整回归。

详见independent-g-review.json的逐作业ns与原包、reader-refusal.json的真实API异常和原纯判定器结果。

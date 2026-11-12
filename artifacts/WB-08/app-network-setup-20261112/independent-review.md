# 独立终审：应用专属防火墙 Apply / Restore

审核日期：2026-11-12。审核源码 SHA256：963e099a3407ebf66256c392066563f29bcdd01579f3bdf250649d21aa628fd7。

结论：存在 1 个 P1 阻塞，暂不建议交付本版本。

## P1：已有 journal 的硬链接可绕过源外写入限制

位置：`tools/wb08/set-target-app-network.ps1:214–224`（Add-WB08Journal），Restore 调用点第 391、396 行。

`Assert-WB08WritePath` 将路径转换为 Volume GUID 名称并拒绝 reparse，但 NTFS 硬链接不是 reparse，且 `GetFinalPathNameByHandleW` 不会把不同硬链接目录项合并成同一个文件身份。之后 journal 以 Open/Write 打开并追加，会写入同一文件的其它硬链接，包括软件源内的文件。

独立双引擎合成复现：先通过 mock Apply 创建合法状态；将合法 journal 内容复制到合成源的 `source-journal.jsonl`，把工具 `state/journal.jsonl` 换成该文件的硬链接；然后调用 mock Restore。PS5.1 和 PS7 均返回 0，记录 `RESTORED_RULES_READBACK`，移除 7 条 mock 规则，同时合成源文件从 1463 字节增加到 2954 字节。这违反工具仅写源外状态的约束，且在执行恢复前没有拒绝。

复现入口：`artifacts/WB-08/app-network-setup-20261112/review-hardlink-fixture.mjs`。它取既有测试的受控 mock harness，临时夹自建并清理；真实防火墙读取/写入始终被 mock 替换。首次受限运行被 sandbox 拒绝创建硬链接，获准的隔离临时夹复现运行完成；没有接触真实产品目录。

必要修正：在任何 journal 追加、首次规则删除之前拒绝多硬链接 journal；应通过实际打开的文件句柄检查链接计数并保持禁止替换的共享方式，避免仅检查路径后另开写句柄。也可改为仅 CreateNew 的不可变逐事件收据，彻底避免覆盖既有文件。新增 PS5.1/7 反例，断言拒绝、源字节不变、任何 Remove 均未发生。

## 其余审核与限制

已阅读计划、实现、75 例 mock 测试与最终日志（75/75，0 skip），并核对冻结源码摘要。管理员/固定机器/固定七程序 pin、无全局防火墙写入、Restore 全候选及七类 filter 摘要预检、部分异常非零退出等路径未发现其它重要问题。已有规则与状态并非签名认证；完整状态丢失或创建后抛错且未形成基线时，工具按设计拒绝自动删除，需另行人工处理。

未执行真实防火墙、产品、模型、OCR 或 G/full；未修改实现/既有测试，未提交。mock 结论不证明真实网络已拒绝，不提升产品或独立环境门禁。
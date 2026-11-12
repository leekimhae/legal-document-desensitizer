# Journal 硬链接 P1 定点独立复审

日期：2026-11-12。
审核源码：`tools/wb08/set-target-app-network.ps1`。
冻结 SHA256：`344a76b68a7cef7e6089e0c04511a42b5def14296fb7c26649a046b61dfd98f3`（已独立核对）。

结论：**P1 ADDRESSED；本次修复范围未发现其它阻塞。** 原 `independent-review.md` 的硬链接发现对旧版本成立，本复审结论仅对应上述新摘要。

## 独立复现结果

重跑原 `review-hardlink-fixture.mjs`，保留原攻击步骤：mock Apply 建立合法状态，把合法 journal 复制到合成软件源，再将工具 journal 替换为源文件硬链接。仅加强 scratch harness 的 SHA256 不变和安全拒绝断言，未修改实现或既有测试。

| 引擎 | Apply | Restore | Remove 调用数 | 源字节数 | 源 SHA256 |
| --- | --- | --- | --- | --- | --- |
| Windows PowerShell 5.1 | 0 | 2 / REJECTED | 0 | 1463 → 1463 | 不变 |
| PowerShell 7 | 0 | 2 / REJECTED | 0 | 1463 → 1463 | 不变 |

两引擎均在 `restore-state-validation` 报 `JOURNAL_HARD_LINKS_FORBIDDEN`，不再出现旧版本的成功恢复及源文件追加。独立复现命令退出 0（全部安全断言通过）。第一次新增 test-only 哈希断言因 PS5.1 环境不可用 Get-FileHash 而中止；改用脚本现有 SHA256 helper 后双引擎通过，该中止不涉及真实防火墙。

## 修复核对

- 第 231–244 行通过实际持有 FileStream 的句柄查询 GetFileInformationByHandle，要求 NumberOfLinks 等于 1；读取失败也拒绝。
- 第 246–275 行采用同一个 ReadWrite / FileShare.Read 流完成整轮 journal 读取和追加；不允许其它写入或删除替换句柄并存，异常时释放。
- Apply 创建后即持有并检查 journal；每次追加前检查。Restore 在读取时、全部候选校验后首次删除之前及每次删除之前再次检查。
- 阅读新增双引擎反例：已有硬链接、Apply 期间删除替换、Restore 读取后迟到新增硬链接。核对最终日志 `task1-hardlink-final-green.log`：81/81，0 fail，0 skip；未重复全套未变测试。

## 限制

此结论关闭已实证的静态硬链接及受控阶段插入问题，不宣称对拥有并发文件系统修改权限的恶意进程提供全局原子隔离。已有状态并非密码学归属证明。未操作真实防火墙、真实产品目录、模型、OCR 或 G/full；无真实联网拒绝验证，不提升功能、独立环境或 WB09 门禁。未修改实现/既有测试，未提交。
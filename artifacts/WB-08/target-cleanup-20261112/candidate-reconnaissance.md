# 完整候选定点调查

只读检查未核到完整物理R2候选；不宣称全盘没有其它副本。已知E:/CodexData/Home/worktrees/wb08-ocr-diag-20261109/2026案件脱敏软件目录不存在，当前worktree列表未列该项。Git c1c30fb2仍有R2补丁ZIP，但只有18成员，不替代30453项完整便携树。

现有 tools/wb08/verify-cm17-text-r2.mjs 是增量安装/回滚核验；tools/portable/portable-start.mjs 的 --self-check 会调用解释器执行真实引擎任务，不能作为本轮纯只读核验入口。本轮两者均未执行。

下一项应准备独立纯哈希工具，读取目标已安装完整树，先锚定归档R2便携清单1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b，再核每项大小/SHA及缺失/多余/重解析点；不加载目标二进制或脚本，不改旧案/网络，不把历史安装收据当实际全树已核。尚未制作或交付该工具，不提前让用户运行自检、解压旧full或新增补丁。

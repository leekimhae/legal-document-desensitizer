# WB08 原T电脑应用禁网设置与受控恢复

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [x]`). 仅准备工具并以mock验证；不在开发机或原机自动写真实防火墙。

**Goal:** 在已核R2原目录、已回交无专属规则/Profiles允许本地规则的原T电脑，准备7程序应用出站阻止及只恢复本次规则的入口，供用户一次执行。

**Architecture:** 固定目标机器DESKTOP-86A9ATK、软件根与七程序，从可信R2清单提取大小/SHA。单一PowerShell脚本Apply/Restore；系统PowerShell5.1 ASCII入口；外部新收据及逐项journal保存变更/部分失败，不自动清理或重复应用。复用已审核的内存物理路径身份帮助段。

**Tech Stack:** PS5.1/7、NetSecurity cmdlets、Node mock/ZIP检查，当前检出只改工具/测试/记录，不改R2产品源码。

**Spec:** [当前调查卡](../../verification/WB08-剩余缺口与干净环境调查-20261112.md)、回交网络快照`C:/Users/29628/Desktop/WB08-network-state-68c71bd97ee94d5292a0a61f55584867.json`（数据，不执行）。

## 全局约束

- 已有用户授权为应用无法联网、保留UU，不整机断网、不改系统时间；仅7条应用路径Outbound/Block/Enabled/Any profile，不修改Profiles/适配器/全局默认策略/已有无关规则。
- 固定软件根`C:\Users\T\Desktop\WB08验收-20261102\WB08-干净机交接-20261102\软件\法律文书脱敏助手-便携版`；R2清单SHA`1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b`。不重复3.85GB目录扫描，只快速核七个exe身份。
- 七路径：`runtime/electron/electron.exe`、`.runtime/python/python.exe`、`.runtime/mineru-3.4.5-cpu/python/python.exe`、`out/native/MineruHost.exe`、`SidecarHost.exe`、`PathBroker.exe`、`SecretPrompt.exe`（后三者均同out/native目录）。
- 回交OK/3374B/SHA d5f7575a26818230e8bbd4951a3ef4b6ff5491cc916b8a29e44be1ce4d2c121b；T收集进程isAdministrator=false；Domain/Private/Public均Enabled True、DefaultOutbound Allow、AllowLocalFirewallRules True；dedicatedRules/programRules为空。此为报告快照，不是未来预检替代。
- Apply现场必须管理员，先再读机器/Profiles/现有规则和七文件；不执行任何目标程序或模型，不Apply旧补丁、不OCR/G/full（预算0）。仅工具自己的外部新目录可写，拒绝重解析及8.3/SUBST物理重叠，先做身份比较再创建输出。
- 拒绝未知已有专属组/名称或七程序关联规则；不删除旧规则/旧收据、不中断UU、不覆盖历史。重复运行已有状态应只报告并拒绝重复新增。
- 规则创建失败或读回不完整保留已创建子集与完整ERROR收据/journal，不自动删除、不自动重试。仅全7条ActiveStore及程序绑定/方向/动作/Enabled/Profile核过才标APPLIED规则读回，不称已证明实际网络拒绝。
- Restore只处理本工具状态证明的规则子集及固定7程序；逐字段与当前真实规则匹配后才移除，外部改写/不明归属停止。不得以通配组/程序路径批量删除；幂等缺席可记录，不改其它规则。恢复不要求当前产品文件仍是旧hash（未来更新也能移除已持有规则）。
- 已有journal追加须按实际打开的句柄拒绝多硬链接，并持续持有禁止外部写入/替换的共享方式；Restore须在首次Remove前完成该检查。reparse/VolumeGUID路径比较不能独自证明不存在NTFS硬链接。
- 状态/报告需机器、操作者、plan、七程序摘要、Profiles及前后规则、创建/错误/恢复子集、源外写入、productExecuted=false/globalProfilesChanged=false等；全产品/独立环境门禁保持false。报告不作签名/HMAC或不可伪造归属声明。
- Package只有脚本/两个普通入口/固定七程序pin/说明，不带产品/模型；配置必须有内置信任锚，不能编辑为UU等其它程序。源PS UTF8BOM、CMD ASCII无BOM、绝对系统PS路径/NoProfile/进程级Bypass。
- 预先25项脏路径与Junction保留，只暂存自有路径并本地提交，不推送。

## Review Focus

1. Apply只新增7条准确程序规则，必须管理员/固定机器/正确文件pin/Profiles合格；绝无全局设置或其它程序。
2. 前置碰撞、重复、部分写入、NetSecurity异常/读回失败不能标成功或删除历史；journal与状态有恢复依据。
3. Restore严格状态结构、固定边界和逐字段校验，拒绝用户改写/不明规则；只逐条精确Name移除，不通配删除。
4. source/tool/state物理别名与reparse拒绝、所有写入在源外，UTF8/中文及CMD特殊字符、真实退出码。
5. mock不得调用真实防火墙；实际程序启动不在本工具内，后续由普通T用户只观察首页，可能自动恢复，不称纯只读。

## Task 1：实现与反例

- [x] `tools/wb08/set-target-app-network.ps1`、对应`tests/product/wb08-app-network-setup.test.mjs`，先RED再实现；可自建测试专用plan/mocks，正式包不允许覆盖固定目标/七程序pin。
- [x] PS5.1/7 mock覆盖成功7条读回、非管理员/错机器、源pin不符、Profiles不合格、已有规则/收据、部分新增失败/读回错误、恢复成功/部分缺席/外部改写拒绝、源不变、路径/物理别名及CMD入口。
- [x] 不真实创建/删除任何防火墙规则，只用受控mock并保留RED/失败证据。

## Task 2：包与交接

- [x] 根代理从可信R2包提七pin、归档3374B回交、做范围记录；固定程序与策略工具独立复审。
- [x] 最终包`WB08-应用专属禁网设置-20261112.zip`，入口`01-设置禁网.cmd`、`02-恢复本包规则.cmd`，完整解压后管理员仅运行01一次；02供之后恢复，不在本轮设置后立刻运行。
- [x] ZIP逐成员CRC/大小/SHA、source原字节/PS AST/定向lint/所有受影响测试通过；新真实规则未执行前不宣称已禁网。
- [x] 用户设置成功后可按另行列明的普通T用户启动范围操作；无材料导入/解析、无旧案复验，错误停止并统一回交收据。恢复路径在安装/设置前即可查看。
- [x] 更新任务书/原机记录/操作日志，本地提交并交付；整体/独立环境/G/full/WB09不提升。

## 审阅接续

最新用户方向：Inspect已回交，当前两Store各仅01 Electron；用户要求加快，网络专项暂停，不继续造接续/恢复工具，普通界面与新合成TXT不等待禁网，按[当前组](../../verification/WB08-普通界面与单TXT调查-20261112.md)登记NETWORK_UNVERIFIED。下面网络工具停点均为历史，离线门禁仍未通过。

当前接续：失败原ZIP已收，report仅01创建、无完整baseline；CIM/ETS修复及仅Inspect工具已备，见[新只读计划](2026-11-12-wb08-app-network-inspect.md)。本旧设置/恢复计划保留历史，原01/02不重跑，产品首页暂停；现场完整规则/七filter快照回交前不进行Continue或旧Restore。

**最新原T停点：实际Apply ERROR/exit1，persistent-created-readback缺Name；已暂停普通首页和原Apply/Restore。** 截图及内存CIM＋ETS最小复现见[失败定位](../../../artifacts/WB-08/app-network-setup-20261112/returned-failure-01/diagnosis.md)。实现遗漏NetSecurity ETS字段在双引擎已复现，原81项mock未覆盖该形状；尚未修实现，实际创建数量/完整状态与目标唯一根因待整个原工具目录回交。下面勾选仅代表历史工具准备，不能作为现场成功或继续启动准入。

首版core `963e099a…628fd7` 的75项mock虽通过，独审仍在PS5.1/7合成复现journal硬链接写源P1；未交付ZIP `f7bee213…49c23c`已封存至`task2-blocked-candidate/`，原失败、复现与报告保留。按上面新增的句柄检查要求定点修复、补反例及复审，最终包身份以随后交付记录为准。未实际设置原机或开发机规则。

最终接续：core344a76b6…dfd98f3，81/81双引擎mock与包装8/8通过；独审原hardlink反例双引擎exit2、零Remove、源字节/SHA不变，P1已处理。ZIP13031B/afcac7e4…89a02f3的6成员及源码/pin原字节核过，记录50/50通过。状态TOOL_READY_TARGET_APPLY_PENDING；本计划仅工具准备完成，原T实际规则设置、普通首页及流量拒绝未验证，Task2/独立环境/整体门禁不提升。

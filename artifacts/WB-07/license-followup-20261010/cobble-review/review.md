# WB-07 cobble 0.1.4 上游原文／版权定点复核

日期：2026-10-10。范围：只读核查官方静态资料；新增证据均位于本目录。未修改产品、原包、历史回执或契约，未联系外部作者，未安装、导入或执行上游代码，未重跑整包验收。

结论：附带的 `cobble/inflection.py` 已找到可追溯的历史 MIT 原文与版权通知；cobble 主包自身的完整 BSD 原文及版权通知仍无足够证据。`closed=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`。

## 新核实的资料

| 对象 | 官方来源／绑定 | 本轮事实 |
| --- | --- | --- |
| 同版 wheel | [PyPI cobble 0.1.4 JSON](https://pypi.org/pypi/cobble/0.1.4/json)；`cobble-0.1.4-py3-none-any.whl` | 3984 字节；SHA-256 `36c91b1655e599fd428e2b95fdd5f0da1ca2e9f1abb0bc871dec21a0e78a2b44` 与 PyPI 一致；6 个 ZIP 成员；6 个 RECORD 条目核对一致（RECORD 自身无摘要）；无 LICENSE／LICENCE／COPYING／COPYRIGHT／NOTICE 成员。 |
| 冻结 cobble 源码 | [官方提交 a4f92a3](https://github.com/mwilliamson/python-cobble/commit/a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37)，2024-06-01 18:10:36 UTC，版本升至 0.1.4 | 实际 Git tree `52ae76fd7f112b5e9fc597ded2c37bb3cb096b5c`，API 完整返回 10 项、`truncated=false`，其中 9 个 blob 全部下载且按 Git blob SHA-1 核对一致；无独立许可证／NOTICE 文件。 |
| 主包版权检查 | 上述完整冻结 tree 的全部 9 个文本 blob | `copyright`／`(c)`／`©` 定点扫描仅命中 `cobble/inflection.py:8` 的 Janne Vanhala 通知；主包未发现版权通知。`setup.py:14` 的 Michael Williamson 是 author 字段，不据此生成版权通知。 |
| 原码与发布物绑定 | wheel 两个 Python 源文件 ↔ 冻结 Git blob；既有 sdist 文本摘要 ↔ 本轮 wheel／冻结源码 | `cobble/__init__.py` 与 `cobble/inflection.py` 的 wheel 字节均等于冻结 Git 字节；PKG-INFO／inflection.py／README.rst／setup.py 共 4 个既有 sdist 文本摘要一致。复用既有 sdist 证据，未重复下载或枚举原 sdist。 |
| 历史许可证路径 | [官方 API：截至 a4f92a3 的 LICENSE 路径提交](https://api.github.com/repos/mwilliamson/python-cobble/commits?path=LICENSE&sha=a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37&per_page=100) | HTTP 200、内容 `[]`。此项仅说明所查 `LICENSE` 路径历史；全 tree 无其他同类文件的结论来自完整 tree。 |

## 附带 inflection 的原文来源

在 cobble 官方历史中，[提交 652743b](https://github.com/mwilliamson/python-cobble/commit/652743bf5c74147abbd5608820916e8f33a35d8c)（2015-08-08 12:33:45 UTC）首次添加 `cobble/inflection.py`。截至 0.1.4 的该路径 API 历史仅返回此提交。

找到 [jpvanhal/inflection 官方 0.3.1 标签](https://github.com/jpvanhal/inflection/tree/663982efaa1a99f677e20c342a7a75dd9c041c8d)，固定 ref `663982efaa1a99f677e20c342a7a75dd9c041c8d`，提交时间 2015-05-03 08:06:41 UTC，早于 cobble 的复制提交。该源码的 `__version__` 为 0.3.1；其前 11 行版权／许可头与 cobble 附带文件相同，`underscore` 函数的完整源文本也完全相同（AST 定位、仅比较文本）。这提供了特定历史副本的内容绑定；不声称 cobble 发布元数据指定了 inflection 0.3.1 依赖。

该历史版本的[原 MIT LICENSE](https://raw.githubusercontent.com/jpvanhal/inflection/663982efaa1a99f677e20c342a7a75dd9c041c8d/LICENSE) 已按原字节保存为 `frozen-inflection-0.3.1-LICENSE`：1062 字节，SHA-256 `4a3f52ac1012a90db398e4c55f1d1bea501dddafef8a4b3adb7533b1d820e148`，首行 `Copyright (C) 2012-2015 Janne Vanhala`。它可作为附带函数的历史原文证据，不能代替 cobble 主包版权通知或将整个 cobble 改判为 MIT。

## 主包仍缺什么

cobble 0.1.4 的 README／METADATA 仍只声明 BSD 类型及链接。其 README 引用的 [OSI BSD-2-Clause 页面](https://opensource.org/license/bsd-2-clause) 为通用文本，版权位置是年份与权利人的占位符；本轮保存该网页仅证明引用内容，未将它登记为上游随 0.1.4 提供的原 LICENSE，也未替上游填入作者、年份或版权主体。该页当前文本不作为历史版本原文的替代品。

主包许可门禁需要下列其中一种可认证材料：

1. 适用于 **cobble 0.1.4／提交 a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37** 的上游完整 BSD-2-Clause 原文，含实际主包版权通知、条件与免责声明；提供原官方 URL／不可变 ref 或原始附件、取得时间和 SHA-256。
2. 已有的维护者／权利人原始确认材料，明确版本／提交、主包权利人及版权年份、适用完整条款，并确认允许把该文本随此版本分发。可由用户提供原邮件（保留邮件头）或官方 issue／PR／release 原链接及原附件。本轮未发送任何联系请求；若需代为联系须另有授权。

当前新取得的 inflection 原文解决了附带文件的出处，不能消除上述主包证据缺口。未用 author 字段、新版文本或通用 SPDX／OSI 模板补造上游历史原文；不推进可分发结论。

## 验证与复核入口

`inspect-evidence.py` 使用 Python 标准库完成静态数据断言并生成 `provenance.json`：24 份捕获资料的大小／SHA、wheel RECORD 6 条、冻结 Git blob 9 项、wheel 源码 2 项、既有 sdist 文本 4 项、inflection 历史头部与函数对照。全部断言通过，退出码 0；这属于资料完整性验证，不是整包许可闭合或产品验收。

首次断言曾假定 inflection setup.py 直接填写版本常量；实际源码从 `inflection.__version__` 读取。已将核对调整为同时验证源码常量与 setup 引用，并按具体失败复验一次。上游代码未运行。

完整下载 URL、HTTP 200、最终 URL、原字节摘要、成员与绑定结果见 `provenance.json`。原始下载记录见 `download-results.json`；初次 PyPI JSON 与 tree 捕获由任务工具输出记录补入 provenance。`fetch-evidence.ps1` 是本轮自行编写的静态取证脚本；未修改系统执行策略，仅本次 PowerShell 进程使用执行参数。沙箱网络套接字受限后通过已授权的原生静态读取取得资料。

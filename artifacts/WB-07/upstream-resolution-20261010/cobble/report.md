# WB-07 cobble 0.1.4 主包许可深入上游取证

日期：2026-10-10。状态：**已找到第三方 conda 包随附的完整 BSD 文本，但仍未取得权利人明确适用于 cobble 0.1.4 的原版权通知／许可确认**。`closed=false`、`formalAcceptance=false`、`distributionAllowed=false`、`productionReady=false`。这些布尔值沿用项目收口门禁，不是本报告对软件许可效力作出的法律裁判。

本轮只写本目录；未更改产品、冻结交付包、正式 NOTICE、历史回执或契约，未安装、导入或执行上游代码，未发送邮件／issue／评论，未提交或推送，也未重跑整包验收。既有官方 wheel／sdist／完整冻结 tree／inflection 历史 MIT 证据复用 `../../license-followup-20261010/cobble-review/`，本轮不再下载这些相同发行资源。

## 新官方路线及结果

| 路线 | 实际结果及边界 |
| --- | --- |
| 官方 issue／PR／讨论 | API 完整返回 issue #1、PR #2、issue #3；无后续分页。#1 请求 conda recipe，唯一评论由第三方打包者链接 staged-recipes PR。#2 未合并，仅增加安装说明。**#3 已有人索取 cobble 0.1.4 完整版权／许可通知，查询时点 `2026-10-10T14:53:54.3003119Z` 的捕获结果为 `comments=0`，未取得回复。**这条请求由 `hourami` 于 2026-10-08 发出，本任务没有发送它，也不把请求正文当权利人答复。 |
| 版本 tag／发布附件 | 官方 `0.1.4` tag 明确指向 `a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37`；5 个 tag，releases API 为 `[]`，没有可再检查的正式 release 附件。 |
| 历史 README／初始代码 | 截至上述 frozen ref 的完整提交列表为 38 项，返回至无父节点的初始提交。README 路径只有 4 次提交；初始及两次中间原字节与既有最终 README 的 License 段落均一致，仅 BSD 名称和 OSI 链接，无实际版权行或完整条款。原始提交 `7faf725...` 的完整 patch 中，主代码最初为 `cobble.py`，没有版权通知。此项只证明所核查 README 全历史与初始／冻结主代码；不声称已读所有历史代码修订或私人资料。 |
| 同作者 Mammoth 历史 LICENSE | Python Mammoth `7457fb5.../LICENSE` 与 JavaScript Mammoth `5eda4a6.../LICENSE` 原字节一致，确实包含 2013 年 Michael Williamson 版权和完整 BSD 两条款。但两份文本都没有 cobble、0.1.4 或 cobble ref 的适用范围说明，不能仅因同作者、依赖关系或条款相同而移作 cobble 的原许可证。 |
| 作者项目站／旧文档线索 | 官方 `https://mike.zwobble.org/`、`/projects/`、`/projects/mammoth/` 已静态捕获。项目页介绍 Mammoth 多语言实现，没有覆盖 cobble 全版本的统一版权／许可声明。索引中出现的 `https://cobble.readthedocs.io/en/latest/` 当前返回 HTTP 404；不把索引、文档页版权或同名项目当主代码版权证据。 |

官方查询入口：[cobble issue #3](https://github.com/mwilliamson/python-cobble/issues/3)、[cobble PR #2](https://github.com/mwilliamson/python-cobble/pull/2)、[截至 0.1.4 的 README 历史 API](https://api.github.com/repos/mwilliamson/python-cobble/commits?path=README.rst&sha=a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37&per_page=100)、[0.1.4 tag](https://github.com/mwilliamson/python-cobble/tree/a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37)。

## conda 新候选原文：确实随包，权利人出处仍欠缺

通过 [Anaconda 同版包 API](https://api.anaconda.org/package/conda-forge/cobble) 找到 `cobble-0.1.4-pyhd8ed1ab_0.conda`。只进行 ZIP／TAR 静态读取。10913 字节，SHA-256 `71f035deb2df1d6be9a517fe11ee5bcc92f245d6e2141fb11124d20fc318022d`，与发布元数据一致。其 `cobble/__init__.py`、`cobble/inflection.py` 原字节分别与官方 frozen 0.1.4 完全相同；recipe 指向官方 0.1.4 sdist，SHA-256 `de38be1539992c8a06e569630717c485a5f91be2192c461ea2b220607dfa78aa` 与既有 PyPI 证据一致。

该 `.conda` **确实随包包含**完整两条款、免责声明与一条主包版权候选行：`Copyright 2024 [mwilliamson](https://github.com/mwilliamson)`。同一文本位于 `info/recipe/LICENSE` 和 `info/licenses/LICENSE`；后者在 `.conda` 的 `pkg-*.tar.zst` 中，不能因为 `info-*.tar.zst` 中没有这个路径而判定整包没有正文。两处、固定 feedstock 原文件和原始 PR 重建文件的字节均一致：1301 字节，SHA-256 `4e07167036490b84ae932218934f5474ec2bf51fb55006e426fd4cfbb2621ee5`，文件末尾没有换行。

包内 `info/about.json` 将 recipe 来源绑定到 `conda-forge/cobble-feedstock` 的提交 `32745e73b81f3d790cf9217ce3fcb4b34aad05ab`、维护者 `sarthakpati`。从 [staged-recipes PR #28581 原始 patch](https://github.com/conda-forge/staged-recipes/pull/28581.patch) 可直接追溯：Sarthak Pati 于 2024-12-15 新增 `recipes/cobble/LICENSE`，包含上述候选版权行。它是在第三方配方中新增的文本；所查 PR 评论只有自动 lint 和打包者请求审查，reviews／inline review comments 均为 `[]`。该文件未给出权利人对年份／版权主体／精确文本的原始声明链接或附件。

另在作者的 [python-mammoth issue #143](https://github.com/mwilliamson/python-mammoth/issues/143) 找到实际作者回复：2024-03-29 表示不了解 conda 且对他人添加包没有强烈意见；2026-09-18 因包看来已添加而关闭 issue。这证明作者知晓第三方打包，**回复没有确认候选版权行、2024 年份、完整许可文本或其对 cobble 0.1.4 的具体适用性**。因此本报告不推断上述第三方文本就是作者原 LICENSE，也不推断文本为虚假或未经允许；现有资料欠缺作出该版本原文／真实版权绑定判断的必要认证。

## 关键原字节与不可变来源

| 本地证据 | 原来源（完整固定 ref） | bytes | SHA-256 |
| --- | --- | ---: | --- |
| `conda-origin-recipe-LICENSE` | https://raw.githubusercontent.com/conda-forge/cobble-feedstock/32745e73b81f3d790cf9217ce3fcb4b34aad05ab/recipe/LICENSE | 1301 | `4e07167036490b84ae932218934f5474ec2bf51fb55006e426fd4cfbb2621ee5` |
| `python-mammoth-historical-LICENSE` | https://raw.githubusercontent.com/mwilliamson/python-mammoth/7457fb5d5b38a971806ed979461626d0d8dc921f/LICENSE | 1307 | `6663bbd049205d38a496ccacb412a151980b444627d38de218b3b809aef330f1` |
| `mammoth-js-historical-LICENSE` | https://raw.githubusercontent.com/mwilliamson/mammoth.js/5eda4a6a5ba8fd7ca9204d8d3646b48b29849719/LICENSE | 1307 | `6663bbd049205d38a496ccacb412a151980b444627d38de218b3b809aef330f1` |
| `cobble-README-initial.rst` | https://raw.githubusercontent.com/mwilliamson/python-cobble/7faf725a2e309d17486a8b5f183faea5e490c5cc/README.rst | 587 | 以 `provenance.json` capture 中逐项原字节摘要为准 |

其余 34 份原捕获（33 个 HTTP 200、旧文档入口 1 个 HTTP 404）的完整 URL、取得／结束时间、最终 URL、响应头、大小及 SHA-256 全部保存在 `download-records.json` 与 `provenance.json`。固定源、候选许可证字节和第三方出处分别保留，未修改正文或替上游填写年份。GitHub 17 次 API 调用均保留限流头；最后响应为 remaining 6、reset Unix `1791645511`，此后未继续查询。

## 外部阻塞与可操作收口条件

本轮已检查有希望的公开官方历史、发行附件、同作者许可、作者项目页以及实际第三方同版 notice 的来源。现在具体缺少的是**权利人对主包版权通知、完整文本与版本适用范围的认证**，而非再找一个通用 BSD 模板。

可解除该缺口的材料之一：权利人提供完整 BSD-2-Clause 原文（包含实际版权主体／年份、两条保留条件和免责声明），明确适用于 **cobble 0.1.4／`a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37`**，并给出可认证的官方固定来源／原附件；或者权利人明确确认本轮已保存的第三方候选正文及其版权行对该版本有效并允许随其分发。确认材料须保留原邮件头或官方 issue／PR／release URL 与原字节，取得时间及 SHA-256。

`maintainer-request-draft.md` 提供中英文可审阅草稿，可引用现存 issue #3 继续询问。草稿未发送；本任务没有外部联系授权。取得上述新材料前，主包缺口保留，不能把 conda 候选行加入正式 NOTICE 并据此清除门禁，也不能使用 Mammoth 的 2013 通知或 inflection 的 MIT 原文代替主包许可。

## 验证范围及结果

`inspect-conda.py` 已退出 0：3 个 ZIP 成员、两个 TAR 静态清单、12 份定点原成员捕获、发布物 SHA、原码字节和随包 notice 位置均可复核。`verify-evidence.py` 已退出 0：34 份 HTTP 原字节、4 份复用冻结原字节、12 份 conda 原成员摘要、4 个 README 版本、0.1.4 tag／38 项 frozen history、同版源码、配方和许可来源绑定的全部断言通过。`test-evidence.py` 已退出 0，13/13 测试通过，含篡改／截断／非法路径／HTTP 失败拒绝及 Git 无末尾换行的精确重建。见 `verification.json`。

本地下载脚本首次因 PowerShell JSON 数组包装方式失败，纠正后完成全部静态捕获。初次本地断言还纠正了初始代码 import 头的错误假设，并发现 Git `No newline at end of file` 必须保留；两类具体问题修正后通过针对性复验，原始捕获不变。这些结果只证明资料完整性与所述事实绑定，不证明 WB-07 许可闭合、全套产品验收或生产就绪。

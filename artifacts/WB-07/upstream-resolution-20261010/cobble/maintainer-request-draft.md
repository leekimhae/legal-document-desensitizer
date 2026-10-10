# cobble 0.1.4 权利人原文索取草稿（未发送）

状态：供用户审阅。没有创建 issue、发表评论、发送邮件或联系任何人。已有公开请求为 https://github.com/mwilliamson/python-cobble/issues/3；本轮捕获时该请求尚无回复。可在获得明确发送授权后，选择该已有话题或维护者认可的渠道，避免重复创建同类请求。

## English draft

Subject: Exact BSD-2-Clause notice and copyright for Cobble 0.1.4

Hello Michael,

We are preparing redistribution attribution for software that includes Cobble 0.1.4. Could you supply the complete package-level BSD-2-Clause notice applicable to this release, including the actual copyright holder and year(s), both conditions, and the disclaimer?

The version we need to bind is:

- PyPI Cobble 0.1.4; official Git tag 0.1.4 and commit `a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37`.
- Official wheel SHA-256: `36c91b1655e599fd428e2b95fdd5f0da1ca2e9f1abb0bc871dec21a0e78a2b44`.
- Official source distribution SHA-256: `de38be1539992c8a06e569630717c485a5f91be2192c461ea2b220607dfa78aa`.

The official release README declares 2-Clause BSD and links to the OSI text; the reviewed wheel, source distribution and frozen Git tree do not contain a full package-level copyright/license notice. We have separately retained the MIT notice for the vendored `cobble.inflection` code and are asking here about the Cobble main package.

We also found a full BSD-2-Clause text in the conda-forge Cobble 0.1.4 recipe and package, originally added in https://github.com/conda-forge/staged-recipes/pull/28581. It begins with `Copyright 2024 [mwilliamson](https://github.com/mwilliamson)` and has SHA-256 `4e07167036490b84ae932218934f5474ec2bf51fb55006e426fd4cfbb2621ee5` (1301 bytes, no final newline). Its fixed source is:

https://raw.githubusercontent.com/conda-forge/cobble-feedstock/32745e73b81f3d790cf9217ce3fcb4b34aad05ab/recipe/LICENSE

If this is the correct notice for your Cobble 0.1.4 code, please explicitly confirm its copyright line, the exact full text, its application to the tag/commit above, and that we may include it with redistribution of that version. If it is not the correct notice, please provide the authoritative notice instead. We do not want to infer a copyright year or use another project's license by mistake.

A reply in the existing upstream issue, a version-bound official LICENSE file, or an original attachment would allow us to preserve a clear audit trail. There is already a related request at https://github.com/mwilliamson/python-cobble/issues/3; we are referring to it to avoid duplicating the topic.

Thank you.

## 中文审阅稿

主题：请求确认 Cobble 0.1.4 的完整 BSD-2-Clause 通知及真实版权信息

Michael 您好：

我们正在为包含 Cobble 0.1.4 的软件整理分发署名材料。请提供明确适用于该发行版本的主包完整 BSD-2-Clause 许可通知，包括实际版权主体、年份、两条保留条件和免责声明。

需要绑定的版本是 PyPI Cobble 0.1.4、官方 tag `0.1.4`、提交 `a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37`。官方 wheel SHA-256 为 `36c91b1655e599fd428e2b95fdd5f0da1ca2e9f1abb0bc871dec21a0e78a2b44`，sdist SHA-256 为 `de38be1539992c8a06e569630717c485a5f91be2192c461ea2b220607dfa78aa`。

该版本 README 声明 2-Clause BSD 并链接 OSI 页面，但已核查的官方 wheel、sdist 与固定 Git tree 没有完整主包版权／许可通知。附带 `cobble.inflection` 的 MIT 通知已单独保留，本次请求针对 Cobble 主包。

我们还找到 conda-forge 的同版配方和实际包随附的完整 BSD 两条款文本，其最初由第三方在 PR `https://github.com/conda-forge/staged-recipes/pull/28581` 加入。首行是 `Copyright 2024 [mwilliamson](https://github.com/mwilliamson)`；1301 字节、末尾无换行、SHA-256 为 `4e07167036490b84ae932218934f5474ec2bf51fb55006e426fd4cfbb2621ee5`。固定原文件链接见英文稿。

如果这份文本就是适用于您 Cobble 0.1.4 代码的正确通知，请明确确认版权行、完整正文、对上述 tag／提交的适用范围，以及允许我们将其随该版本分发。如果不正确，请提供权威通知。我们希望依据您的明确材料保留版权信息，避免自行推断年份或借用其他项目许可。

可在已有上游 issue、官方带版本绑定的 LICENSE 文件或原始附件中提供答复，以便保留来源及审计记录。已有相近请求位于 `https://github.com/mwilliamson/python-cobble/issues/3`，可延续该话题。

谢谢。

# WB08 post-run follow-up independent review

结论：未发现阻止本轮后补修复与证据提交的缺陷。此结论只针对本次测试登记、SymPy 检出字节修复及接续文档边界，不表示产品完整回归通过、WB08 验收完成或可进入 WB09。

## 已核查

- `tools/regression/categories.mjs` 的差异只有两行新增：wb08-ui-candidate 进入单元类别、wb08-ui-populated 进入端到端类别。没有删除旧成员、改写断言或扩大跳过范围。登记后 4/4 记录同时保留六项既有未登记文件；旧 T09.1 回执未被更新成当前来源。
- 相对全量开始提交 f5e6498a，当前 desktop、python-core、tests、tools 范围内仅 categories.mjs 有内容差异。后补修复没有引入新的产品或测试断言变化。
- SymPy 两份工作树文件已逐字节对比 e918e709 的固定 Git blob：LICENSE 7885 bytes，SHA-256 07a5e9819f727b4986ad2829c7a29a6320d42575f720eb24d71b7fef573a0286；LICENSE-latex.txt 1075 bytes，SHA-256 007bc30a58fa40a996e772047120de4eaf31f5110e4f9c3b5f93fcdfbe2eaca1。它们等于原有 pin；Git 内容 diff 为空。status 的 M 不能据此解释为许可条款发生变化。
- 新局部 .gitattributes 仅指定这两个文件 text eol=lf。根 .gitattributes、SymPy provenance、tools/release/manifest.mjs、release-supplementary.test.mjs、旧 T09.1/full-regression-acceptance.json 的实际 SHA 与修复前保护记录一致。
- 静态审查 restore-sympy-fixtures.mjs：仅两个字面量路径；先检查文件类型与真实路径边界、CRLF→LF 后的尺寸与 SHA、固定 Git blob、局部属性；两文件都通过后才允许 --apply 写入。无改 pin、许可文本或忽略失败分支。未执行该守卫。
- 保存的红/绿日志真实为选中六项：5 pass/1 fail → 6 pass/0 fail，cancelled=0、skipped=0；green-result 命令明确 --test-name-pattern=SymPy。未匹配测试未执行，不能称整文件通过。文档及 validation.json 保留此边界。
- 22 份 SymPy 归档文件逐项 SHA/bytes 与复制核验记录一致。15 份原回归固定归档与 continuation-scope 的原始 SHA/bytes 一致；原 archive-scope.json 的 SHA 仍为 fc1131bfd460896f8830fd9d545f41b822dc2fd156ec4b93d9421a6cac0b634b。
- 四条被全量运行改写的历史路径当前相对 HEAD 没有 diff；其本次生成内容另存于 generated-during-regression 并有保全清单。未把新产物覆盖后伪装为旧回执。
- 接续文档明确保留产品 2198=2134 pass+64 fail、Demo 81 pass、exit 1/0；后补 4/4 和 SymPy 6/6 不减写原 64 失败。三个真实断言仍未收口，预览确认解释只写为静态线索，没有冒充已证明唯一根因或新包功能通过。
- 文档区分 f5 全量开始提交与运行期间 1db 文档/固定证据提交，不声称整棵树始终固定；后补登记另列。包身份仍绑定既有 f5 工具/构建、104a UI，staging 的 sourceCommit 明示 caller-supplied，未把当前后补目录登记误称为已重建软件。
- 目标另一台电脑与干净机仍 NOT_RUN；functionalAcceptance、formalAcceptance、cleanEnvironmentVerified、distributionAllowed、productionReady、powerLossTested、wb09HandoffReady 均 false。旧 inflection 完整 ZIP 合成继续暂停。

## 非阻塞记录提示

registration-followup/registered-check.log 的 scope 字段沿用了准备期文案 “Prepare only while full pnpm test is running”。该检查实际时间、registration-followup/validation.json 的 sourceChangeAfterFullRunExit=true 和当前文档已明确属于退出后的定向检查。审查不改写原回执；引用时以其时间和后补 validation 的边界共同解释，勿将该旧字段单独当作运行期间已修改源码的证据。

## 审查边界

本次只执行 Git diff/status、文件读取、SHA/bytes 与固定 Git blob 比对；没有重跑测试、native、真实包、许可调查或全量回归。未改产品、历史回执、原快照测试、文档或正在维护的分类材料。64 项的逐条分类由独立分类记录承担，本次不重做该分类。父代理通知的证据/导航 19/19 不作为本审查另一次执行结果。


审查快照：2026-10-24T03:11:03.882Z

- tools/regression/categories.mjs | bytes=29592 | sha256=fbce196b17026650cec76f1b59d86371b0449c26e7c469ad5aa5082bdf5d83b4
- references/release-licenses/sympy/1.14.0/.gitattributes | bytes=50 | sha256=a12f4cc62cc6aa9aca20f47187eb30068e7b3f01362f1a6c760dfd39483d6ac2
- artifacts/WB-08/ui-integration-20261023/sympy-fixture-followup/restore-sympy-fixtures.mjs | bytes=3139 | sha256=245f5c361e44fe7d9b6dfced87ee9182825563cd71dfc62c502b53ad90fff757
- docs/verification/WB08-UI-合入与接续-20261023.md | bytes=9095 | sha256=7c8df1b0189ad3dd7c4ee3234fb73865285d9321187dbd66e4b3c94b76e06fb1

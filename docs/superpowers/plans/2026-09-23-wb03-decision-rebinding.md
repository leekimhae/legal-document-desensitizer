# WB-03 决定重新绑定实施计划

规格：`docs/superpowers/specs/2026-09-23-wb03-decision-rebinding.md`；业务规则：`docs/WB-01-接线与权限设计.md` §4.9.9；验收用例：`docs/WB-03-交接清单.md`。

1. **代际与上下文的纯逻辑。** 先在 `tests/product/decision-regroup.test.mjs` 和相应 Python 单测写红例：无关行、成员改变但 entityId 不变、只改 entityId、撤销不复活、值异常拒绝、v1 不在效。修改共享决定契约、TS `decision-journal.ts`、Python `sensitive/decisions.py` 与批量 scope 摘要；运行定向测试和跨语言 pin。记录每次红绿证据，完成后本地提交。
2. **写前见证与两代存储。** 先写普通读与崩溃用例 7a 至 7d、T1 至 T4/T6。创建 `00_任务配置` 的 Main 专属见证；扩展 `decision-journal-store.ts` 的两代读取、闭集、序号及前缀枚举。见证先于 v2 头；不可证明的中断具名拒绝。运行存储与恢复定向测试，完成后本地提交。
3. **Main 门与合同。** 先写 `review.decide`/`batch.apply` 的陈旧上下文、筛选视图不污染全案摘要及幂等重放测试。修改 `case-controller.ts`、`case-contract.ts`、批量契约及生成脚本所需源；重新生成 pin，运行 IPC、合同与控制器测试，完成后本地提交。
4. **完整验证与交接。** 重建原生宿主；运行决定、批量、恢复、Main/UI 实窗路径和项目要求的 lint/typecheck/schema/test。只在这些门通过后开放渲染层写入。更新 WB-03 验收、交接清单、任务状态和操作日志，记录 T5 与双侧删除限制；本地提交，不推送。

每一项都先确认失败测试对应缺陷，再改实现，随后只重测受影响范围；执行前保留现有未跟踪产物，不清理、不覆盖。任何阶段未通过都如实保留红项，不把设计检查或单台通过写成整体收口。

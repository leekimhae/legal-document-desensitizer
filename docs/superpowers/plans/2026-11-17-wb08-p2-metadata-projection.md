# P2 Metadata Failure Projection Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for the coupled recorder/provider task; independent read-only review validates privacy and unchanged guards.

**Goal:** 只补安全失败投影，定位此前METADATA合并阶段，不推断或修复真实客机根因。

**Architecture:** provider的现有失败边界向私有单次调用缓存附注固定标量；recorder在原异常投影边界按异常引用取回并白名单复制，合并当前已有安全缓存。entry/native-entry只加可选纯内存lookup以接到原catch投影点，runner和所有权逻辑不改。

**Tech Stack:** PowerShell5.1、Node本地测试、现有C# Fake API。

**Spec:** [已批准设计](../specs/2026-11-17-wb08-p2-metadata-projection-design.md)。

## Constraints and review

- 无客机/broker/产品/实际P2身份、manifest、输出或claim；不续采05、不P3/R4，不推送。
- 不新增来源/属性补读，不改guard/预算；附注失败不覆盖原错误，未知值不猜测。
- raw消息、CommandLine、标题、Value、嵌套异常、任意Data/类型名称不进入报告。
- 闭包helper须显式捕获；失败字段getter只按原路径读，成功字段不污染后续PID或预算错误。
- 旧证据定点SHA保全；本轮日志仅新flat前缀p2-metadata-projection-20261117-01-*。

## Task 1: TDD and implementation

Modify tools/wb08/p2-recorder/{recorder,provider,entry,native-entry}.ps1；新建tests/product/wb08-p2-recorder-metadata-projection.test.mjs。entry两文件仅透传可选lookup，不改启动/所有权/回收。

- [x] 写7类Fake行为红例，运行并确认全部因缺失安全投影失败；C#using组合夹具错误单列，不当有效RED。
- [x] provider仅在原读取/失败点向私有Store附注，保留原异常与query/guard；recorder四字段/安全缓存白名单复制，独立call/node阶段，不读取异常Message/Data。
- [x] 16新例GREEN，覆盖隐私/调用次数/首错/回收/局部加载与传播；相关recorder/provider/runner/entry/native-entry136回归、PS5.1解析及lint通过。
- [x] 独审关注伪造Data、可执行getter、每PID上下文重置、嵌套异常与首错保持；边界RED后修复并定点复验，真实owner runspace+具体provider+全Fake单例通过。
- [x] 更新报告/导航/任务/日志；导航5项均通过（长度失败只复验该项），本计划所在本地提交为回滚点，停止；真实再测另批。

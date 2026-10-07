# WB-05 工作区注册独立复审

基线：533bc34；新工作区模块、WorkspaceStore 集成、新原生测试和实施看板 diff；只读 reviewer `wb05_workspace_final_review`，未委派测试、构建或服务。

发现 1 项 Important：完成项 origin 永久保留，却在其他案件 open/create 前全局验证。重命名该项发布父目录后，健康 v1/v2 均无法打开或新建。

真实反例 workspace-v2-review-red.log/exit：0/1、exit 1。修复：完成项不是恢复作业，跳过全局重初始化；目标读取仍完整验证 origin/格式/实际身份。workspace-v2-review-green.log/exit：3/3、exit 0，覆盖无关案件打开/两版新建、受损案件拒绝及格式/配置绑定；最终整组结果另见 workspace-registration-verification.json。

复审确认：阶段原始摘要链与持读保护；重新打开新元数据时按预期字节验证；两格式 SHA/epoch/真实根身份校验；完成分支不重新初始化资源；配置修订/恢复不改变 storage。看板实施中不计通过。

范围裁定：mkdir 到身份记录落盘间隙只安全拒绝，需人工处理，不宣称自动恢复；完成 origin 在目标读取验证，全局恢复不充当健康扫描。createdAt 等非存储配置字段沿用旧配置语义，本阶段不证明历史展示元数据不变。全部业务读者、发布、迁移、renderer 启用和生产验收均待后续。原生效果与残留由实现者另行实测。

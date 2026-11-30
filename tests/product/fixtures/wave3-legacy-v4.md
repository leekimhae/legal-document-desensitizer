# Candidate 11：冻结的 v4 合成兼容固件

`wave3-legacy-v4.json` 由基线 `e50474b9` 中的实际 Python 扫描、分组、复核决定及 v1/v2 签署实现生成，**不是把当前 v5 输出改写版本号**。所有人名、企业名、正文及账号均为合成数据；不是用户既有案件，也不证明任何真实案件的业务正确性。

- SHA-256：`9868baaead51c4c7328eecb7586769a99f64d8b3494a224c39155e2af546b3bd`
- 固定日期、材料 ID、复核人及来源提交；生成时的临时目录不进入固件。
- 包含未增强的 v4 扫描/分组、其真实复核列表和决定日志、真实格式的 v1/v2 已签记录及计算所需的合成发布快照。
- Python 回归验证原版本解析、继续复核、按旧扫描续分组、新扫描只写 v5、两代首次签署、未知版本/错源拒绝以及固件原字节不变。
- Node 回归经实际 Main 控制器/存储重开并续办 v4，并经实际 SidecarHost/AppContainer 计算 v4 签署；另在签署作业与 IPC 边界拒绝版本错配和调用方指定版本。合成导入/签署快照使用现有测试构造器，不冒充独立客机 UI 验收。

## 重新生成（仅在显式复核后）

在新的临时目录中用 `git archive e50474b9` 导出下列原件，保持其相对结构：

- `python-core/desensitizer_core/sensitive/`
- `python-core/desensitizer_core/publish/{signature_v2,publication_v2,atomic_release,windows_acl}.py`
- `python-core/tests/test_sensitive_signature.py`

从仓库根目录调用：

```text
.runtime/paddleocr-cpu/python/python.exe -X utf8 -B tools/sensitive/freeze-legacy-v4-fixture.py <基线导出根> <新固件路径>
```

生成器会确认实际载入的规则版本是 v4。请使用新输出路径并比较原固件 SHA；不得因为当前版本测试失败就将旧固件整体替换为 v5，亦不得把合成兼容固件写入任何现有案件或发布目录。

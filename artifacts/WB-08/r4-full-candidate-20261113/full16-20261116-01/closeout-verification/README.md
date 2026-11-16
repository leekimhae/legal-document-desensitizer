# R16 首错收尾 ZIP 独立校验

验证器只在宿主 Python 读取元数据和 ZIP；不解压执行任何成员，不接触 VM/RPC/产品。普通 PS5.1/STA 是否实际执行由 Root 保存的客机收集原件证明，本程序校核其记录与原始关闭回执；本机语法/fixture 通过不冒充客机执行。

```powershell
.runtime/python/python.exe artifacts/WB-08/r4-full-candidate-20261113/full16-20261116-01/closeout-verification/test-verify-r16-evidence.py
.runtime/python/python.exe artifacts/WB-08/r4-full-candidate-20261113/full16-20261116-01/closeout-verification/verify-r16-evidence.py <收尾下载目录> --host-root <full16宿主证据绝对目录> --out <新的验证JSON>
```

下载目录须含客机 `result.json` 及其指定 ZIP；ZIP 内为三份协议元数据、`runtime/`、`new-case-after-normal-close/`、`output/` 的精确成员集合。host-root 须含原始首错/回执/stdout/空 stderr、step01、settled、当前扫描 proof/audit、86目录 preflight 和真实关闭身份/原回执；其同级旧 full15 保护记录作为旧四 pin、七档案和31＋13旧案文件的独立基线。

校验覆盖总大小/SHA、CRC、目录安全与零载荷、精确成员、逐件大小/SHA、源 before/copied/after 稳定、当前六原件及扫描容器、旧86目录身份/SDDL、五项候选 pin、原始首错、正常关闭和普通入口策略。拒绝恢复明文文件、分组/resolve及后续业务 intent、旧案来源路径和收集输出递归。

归档校验 `status=PASS` 只说明证据完整性与保护核对通过。业务结果固定为第1、2步 PASS，第3步 FAIL，第4–10步 UNKNOWN；扫描准入 `FACTS_ONLY`/`admissionAllowed=true` 不提升第3步或整体验收。

旧 R15 四项 `oldPinnedFiles` 原 schema 只记录路径与 SHA，没有大小字段；验证器严格比较四 SHA，并单独登记本轮观测大小，不把缺失字段解释成大小 `null` 或声称已有旧大小基线。七项旧档案及31＋13旧案仍严格比较原有大小与 SHA；任何原基线已有大小的四 pin 同样必须逐字节数相等。最初因 schema 断言错误产生的 FAIL 输出保留，新断言只重验同一 ZIP。

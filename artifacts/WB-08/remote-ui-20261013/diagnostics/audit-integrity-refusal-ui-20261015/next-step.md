# T完整性预检查拒绝：只查看mapping激活目录

当前同版17bfe905恢复页审计读取0条，三项校验报SENSITIVE_INTEGRITY_INPUT_INVALID。用户直接确认没有弹口令窗口，直接报错；三项claims尚未返回，不按校验通过登记，也不把它当错误口令。

源码mappingSnapshot先读V2已激活vault.seal，之后才提示口令；mapping为空或容器/业务绑定无效可在此前同码拒绝。V2读取已经接入，不能泛称旧路径不兼容。普通renderer未找到vault.seal调用，resolve和发布不自动封存映射，因此优先候选是未创建映射，但必须确认T实际状态。此前指引直接校验，遗漏了映射存在性前置；未创建口令时不应凭空要求原口令。

在T电脑按Win+R，粘贴下面路径并回车：

```text
%LOCALAPPDATA%\CaseRedactor\workspaces\6c0b6283-3d31-4ec1-addc-cdc81b1176fc\04_审计与恢复\state-v2\mapping\successors
```

只截图该目录的文件列表（包括是否为空），若路径不存在则保留错误截图。不要打开或上传mapping/objects里的container.json，不需要任何口令、salt内容或密钥。保持工作台/原案/当前发布版，不重建映射、恢复、重发布或清理来掩盖现状。

空successors列表可支持当前目录无激活代际，仍结合既有锚点核对；非空则继续核验协议successor元数据与所指对象存在性，不直接判损坏。审计0条只涉及04_审计与恢复/audit-log.jsonl，resolve/决定/发布幂等和代际记录是其他留痕体系。

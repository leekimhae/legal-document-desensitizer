# 原T读回失败的本地定位

用户只回交错误截图，原report/state/实际执行脚本仍待收。冻结源码SHA保持`344a76b68a7cef7e6089e0c04511a42b5def14296fb7c26649a046b61dfd98f3`，本轮未修改工具实现或原81项mock。

本机`C:\Windows\System32\WindowsPowerShell\v1.0\Modules\NetSecurity\NetSecurity.types.ps1xml`的4–9、19–22、28–31行分别定义MSFT_NetFirewallRule的Name→InstanceID、Group→RuleGroup和读取Profiles的Profile字段。冻结工具第167行仅枚举CimInstanceProperties，故转换后丢失这些ETS字段；第387–388行转换并检查，Assert-WB08RuleScope第306行读取Name时在严格模式抛错。

`scratch/ets-cim-readback-repro.ps1`只自建内存CimInstance并挂ETS字段，不查询真实CIM或防火墙。默认规则包装器匹配一个CIM对象，转换前有Name/Group/Profile，转换后三者均丢失；PS5.1/7均抛PropertyNotFoundStrict，PS5.1中文消息与截图一致。原生CIM属性元素自身有Name，夹具没有数组嵌套。`scratch/repro-run-results.json`及两引擎结果保留原字节，执行器exit0表示成功记录该预期缺陷，不表示Apply或工具功能通过。

既有规则mock使用已有Name的普通对象，CIM测试只覆盖Enabled，未覆盖这个实际类型边界。此为已证本地实现缺陷，与目标截图高度一致；目标唯一根因、实际创建数量和baseline落盘情况必须待原回交核实，不将本地复现替代现场原证据。

当前停止产品启动、再次Apply及原Restore，不删除规则、状态或收据。后续先核整个原工具目录的脚本/pin/state/results，再以真正CIM＋ETS结构补失败回归并修复，另核部分规则接续。未执行真实FW、产品/模型/OCR/G/full或自动清理；既有交付收据保持历史。

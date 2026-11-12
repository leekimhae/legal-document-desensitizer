# 流式 ZIP 独立审查（2026-11-12）

结论：未发现 P0/P1/P2 问题；对当前完整包继续封装不提出阻断意见。发现一项 P3 Windows 文件名长度边界，见下文。该结论仅覆盖被审版本与小型合成故障验证，不替代最终 3.85 GB 候选包的独立解压与全量摘要核对，也不提升 WB-08 的任何验收或分发门禁。

## 范围与版本

- `tools/portable/stream-zip.mjs`，215 行；SHA-256 `72cbef70b2a29f3421d88ae28c216d292e3ce3f6365f15e0dfa136cba9fe717d`。
- `tests/product/stream-zip.test.mjs`，228 行；SHA-256 `a83da561bd35ec255eb1599496b8dbd47b538fe8eb61ef3ceaffde5b68fcddee`。
- 定点核对旧 `zip-write.mjs:29-38` 导出的分块 CRC 实现；未修改旧 ZIP reader/writer、被审实现或既有测试，未执行提交。
- 已读 `stream-zip-green.log`：9/9，exit 0 的记录包含 .NET 实际解压和 32 MiB 分配上限验证；本次未重复运行已通过的同版本测试。
- 独立探针全部使用最多 2 MiB 的合成源；未读取、复制或运行真实模型。

## 发现

### [P3] 允许超过 Windows 单个路径分量上限的 ZIP 名称

位置：`tools/portable/stream-zip.mjs:27-40`，以及 `tests/product/stream-zip.test.mjs:77-90,145-157`。

`checkName` 检查整体 ZIP 名称的 UTF-8 65535 字节上限、分隔符、设备名与碰撞，但没有限制每个 `/` 分量的 UTF-16 长度。使用 `name: 'x'.repeat(256)` 和正确的 20 字节合成 payload 元数据，writer 成功返回一个 632 字节的完整 ZIP；本机 Windows .NET `ZipFile.ExtractToDirectory` 报 `PathTooLongException`。同一目录直接用 Node 创建 255 字符文件名成功，256 字符失败（本机错误码为 `ENOENT`），排除了仅由深层测试目录触发的差异。

复现记录：`stream-zip-review-probe-rz8iVF/windows-names.json` 的 `long-segment`，以及 `windows-components.json`。最小调用即：为 `Buffer.from('synthetic-name-probe')` 计算 bytes/CRC/SHA，传入 `writeStreamZip({output, entries:[{name:'x'.repeat(256), data, bytes, crc, sha256}]})`。

建议在预检阶段拒绝 `part.length > 255`，并增加多字节/代理对与 255/256 分界测试。完整解压后的总路径上限依目标位置和解压器决定，应由封包清单及安装位置规则另行检查。

严重程度为 P3：当前真实 Windows 源树本身不会产生这种超长单分量；该反例仅说明通用 API 和生成的 `data` 名称缺少防御性限制。尚未发现当前实际包含该类条目。

## 字节格式与边界核对

| 项目 | 结果 |
| --- | --- |
| local header | 30 字节；版本 20、UTF-8 bit 11、method 8、时间 0、DOS 日期 0x21，name length 位于 +26。 |
| CRC/size 回填 | 验证实际字节后从 `localOffset + 14` 顺序回填 CRC、compressed u32、uncompressed u32；+18/+22 偏移正确。bit 3 未置位，故无需 data descriptor。 |
| deflate | `createDeflateRaw` 产生 ZIP method 8 的原始 DEFLATE 流；空文件也通过同一路径。 |
| central header | 46 字节；字段位置与 local header 对应；made-by 高字节 0 表示 FAT/MS-DOS，external attributes 0x20，local offset 位于 +42。 |
| EOCD | 22 字节；两个 entry count 位于 +8/+10，central size/offset 位于 +12/+16；磁盘编号及注释长度保持 0。 |
| 经典 ZIP 上限 | 预检拒绝单成员/总原文大小的 0xffffffff 及以上、entry count 的 0xffff 及以上；每次 append 在写入前检查最终位置，覆盖 payload、central 与 EOCD。无整数截断到 u32 的成功路径。 |
| 大成员读取 | 源流、CRC、SHA、deflate 与 sink 按 64 KiB 块处理；不把单个大模型拼成 Buffer。保留的清单仅有条目元数据。 |
| 名称/路径 | 预检拒绝绝对路径、反斜杠、冒号、空/点分量、末尾点空格、设备名、非法控制字符、未配对代理项、大小写别名与文件/目录前缀冲突。 |
| 输出/源保护 | 输出 `wx`；源通过只读 `createReadStream` 打开；输出已存在时先拒绝，故词法别名之外的已存在硬链接/目录别名也不能被截断覆盖。 |

注：源 `lstat` 与后续打开之间不是同句柄原子快照；实际 bytes/CRC/SHA 验证保证被写入的源字节必须与清单相同。未发现该间隔导致现存源文件被改写的代码路径。

## 独立故障与背压验证

可复现脚本：`stream-zip-review-probe-rz8iVF/fault-injection.mjs`。从项目根执行 `node artifacts/WB-08/final-closeout-20261112/stream-zip-review-probe-rz8iVF/fault-injection.mjs`。脚本通过 `syncBuiltinESMExports` 注入文件句柄与源流故障，不修改被审文件。

运行结果：`stream-zip-review-probe-rz8iVF/fault-run-JYhc9V/results.json`，脚本 exit 0，7/7 场景断言通过。

| 注入场景 | 实际结果 |
| --- | --- |
| 每次最多写 7 字节 | 26 次写入，成功；独立 raw inflate 与原 payload 相同，local CRC 正确，EOCD 存在。 |
| 第三次写抛错 | reject `INJECTED_WRITE_FAILURE`；保留 43 字节 partial，无 EOCD，close 一次。 |
| 第三次写返回 0 | reject `ZIP_OUTPUT: short write`；保留 43 字节 partial，无 EOCD，close 一次。 |
| 源读至 128 KiB 后故障 | reject `INJECTED_READ_FAILURE`；无 EOCD，close 一次，源全部字节仍相同。 |
| 每次输出延迟 5 ms | 2 MiB 随机文件成功解压；最大并发写 1，最多超前读取 196608 字节，源全部字节仍相同。 |
| `sync` 抛错 | reject `INJECTED_SYNC_FAILURE`，close 一次；已有 EOCD 仍不会返回成功。 |
| `close` 抛错 | reject `INJECTED_CLOSE_FAILURE`；已有 EOCD 仍不会返回成功。 |

另用 .NET 解压了普通中文之外的 Windows 名称小探针：`NUL .txt`、`longfilename.txt` 与 `LONGFI~1.TXT` 在本机未碰撞，均实际生成正确长度文件；不把这些未复现的假设列为缺陷。结果同 `windows-names.json`。

## 测试充分性与限制

既有 9 项覆盖正常/空/Unicode、确定性、元数据漂移、输出保护、主要路径拒绝与预检边界。独立探针补足真实短写、I/O 故障、sync/close 失败和慢输出的验证。当前未观察到错误假成功、无界积累源内容、CRC 链错误或 ZIP 字段不兼容。

未在本审查中实际写满 4 GiB 或测试真实大于 2 GiB 的模型；相应结论来自各个 append 与 chunk 的边界审读。最终完整候选包仍应以实际清单、独立解压和摘要为准。新增文件仅为本报告及隔离的合成诊断证据。

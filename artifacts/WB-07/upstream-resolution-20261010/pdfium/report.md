# WB-07：PDFium 7891／7999 Windows 上游组成与许可边界

结论：ICU 完整原文的适用条款已可按固定源版本核定；保守保留全文可以覆盖已识别的二进制文本保留义务，不需要为删减通知取得逐对象映射。LLVM 的实际范围需区分 llvm-libc 头配置、静态 libc++、Clang compiler-rt builtins 三条链。已有 16 份官方构建通知与 DLL 精确匹配，仍不能证明这三条链的最终对象及特别通知全部闭合。本次保留 7 项可直接用于新发布附件的完整补充原文，并明确剩余构建材料不足。

`gateSatisfied=false`、`distributionAllowed=false`、`formalAcceptance=false`、`closed=false`、`productionReady=false`。本报告的退出 0 只证明明示的离线证据核验通过。没有修改产品、冻结 ZIP、旧证据、旧附件，没有安装、执行上游源码或 DLL、重建、提交、推送或联系构建方。

## 已有结论与本次变化

已先读旧 `composite-review/composite-license-review.md`、`.json` 和 `build-match-analysis.json`。旧报告已证明实际 pypdfium2 DLL 与官方普通 Windows 发布档逐字一致；已识别 ICU 内部条款及 LLVM legacy 文本的范围未知。旧报告中的 5.10.1 原文不足与 FTL/IJG 履约项，由根代理另行补附件处理，本报告不覆写这些旧状态。

本次新增了固定 builder 源、PDFium 分支和 DEPS、Windows GN 默认值、libc++ 和 compiler-rt 的不同许可原文，以及 51 个 Windows libc++ 声明 `.cpp` 的许可头映射。**官方 16 文件通知清单完整**与**全部有效链接输入的许可清单完整**是两项不同结论。

## DLL／官方发布／源码链

| 项目 | PDFium 7891／pypdfium2 5.10.1 | PDFium 7999／pypdfium2 5.13.0 |
| --- | --- | --- |
| 实际 DLL SHA256 | `e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e` | `fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e` |
| 官方 `pdfium-win-x64.tgz` SHA256 | `1a5b95fde0eb446a5709ffc4a2e6691fa2b5ace224cee20dddd16c110c5ce60e` | `55329d5cb5de8a379a2fc563106492d7f385a1f795d18970922c71f708f9fbb4` |
| builder tag commit | `867b3ecc32163d715e84708c51fae5f031254985` | `b9132659ca171211a8b7a996e0e4df2d317961ad` |
| PDFium 当前发布分支头；发布说明首条提交 | `eee4375737f7647ce69053ae4fc3639c233f2b02` | `e9fc01804a0c5224ea780ad782abb8cfede628ef` |
| ICU DEPS | `3859e64eed5d34544b27fbcab0ac1685ce83df3c` | `d578f2e8b7bd5938e21cfb6bf15c079e0aa5b738` |
| llvm-libc DEPS | `9309c117ebae84dd2f9df1ef99de4782162527d5` | `6622df0b6261ceaccdbfe199040eb9d9e7166fe7` |
| libc++ DEPS | `5abc7f839700f0f17338434e1c1c6a8c87c00c11` | 同左 |
| build DEPS | `613f5c13bccbc15bd7ce8da9acb13ac06459f8cb` | `73c0fa98c5cf963c60ea685c57826fa7ba6253d8` |
| buildtools DEPS | `e06be5db47ae15871b2c40c44d75a9fb91daf194` | `0d39be5a3f129cf1f35e7812108a2184e2193315` |
| Clang 包版本 | `llvmorg-23-init-10931-g20b6ec66-11` | `llvmorg-23-init-19482-g53d18800-1` |
| 对应 LLVM full commit | `20b6ec66967ac2a8f932863c1abf251e5b17a843` | `53d18800eda3b7407e53366f27ca78e922c6e0db` |

本次重新核对保存的实际 DLL、官方 tgz 与官方 release API digest；一致。发布档 `args.gn` 对两版均为 Windows x64、release、非 component、V8／XFA 关闭。

官方 [7891 release](https://github.com/bblanchon/pdfium-binaries/releases/tag/chromium%2F7891) 和 [7999 release](https://github.com/bblanchon/pdfium-binaries/releases/tag/chromium%2F7999) 声明使用对应 PDFium 分支。固定 builder `steps/02-checkout.sh` 通过 `gclient sync -r origin/<branch>` 检出；7891 plain 配置为 `checkout_configuration=small`，7999 为 `minimal`。两版当前分支头都在各自 release 的公开提交说明中，DEPS 可据此固定读取。

这是官方发布关联与固定构建规则的重建证据；**不是已经取得当时 checkout stdout、全部有效 GN 参数和最终 linker input 的构建方证明**。不把 source branch 关联字段写成实际对象映射已通过。

## ICU：完整保留原文可以核定的范围

详细条款与逐段义务见 [ICU report](icu-scope/report.md)。两份官方构建的 `icu.txt` SHA256 都为 `93679f4389d53b6835d89843f251844fb9bc455b35bab036d3c8e7abe497a47a`；与两个固定 ICU 源 `LICENSE` 的完整 568 行只存在 CRLF／LF 差异，未删减版权、权限、限制、免责声明或出处。

完整原文包含 Unicode V3、历史 ICU、cjdict／libtabe／NAIST／ICOT、Lao／Burmese、TZ、Google double-conversion、nlohmann/json，以及明确限定到 `aclocal.m4/pkg.m4`、`config.guess`、`install-sh`、ICU4J `sorttable.js` 的通知。GN 正向声明 double-conversion 与 LSTM runtime；所核对的四类 LSTM 模型均为 Unicode 头。该调查没有证明所有模型或字典的实际嵌入对象清单。

GNU 条款明确限定构建脚本，并自述 ICU 的 Autoconf configure 满足特殊例外；固定源 `configure` 独立显示由 GNU Autoconf 2.72 为 ICU 78.2 生成。不能将这些脚本条款赋给整个 PDFium Windows DLL，也不能以此删掉完整 LICENSE。分发本 DLL 时，保守保留完整 ICU 原文可以履行已识别的文本条件；无须先取得逐对象清单以缩减通知。最终软件／文档中原文可达、禁止代言及 ICOT 行为条件仍须由最终发布审核处理。

## LLVM：三条链及原文边界

1. 固定 PDFium `third_party/llvm-libc/BUILD.gn` 只定义 `group("llvm-libc-shared")` 和 header group；共享目标仅向 libc++ 公开 include 配置，没有 `sources`，不声明直接编译 llvm-libc runtime object。这能排除“看到 llvm-libc.txt 就是整个 libc runtime 已编入”的推断，不能排除其头文件代码经 libc++ 编译进入 DLL。两个固定 llvm-libc `LICENSE.TXT` 与归档通知内容对应，原文全部保留。
2. 固定 `build/config/BUILDCONFIG.gn` 默认 Windows 使用 Clang；`config/c++/c++.gni` 默认 `use_custom_libcxx=true`、`libcxx_is_shared=use_custom_libcxx && is_component_build`。官方 args 无覆盖，PDFium build overrides 也无禁用设置，所以静态 libc++ 是该公开配置的声明范围。Windows `config/c++/BUILD.gn` **明确不使用 libc++abi**，不用将其更换的 DEPS 误计为当前 Windows 实际链接组件。
3. compiler runtime config 在 Clang 下加入 `compiler_builtins`；`config/clang/BUILD.gn` 对 Windows x64 明确组成 `lib/clang/23/lib/windows/clang_rt.builtins-x86_64.lib`。7999 的 `clang_rt.patch` 处理未支持平台；Windows x64 有有效目录及后缀，未被该补丁关闭。此为声明 linker library input，最终从库中选出的 member/object 未取得。

固定 libc++ GN 中，每版有 51 个可按 Windows release 条件选择的声明 `.cpp`；源子树档仅 298125 bytes。本次静态读取其 114 个成员，未解压执行，保存每个成员 SHA 和完整许可头；两版 102 个声明源码行均明确带 `Apache-2.0 WITH LLVM-exception` 头，见 [source map](libcxx-source-license-map.json)。该 map 是 GN 声明到固定源与许可头的映射，未声称全部声明对象都被 linker 保留。公开 include 子树和最终 header dependency graph 尚未穷尽。

libc++ root LICENSE 与 compiler-rt root LICENSE 都包含 Apache-2.0／LLVM exception、第三方特别条款识别规则，以及本库专属的历史 NCSA OR MIT 及 CREDITS 版权。它们与 `llvm-libc.txt` 的 2007–2019 University of Illinois 版权文本不同。不能用 llvm-libc 的根原文代替它们，也不能因 root 有 legacy 段就断定实际 DLL 包含 legacy object。补充完整 LICENSE+CREDITS 是保守文本保留，不是内部归属未知自动清零。

Ryu 源同时保留 Microsoft／Ulf Adams 版权、LLVM 许可头和完整 Boost Software License。Boost 段明确豁免仅为源处理器生成的机器可执行目标代码的通知要求。本次仍保留其完整前导许可块作附件，避免只读取 SPDX 头而丢掉特别原文；不据此要求 Windows DLL 交付全部 Ryu 源码。

## 为什么官方通知清单不能代替对象映射

两个固定 `steps/08-licenses.sh` 从 `build.ninja` 的 third_party 路径抽库名，再复制 ICU／llvm-libc root LICENSE。其 `[a-z0-9_-]*` 模式会在 `libc++` 的加号处停止，只取得 `libc`；随后 `nasm|googletest|test_fonts|libc|vinn` case 将其忽略。Clang 的预编译 builtins 库又位于 `third_party/llvm-build`，不等于 llvm-libc source group。由此，官方 archive 的 16 文件清单本身不构成 libc++／compiler-rt 全部范围完整性的证明。

此结论描述脚本可验证行为，不断言构建方故意漏许可，也不在没有最终对象证据时断言实际侵权。完整补充通知能补足已识别许可文本的保守覆盖，但不证明所有特别第三方源或最终对象已穷尽。

## 可直接用于新附件的补充原文

精确清单见 [supplement-originals.json](supplement-originals.json)：7 项均给出实际 `sourceFile`、40 位固定 revision 的原始 URL、bytes、SHA256、适用构建、实际 DLL SHA、范围与未知范围。原文包括 libc++ LICENSE／CREDITS，两版 compiler-rt LICENSE／CREDITS，及 Ryu 完整前导许可块。compiler-rt full SHA 经官方 GitHub commit 元信息解析，并从 full-SHA URL再次静态下载，逐字匹配先前 short-SHA 文件；未虚造固定身份。

Ryu 附件是固定源 `src/include/ryu/common.h` 的完整前导注释块，截到第一个 `#ifndef` 之前；manifest 明示该变换。完整版权、许可、条件、目标代码例外和免责声明均保留，源文件和归档成员 SHA另存供复验。根代理创建新附件后，还需核对附件内这些 bytes／SHA，并按构建与实际 DLL 绑定；本报告未修改旧发布附件。

## 公开构建记录与外部材料缺口

已读取 GitHub Actions 公开 metadata；候选成功 Windows x64 job 为 7891 `81355670051`、7999 `93707441814`。仅 job 状态不能替代构建输入证明。两次 run log API 请求分别返回 HTTP 403，完整响应已保存，原文原因是缺少 Repository admin rights；不宣称已确认过期，也不重复请求或索取用户凭据。

剩余材料具体为：实际 checkout 的完整 revisions、完整有效 GN args／覆盖参数、最终 DLL linker response／library/member/object map、头依赖和数据输入清单、当时 Clang package／builtins library 的摘要及许可清单。若构建方能提供可与这两个 DLL SHA绑定的官方完整 component/license/notice attestation，也可用于证明保守完整通知覆盖，未必需要披露每个优化后 object。请求草稿见 [未发送材料请求](upstream-materials-request-draft.md)。

## 离线验证

本次 `inspect-libcxx.py` 静态生成声明源码许可映射；`write-report.py` 重哈希所有成功下载、解码原文、旧 actual DLL／匹配 tgz、官方 digest、tag/DEPS、GN 边界和补充文本，**97/97，退出 0**。ICU 专项 **66/66，退出 0**。结果保存 [offline-assertions.json](offline-assertions.json)，原始 URL／SHA／UTC／HTTP 成败在 [provenance.json](provenance.json)。已记录的 404 路径猜测和一次 7999 win patch SSL错误不计为通过；相同 win patch Git blob在两版树相同，7891成功保存的原文可核同源，不隐藏该请求失败。

本证据核验不运行产品测试或正式验收，不把 LicenseRef、文件存在、GN 声明或 Actions success 当成完整分发许可收口。

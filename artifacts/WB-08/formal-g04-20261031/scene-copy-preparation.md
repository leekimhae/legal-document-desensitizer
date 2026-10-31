# G04 输入复制工具：当前交接

最终目标固定 E:/CodexData/Projects/WB08G04-20261031，HEAD22642772a40daa7119657db4a26029c430c7acb0。本作者没有执行实际 --check/--copy，没有复制真实runtime或Zod，没有启动Native宿主、模型、G、UI或full。实际状态以Root独占执行的新日志/收据为准。

## 当前runtime来源

scene-copy.mjs固定live W14：E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件，HEAD7b59e84c4de3c500e41376752c944cc3a1739638。源/目标均需canonical/plain、完整HEAD/toplevel/业务scope clean且前后不变。

原件固定88df raw-manifest(21553020B)、ed3f original-directories(8034184B)、8584 validation(3961B)。validation.donorRoot必须W14，targetRoot必须历史S，5root原source/target路径与计数也核对；S仅历史元数据字符串，不进行S文件读取。

W14来源匹配manifest.files[].sourceIdentity，不用已空S的targetIdentity。历史dev/ino/mtimeNs/bytes/nlink/kind全严格，仅已有历史ctime例外；本stage当前身份含ctimeNs全字段严格。exact30144文件/6120074386B/5roots/99pins；四原目录集合固定，第5根仅models/wheels两目录，并核原validation的2dirs证明。648个0B文件须真实空SHA。

--check只读metadata/pins/Git/exact树/身份，不重hash6GB，不写目录/收据。--copy先全source stream SHA，再核fresh/pins/Git/身份才建独立output+fsync的wx claim；COPYFILE_EXCL复制，每件source/target双post stream hash，最后reparse/exact files/dirs/Git/pins/全身份再核。已有.runtime或output即拒，失败保留claim/failure/partial target，不删除、不回滚、不自动重试。

output runtime-copy-01/{claim.json,raw-manifest.json,receipt.json|failure.json}不变。manifest仍schemaVersion1/files[{logical,bytes,rawSha256,sourceIdentity,targetIdentity}]。receipt明确donorKind=LIVE_GIT_RUNTIME_DONOR、donorRoot W14/donorHead7b、donorGitBefore/After={root,head,businessClean:true}、目标2264；原计数/3pins/roots/raw/independent flags不变。

script20236B SHAf8273f3102741e2eb0e917f5769a6e776a930213f50500ada3d36258cb5c4bb7；test14854B SHAaf62358b7c5b862e4d73643975646b0b1b0c690d31d34dd36437d558d2601a4a。29/29 fixture+真实旧metadata测试绿，syntax0，binding_audit非作者窄审PASS。

## 当前Zod来源

scene-zod-copy.mjs固定plain包根 E:/CodexData/Projects/2026案件脱敏软件/node_modules/.pnpm/zod@4.5.4/node_modules/zod。不用W14 node_modules junction或S。旧55257 zod-copy.json(781894B)每行.source.path/.source.identity是来源约束，原source/target bytes/SHA还须一致。当前dev/ino/bytes/nlink/mtimeMs精确对原source身份，stage/receipt用完整Ns身份。

固定MAIN锁49855B/SHAa0de3785...，packages段精确zod@4.5.4/integrity；package.json4065B/SHA5a198385...、name/version=zod/4.5.4。只读取JSON、复制文件，不导入包、不运行安装脚本。exact828/5797652B/29dirs，sourcepre/双post/raw/exact/nlink1/独立目标保持，不要求MAIN cleanGit、不假称7b。

目标新scene/node_modules/zod须不存在；已有node_modules若为junction一律拒绝，工具不删除/改写构建链接。Root先完成构建并处理仅本次owned链接，再进行plain Zod准备。

receipt输出zod-copy-01/receipt.json，保留828行files[{relative,bytes,rawSha256,source:{path,bytes,rawSha256,identity},target:{...}}]，另有rawManifest pin。sourceRoot=完整MAIN包根，sourceKind=LOCKED_LOCAL_PACKAGE_PAYLOAD/sourceCommit=null/gitQualified=false；目标产品身份productSourceCommit/targetSourceRoot/targetHead2264。provenance55257、lockPin、packageJsonPin、package{name,version,integrity}各自明确。

script15741B SHAc85b284a5eac5046b01a0df44dfca6cf9231e26640edb50544f99f62836cf057；test7378B SHA7355f10bc2b5086bb5b72eb3b4875d4a85e44b3b1496d5147549b4049654480c。13/13 metadata测试绿、syntax0，非作者审由Root收口；本作者实际check/copy0。

## 历史及后续门禁

旧target、UNBOUND、S liveGit、S archived-scene等版本/测试/日志原字节在scene-before-target-change、scene-before-head-bind、scene-before-archived-donor、scene-archived-s-rejected保留。原actual-runtime-check-01和唯一actual archive integration失败原件不动。47/47旧原型fixture绿不是实际S可用；真实读取已拒缺失资料。archived-donor-provenance.mjs留作被拒原型，不在活动runtime/Zod/control链导入调用。

S现为空、原位置资料缺失的事实独立保留。Root证据恢复/真实性收据另列，恢复副本不冒充original identities，也不作runtime/G输入。当前只用实际W14和MAIN锁定包。

G仍需目标2264同根实际构建33/Native scratch比pin、plain runtime/Zod、原当前source/binary/raw closure、四样本/path budget/进程清场及独审。原同job时长/重叠/双ACE/60秒prepared/120秒cleanup/四格式/终态条件全不变。G正式独审PASS前不跑full，目标机/干净机未闭合前不冻结WB08/WB09。

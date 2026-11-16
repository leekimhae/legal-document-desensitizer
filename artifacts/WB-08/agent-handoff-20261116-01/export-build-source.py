from pathlib import Path
import hashlib, json, os, subprocess, tarfile, zipfile, shutil, datetime, importlib.util, io
REPO=Path.cwd(); BASE=REPO/'artifacts/WB-08/agent-handoff-20261116-01'; ROOT=BASE/'WB08-Agent排障交接包-20261116'; assert not ROOT.exists() or (not any(x.is_file() for x in ROOT.rglob('*')) and set(x.relative_to(ROOT).as_posix() for x in ROOT.rglob('*')) == {'工程源码'}); ROOT.mkdir(exist_ok=True)
HEAD='faba86e77fae366baff4e57b61af7635d18af9dc'; assert subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()==HEAD
CODE=ROOT/'工程源码'; CODE.mkdir(exist_ok=True); rows={}; denied={'.git','node_modules','.runtime','.pnpm-store','torch-cache','__pycache__','.pytest_cache'}
def digest(b):return hashlib.sha256(b).hexdigest()
def put(name,data,kind,source,blob=None):
 assert name not in rows and not name.startswith('/') and '\\' not in name and '..' not in Path(name).parts,name
 dst=ROOT/name;dst.parent.mkdir(parents=True,exist_ok=True)
 with dst.open('xb') as f:f.write(data)
 rows[name]={'path':name,'bytes':len(data),'sha256':digest(data),'originKind':kind,'source':source}
 if blob:rows[name]['gitBlob']=blob

def copy_tree(source,prefix,kind,skip=()):
 count=0
 for parent,dirs,files in os.walk(source,followlinks=False):
  dirs[:]=sorted(x for x in dirs if x not in denied and x not in skip)
  for n in dirs:
   st=(Path(parent)/n).lstat();assert not (getattr(st,'st_file_attributes',0)&0x400) and not (Path(parent)/n).is_symlink()
  for n in sorted(files):
   p=Path(parent)/n
   if p.suffix.lower() in {'.pyc','.pyo'}:continue
   st=p.lstat();assert not p.is_symlink() and not getattr(st,'st_file_attributes',0)&0x400
   data=p.read_bytes();after=p.stat();assert st.st_size==after.st_size==len(data) and st.st_mtime_ns==after.st_mtime_ns
   name=prefix+'/'+p.relative_to(source).as_posix();put(name,data,kind,str(p.relative_to(REPO)))
   count+=1
 return count

# Every tracked top-level item except release payloads and historical artifacts.
top=subprocess.check_output(['git','ls-tree','--name-only',HEAD],text=True).splitlines(); selected=[x for x in top if x not in ['artifacts','releases']]
git_tree=subprocess.check_output(['git','ls-tree','-r','-z',HEAD,'--',*selected]); expected={}
for raw in git_tree.split(b'\0'):
 if not raw:continue
 meta,name=raw.split(b'\t',1);mode,typ,blob=meta.decode().split();name=name.decode();assert mode in ['100644','100755'],name
 assert not any(x in denied for x in Path(name).parts),name
 expected[name]=blob
# Read raw Git blobs: git archive under core.autocrlf=true rewrites text bytes.
# The rejected first attempt wrote zero source files and its TAR is retained locally.
oids=list(dict.fromkeys(expected.values()))
raw=subprocess.run(['git','cat-file','--batch'],input=('\n'.join(oids)+'\n').encode(),capture_output=True,check=True).stdout
stream=io.BytesIO(raw);payloads={}
for oid in oids:
 actual,kind,size=stream.readline().decode().strip().split();assert actual==oid and kind=='blob'
 data=stream.read(int(size));assert stream.read(1)==b'\n';payloads[oid]=data
seen=set()
for name,blob in expected.items():
 data=payloads[blob];assert hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()==blob
 put('工程源码/'+name,data,'GIT_HEAD','git:'+HEAD+':'+name,blob);seen.add(name)
assert seen==set(expected)
source_counts={'GIT_HEAD':len(seen)}
# Preserve exact actual build/input namespaces so code readers can resolve relative imports.
for rel,kind in [('.task-work/paddle-build/paddle-20261115-05/source','PADDLE05_BUILD_SOURCE'),('.task-work/r17-preparation-02','USED_R17_HOST_TOOLS'),('.task-work/r16-preparation-hostfix02','R16_HOST_BUILD_INPUT'),('.task-work/r17-auditor-source-02','R17_AUDITOR_SOURCE')]:
 source_counts[kind]=copy_tree(REPO/rel,'工程源码/'+rel,kind)
assert source_counts['PADDLE05_BUILD_SOURCE']==343
main='工程源码/.task-work/paddle-build/paddle-20261115-05/source/out/main/index.js';mainsha='00b4022e23954b75b903193712ae1a464df021fa91e83ff232c70b0355113e41';assert rows[main]['sha256']==mainsha
for rel,kind in [('artifacts/WB-08/r4-full-candidate-20261113/full17-20261116-01','R17_ORIGINAL_EVIDENCE'),('artifacts/WB-08/r4-full-candidate-20261113/full16-20261116-01','R16_CONTEXT_EVIDENCE'),('artifacts/WB-08/step03-chain-20261116/check-01','STEP03_SPECIAL_EVIDENCE')]:
 source_counts[kind]=copy_tree(REPO/rel,'工程源码/'+rel,kind)
for name in ['formal-prerequisites.md','business-remaining.md']:
 rel='artifacts/WB-08/final-closeout-20261112/'+name;put('工程源码/'+rel,(REPO/rel).read_bytes(),'ADMISSION_OWNER',rel)
# Never read the host broker directory. Preserve source modifications separately.
status=subprocess.check_output(['git','-c','core.quotepath=false','status','--short'],text=True,encoding='utf-8')
put('上下文/git-status.txt',status.encode(),'WORKTREE_STATUS','git status --short')
put('上下文/git-head.txt',subprocess.check_output(['git','show','--no-patch','--format=raw',HEAD]),'GIT_METADATA',HEAD)
put('上下文/未提交源码变更.patch',subprocess.check_output(['git','diff','--binary','HEAD','--','desktop','python-core','tools','tests','contracts','demo']),'WORKTREE_SOURCE_DIFF','git diff --binary HEAD -- source roots')
changes=subprocess.check_output(['git','diff','--name-only','HEAD','--','desktop','python-core','tools','tests','contracts','demo'],text=True,encoding='utf-8').splitlines()
status_sources=[x[3:] for x in status.splitlines() if x[:2]!='??' and x[3:].startswith(('desktop/','python-core/','tools/','tests/','contracts/','demo/'))]
changes=list(dict.fromkeys(changes+status_sources))
working=[]
for rel in changes+['tools/paddle/guest-deploy.ps1','tools/paddle/verify-candidate.mjs']:
 p=REPO/rel
 if p.is_file():put('未提交源码补充/'+rel,p.read_bytes(),'WORKTREE_SOURCE',rel);working.append({'path':rel,'state':'MODIFIED_OR_UNTRACKED','exported':True})
 else:working.append({'path':rel,'state':'DELETED_IN_WORKTREE','exported':False})
put('上下文/未提交源码身份.json',(json.dumps(working,ensure_ascii=False,indent=2)+'\n').encode(),'WORKTREE_STATUS','source-only status')
for src,dst in [('任务计划与项目卡点.md','01-详细任务计划书与当前卡点.md'),('代码导读与排障假设.md','02-代码导读与排障假设.md'),('证据与版本清单.md','03-证据与版本清单.md')]:
 text=(BASE/'drafts'/src).read_text(encoding='utf-8-sig').replace('（外部 Agent 交接草稿）','（外部 Agent 交接）').replace('（给打包主 Agent）','（外部 Agent 交接）')
 if dst.startswith('01-'):text=text.replace('**Tech Stack：** Node 24.19.0','**Tech Stack：** 工程 package.json 固定 Node 24.19.0（不等于本机实跑版本）')
 put(dst,text.encode(),'DELIVERY_DOC','drafts/'+src)
put('verify_export.py',(REPO/'tools/wb08/agent-handoff/verify_export.py').read_bytes(),'EXPORT_VALIDATOR','tools/wb08/agent-handoff/verify_export.py')
put('上下文/导出验证测试.py',(REPO/'tests/product/fixtures/test_wb08_agent_handoff.py').read_bytes(),'EXPORT_VALIDATOR_TEST','tests/product/fixtures/test_wb08_agent_handoff.py')
put('上下文/导出验证单元测试.log',(REPO/'.task-work/handoff-export-20261116-01/verifier-unit-tests.log').read_bytes(),'EXPORT_VALIDATOR_TEST','this export verification tests')
README='''# WB08 Agent 排障交接包

用户要请另一 Agent 协助审查。请先读本文件、01计划书、02代码导读，然后按文件地图查源码和原始回执。不要一次全文读全部历史文档。

## 当前停点

第17次 R4 第1步工具就绪 BLOCKED（完整UI树未核实、案件输入框未核实）；第2–10步 UNKNOWN，未建案、导入、解析、识别或分组。进程已正常关闭，旧目录/文件保护与证据包完整性通过。具体失败节点及根因仍未知。

本交接只授权资料审查与提出修复建议。**第18次完整R4没有授权；本包不能直接执行任何VM、UIA、首启或业务脚本。** 不得复用17次once/claim/回执，不改旧目录，不改执行策略/网络，不强杀，不同步GitHub。后续真机诊断、专项、完整轮各按用户明确授权推进。

## 目录与版本

- `01-详细任务计划书与当前卡点.md`：项目背景、当前事实、P0–P5工作计划、每项输入/输出/测试/验收及完整十步与独立门禁。
- `02-代码导读与排障假设.md`：具体文件/行号/函数、已知证据缺口、尚未证实的假设、最小诊断和负例矩阵。
- `03-证据与版本清单.md`：版本/来源/停止条件。它记录打包前清单；最终数量以MANIFEST和source-inventory为准。
- `04-给接手Agent的任务提示词.md`：可以直接复制给另一Agent。
- `工程源码/`：保留原工程相对结构。普通源码/测试/文档/契约/锁/工具/参考文件来自Git HEAD **faba86e77fae366baff4e57b61af7635d18af9dc**，不混入工作区脏改动；原构建与已用宿主工具在原`.task-work/`相对位置单列来源。
- `工程源码/.task-work/paddle-build/paddle-20261115-05/source/`：原Paddle05宿主构建快照343文件；附out构建资产（含少量Native EXE供身份/静态分析），不是可运行的便携全包。`out/main/index.js` SHA与本次已记录客机钉值相同；不能据此声称每个TS源文件都在客机重新验证。
- `工程源码/.task-work/r17-preparation-02/`：本次实际用的宿主工具；01准备稿只在历史证据里保留，不能当成实际已用版本。旧R16构建输入与R17 auditor source02也按原位置保留。
- `工程源码/artifacts/WB-08/`：完整R17本轮原件，R16与已通过单TXT专项的对照原件，以及两份正式准入owner文件。原件按字节复制，不改写后沿用旧SHA。
- `未提交源码补充/`与`上下文/未提交源码变更.patch`：现有脏源码/删除项/未跟踪源码，单列供审查；不要将它们当Paddle05已部署版本。其余既有脏项仅列状态，不复制无关产物。
- `上下文/source-inventory.json`及`MANIFEST.json`：来源、Git blob、逐件SHA、大小与完整覆盖清单。

## 静态审查从这里开始

1. `工程源码/artifacts/WB-08/r4-full-candidate-20261113/full17-20261116-01/run-result.json`及`bridge-initial-casefield-readiness-observe-01.json`。
2. `工程源码/tools/wb08/r4-round17/initial-readiness.ps1`和对应readiness测试。
3. `工程源码/.task-work/r17-preparation-02/r4-full17/{picker,step1-lib,controls}.ps1`与`r17-control/resume-create.ps1`。
4. `工程源码/.task-work/paddle-build/paddle-20261115-05/source/desktop/renderer/src/WorkspacePanel.tsx`，对照`工程源码/desktop/renderer/src/WorkspacePanel.tsx`。
5. 第3步统一滚入/聚焦/重取守卫及snapshot/group语义图按02导读读，勿把单材料专项PASS替代六件完整R4。

## 运行与资料边界

这是源码审查包，不带`.git`历史数据库、node_modules、Python/runtime、模型权重或完整便携ZIP。没有C:\\VMs连接broker文件、凭据/队列，也没有共享userData或真实旧案副本。保留的案例证据为既有合成测试；原路径/SID/用户名/编码启动命令仅作身份和时序材料。不得把源码测试中合成SECRET常量当运行口令。

原工具的绝对E盘/C盘路径、guest SID和session以及已消耗的R17预算是历史绑定，换机器不能直接用。部分历史测试需要Windows PS5.1/UIA、依赖、原冻结根；跨平台不可用或缺依赖要注明，不能当产品失败。先给静态诊断与可审补丁，不自动安装/重建大运行时、模型或启动R4/G/full。

标准Python仅做本包完整性检查：`python verify_export.py`。若要同时检查外层ZIP：`python verify_export.py "解压后的本包目录" "外层ZIP路径"`。验证器仅读文件，不调用VM/产品。构建/项目测试命令先看package与计划，按授权和受影响范围执行。
'''
put('00-先读我.md',README.encode(),'DELIVERY_DOC','root authored handoff entry')
PROMPT='''# 发给接手 Agent 的任务提示词

请作为独立代码审查者，读取附件中的00先读我、01详细计划、02代码导读和03证据清单。先输出审查报告与最小修复建议，不直接执行VM、产品、UIA、任何R4或G/full，不改网络/执行策略，不清理旧目录，不推送GitHub。第18次没有授权。

项目是Windows Electron/React/TypeScript+Python的离线法律文书脱敏工具。当前实际候选Paddle05，最近R17主3884在建案前首次readonly probe返回BLOCKED：R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN，treeComplete=false、fields0、1378ms。普通小李session1/PS5.1STA/Restricted/五Undefined均满足。没有后续业务提交，已正常关闭。R17第1步工具FAIL、2–10UNKNOWN，不能说产品业务已坏。R16第1/2步PASS，第3步工具离屏FAIL；单TXT第3步专项后续PASS，但不能替本轮六件证明。

请先回答：
1. 从原桥与具体代码可证实什么？合并错误还缺哪些节点/属性证据？分别审字段定位与完整树采集，不先假定foreign PID或DOM id映射问题。
2. 最小只读诊断应加在哪些函数、记录哪些非敏感字段，怎样保持完整性/同PID/可见启用及首错停止？禁止仅吞错、跳节点、增加盲等、放宽断言找绿。
3. 给出可审的最小diff或逐文件修改建议，及失败红例/单元和宿主检查；涉及产品改动需独立说明依据。新旧getter都用AutomationId，不能编造Name兜底已有。
4. 真实客机还需验证哪些问题？请写清所需授权的具体动作，不将本包或旧预算当许可。修工具后先第3步单材料全链专项，专项通过仍需用户另批新的完整轮；不要自己开18。
5. 保持第3步02读类别→唯一识别→六件current scan证明→03读取/分组/正常同名resolve.decide→最终复核快照；所有相关按钮必须ScrollIntoView→聚焦→fresh可见/启用/同PID。总第3步PASS需要六源/生命周期+组义+可读快照联合，不把snapshot可读当发布许可。

请按“证据/已证实结论/假设与缺证/最小诊断补丁/最小修复建议/测试与验收/风险与回滚/需用户批准动作”交付。源码版本和未提交变化分开审。没有现场就明确UNKNOWN，不伪造已复现或已通过。
'''
put('04-给接手Agent的任务提示词.md',PROMPT.encode(),'DELIVERY_DOC','root authored external review request')
groups=[]
for kind in ['GIT_HEAD','PADDLE05_BUILD_SOURCE','USED_R17_HOST_TOOLS','R16_HOST_BUILD_INPUT','R17_AUDITOR_SOURCE','WORKTREE_SOURCE']:
 paths=sorted(n for n,r in rows.items() if r['originKind']==kind);groups.append({'originKind':kind,'count':len(paths),'paths':paths})
inv={'head':HEAD,'selectedGitTopLevel':selected,'omittedGitTopLevel':['artifacts except selected evidence','releases'],'groups':groups,'rawEvidenceCounts':source_counts,'provenance':'HEAD vs original host build/tools/evidence vs uncommitted files kept separate'}
put('上下文/source-inventory.json',(json.dumps(inv,ensure_ascii=False,indent=2)+'\n').encode(),'SOURCE_INVENTORY','export source coverage')
required=['00-先读我.md','01-详细任务计划书与当前卡点.md','02-代码导读与排障假设.md','03-证据与版本清单.md','04-给接手Agent的任务提示词.md','verify_export.py',main,'工程源码/tools/wb08/r4-round17/initial-readiness.ps1','工程源码/tests/product/wb08-r4-round17-readiness.test.mjs','工程源码/artifacts/WB-08/r4-full-candidate-20261113/full17-20261116-01/run-result.json']
manifest={'schemaVersion':1,'kind':'WB08_AGENT_REVIEW_EXPORT','createdUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'head':HEAD,'readOnlyExport':True,'round18Allowed':False,'r4Result':'FAIL_STEP01_TOOL_BLOCKED','requiredFiles':required,'sourceInventory':'上下文/source-inventory.json','candidateMain':{'path':main,'sha256':mainsha},'files':[rows[x] for x in sorted(rows)]}
with (ROOT/'MANIFEST.json').open('x',encoding='utf-8') as f:json.dump(manifest,f,ensure_ascii=False,indent=2);f.write('\n')
zip_path=BASE/(ROOT.name+'.zip')
with zipfile.ZipFile(zip_path,'x',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 for p in sorted(ROOT.rglob('*')):
  if p.is_file():z.write(p,ROOT.name+'/'+p.relative_to(ROOT).as_posix())
spec=importlib.util.spec_from_file_location('exportVerifier',REPO/'tools/wb08/agent-handoff/verify_export.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);result=mod.verify(ROOT,zip_path)
with (BASE/'export-verification.json').open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
with (BASE/(zip_path.name+'.sha256.txt')).open('x',encoding='utf-8') as f:f.write(result['archive']['sha256']+'  '+zip_path.name+'\n')
print(json.dumps({'status':result['status'],'root':str(ROOT),'archive':str(zip_path),'files':result['files'],'sourceGroups':result['sourceGroups'],'zip':result['archive']},ensure_ascii=False))

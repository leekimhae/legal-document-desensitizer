// Read-only observation of the existing finite queue; never launches acceptance.
import {createServer} from 'node:http';
import {open,readFile,stat,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
export const gates=[
 ['packaged-sensitive-formal','真实打包控件'],['sensitive-window-formal','签署 / 恢复独立窗口'],
 ['discard-window-formal','丢弃与重启窗口'],['adoption-matrix-formal','采纳矩阵'],
 ['cancel-matrix-formal','取消矩阵'],['legacy-journey-formal','打包应用完整旅程'],
 ['current-prerequisite-contracts','当前证据契约'],['full-regression-fresh','完整回归 · fresh'],
 ['full-regression-mutations','15 项变异校验']];
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=t=>t?new Date(t).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const span=ms=>`${Math.max(0,Math.floor(ms/60000))} 分钟`;
export function processState(pid){if(!Number.isInteger(pid)||pid<=0)return 'unknown';try{process.kill(pid,0);return 'alive';}catch(e){return e.code==='ESRCH'?'absent':'unknown';}}
export function closeoutVerified(state,r){return Boolean(r&&r.task==='WB-04b'&&r.queueId===state.id&&r.status==='passed'&&r.taskCloseoutComplete===true&&r.productionReady===false&&r.documentVerificationPassed===true&&r.finalContractsPassed===63&&r.independentReviewPassed===true&&state.status==='passed'&&state.formalPass===true&&gates.every(([name])=>state.steps?.some(s=>s.name===name&&s.status==='passed'&&s.exitCode===0&&s.signal===null)));}
export function model(state,log,modifiedAt,now=Date.now(),probe=processState){
 const active=state.steps?.find(s=>s.status==='running');
 const alive=active?probe(active.pid):'unknown';
 const age=Number.isFinite(modifiedAt)?Math.max(0,now-modifiedAt):null;
 const passed=gates.filter(([name])=>state.steps?.some(s=>s.name===name&&s.status==='passed')).length;
 const closed=state.status==='passed'&&passed===9&&state.closeoutComplete===true;
 const status=closed?'WB-04b 已收口 · 本机 Windows 合成验收':state.status==='paused'?'已按用户要求暂停 · 验收进程已停止':state.status==='failed'?'验收失败 · 队列停止':state.status==='passed'?'门禁结束 · 仍需最终复核与提交':alive==='absent'?'进程已消失 · 需核查队列记录':alive==='alive'?'验收进程存活':'进程状态未确认';
 const activity=log.trim().split(/\r?\n/).filter(Boolean).slice(-4);
 return {state,active,alive,age,passed,status,activity,now,closed};
}
export async function snapshot(root){
 const base=join(root,'artifacts/WB-04b');
 const state=JSON.parse(await readFile(join(base,'post-lock-formal-progress.json'),'utf8'));
 let receipt;try{receipt=JSON.parse(await readFile(join(base,'task-closeout-20261006.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 state.closeoutComplete=closeoutVerified(state,receipt);
 const active=state.steps.find(s=>s.status==='running');
 const path=active?resolve(root,active.log):join(base,'post-lock-formal-parent.log');
 // Only known queue-produced paths may be observed.
 if(!path.startsWith(base+'\\')&&!path.startsWith(base+'/'))throw new Error('Unexpected queue log path');
 const handle=await open(path,'r');let log,info;
 try{info=await handle.stat();const b=Buffer.alloc(Math.min(info.size,32768));await handle.read(b,0,b.length,Math.max(0,info.size-b.length));log=b.toString('utf8');}finally{await handle.close();}
 return model(state,log,info.mtimeMs);
}
export function fragment(m){
 const labels={passed:'✓ 已通过',running:'▶ 运行中',failed:'✕ 失败',paused:'Ⅱ 已暂停 · 未计通过',pending:'○ 未开始'};
 const rows=gates.map(([name,label],i)=>{const r=m.state.steps.find(s=>s.name===name);const status=r?.status??'pending';const end=r?.completedAt??r?.interruptedAt;const elapsed=r?.startedAt?span((end?Date.parse(end):m.now)-Date.parse(r.startedAt)):'—';return `<tr class="${status}"><td>${i+1}</td><td>${escape(label)}</td><td>${labels[status]??escape(status)}</td><td>${elapsed}</td><td>${r?.exitCode??'—'}</td></tr>`;}).join('\n');
 const stale=m.state.status==='running'&&m.age!==null&&m.age>600000;
 return `<div id="wb04b-observer">
 <style>#wb04b-observer{color:var(--foreground);font-family:inherit}#wb04b-observer .summary{display:flex;gap:24px;flex-wrap:wrap;margin:16px 0}#wb04b-observer .rail{display:flex;gap:6px;margin:16px 0}#wb04b-observer .rail span{height:12px;flex:1;background:var(--muted)}#wb04b-observer .rail .passed{background:var(--viz-series-2)}#wb04b-observer .rail .running{background:var(--viz-series-1)}#wb04b-observer .rail .failed{background:var(--destructive)}#wb04b-observer table{width:100%;border-collapse:collapse}#wb04b-observer td,#wb04b-observer th{padding:10px 6px;text-align:left;border-bottom:1px solid var(--border)}#wb04b-observer tr.running{background:var(--accent);color:var(--accent-foreground)}#wb04b-observer pre{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--muted-foreground)}#wb04b-observer .secondary{color:var(--muted-foreground)}#wb04b-observer .warning{color:var(--destructive)}</style>
 <h2>WB-04b 串行验收</h2>
 <div class="summary"><strong>${m.passed} / 9 门禁已通过</strong><span>${escape(m.status)}</span><span class="secondary">读取于 ${time(m.now)}</span></div>
 <div class="rail" role="img" aria-label="${m.passed} 项通过；门禁数量不等于耗时百分比">${gates.map(([name])=>`<span class="${m.state.steps.find(s=>s.name===name)?.status??'pending'}"></span>`).join('')}</div>
 <p><strong>当前：${escape(gates.find(([name])=>name===m.active?.name)?.[1]??'无运行中门禁')}</strong>${m.active?` · 已用 ${span(m.now-Date.parse(m.active.startedAt))} · PID ${m.active.pid}`:''}</p>
 <p class="${stale?'warning':'secondary'}">日志最近更新 ${m.age===null?'未确认':`${Math.floor(m.age/1000)} 秒前`}${stale?' · 超过 10 分钟无新日志，需核查；不能据此认定卡死':''}</p>
 <table class="table"><thead><tr><th>#</th><th>门禁</th><th>实测状态</th><th>已用</th><th>退出码</th></tr></thead><tbody>${rows}<tr><td>10</td><td>证据复核 / 清理 / 文书登记</td><td>${m.closed?'✓ 复核与登记完成':'○ 待最终确认'}</td><td>—</td><td>—</td></tr></tbody></table>
 <details open><summary>最近执行活动</summary><pre>${escape(m.activity.join('\n'))}</pre></details>
 <p class="secondary">门禁数量不代表耗时百分比。${m.closed?'验收与登记已完成；productionReady=false，范围限本机 Windows 合成材料。':m.state.status==='passed'?'九门禁结束；整体尚未收口。':m.state.status==='paused'?'已暂停；恢复时重新评估剩余耗时。整体尚未收口。':m.state.resumedFrom?'按暂停记录续跑；保留前四项，当前矩阵完成后重新估计剩余时长。整体尚未收口。':'剩余粗估 6–9 小时（20:54 估算，未自动重估）；失败需修复则延后。整体尚未收口。'}</p>
 </div>`;
}
export function page(m){return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="15"><title>WB-04b 实时验收</title><style>:root{color-scheme:light dark;--foreground:light-dark(#202428,#e4e8ec);--background:light-dark(#fafafa,#151719);--muted:light-dark(#e1e4e8,#30353a);--muted-foreground:light-dark(#59636e,#a6b0ba);--border:light-dark(#d4d9df,#384049);--accent:light-dark(#e7eef7,#253347);--accent-foreground:var(--foreground);--viz-series-1:light-dark(#3d70ac,#80ade1);--viz-series-2:light-dark(#528060,#94c5a2);--destructive:light-dark(#aa3434,#ef9999)}body{margin:0;padding:28px;background:var(--background);font:15px/1.6 system-ui,sans-serif;max-width:980px;margin:auto}h2{margin:0}a{color:inherit}</style></head><body><p>自动刷新：15 秒 · 只读观测</p>${fragment(m)}</body></html>`;}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const root=resolve('.');const server=createServer(async(req,res)=>{
  if(req.method!=='GET'||req.url!=='/'){res.writeHead(404);res.end();return;}
  try{const html=page(await snapshot(root));res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"});res.end(html);}catch(e){res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Refresh':'15','Cache-Control':'no-store'});res.end('读取暂不可用；未确认验收状态。'+e.message);}
 });server.listen(Number(process.env.WB04B_DASHBOARD_PORT??0),'127.0.0.1',async()=>{const url=`http://127.0.0.1:${server.address().port}/`;await writeFile(join(root,'artifacts/WB-04b/live-dashboard-address.json'),JSON.stringify({url,pid:process.pid,readOnly:true})+'\n');console.log(url);});
}

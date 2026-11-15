import fs from 'node:fs';
import path from 'node:path';
const roots=['r4-full13','r4-full13-review','r4-full13-preview','r4-full13-handoff','r13-control'];
const peer=new Set(['audit-current-step03.mjs','test-audit-current-step03.mjs','step03-guard.mjs','test-step03-guard.mjs','step03-readiness.ps1']);
for(const name of roots)for(const entry of fs.readdirSync('.task-work/'+name,{withFileTypes:true})){
 if(!entry.isFile()||peer.has(entry.name)||! /\.(?:ps1|mjs|json|py)$/u.test(entry.name))continue;
 const p=path.join('.task-work',name,entry.name);let s=fs.readFileSync(p,'utf8');
 s=s.replace(/([A-Za-z]+)-R4(?=[A-Z])/gu,'$1-R13').replace(/R4Ui/gu,'R13Ui').replaceAll('round-12','round-13').replaceAll('full12-read','full13-read').replace(/(\.round\s*(?:-ne\s*|,))12\b/gu,'$113').replaceAll('ROUND_ELEVEN','ROUND_THIRTEEN');
 // Explicit numeric comparisons use different host/PS syntax.
 s=s.replaceAll('$R13Config.round -ne 12','$R13Config.round -ne 13').replaceAll('cfg.round,12','cfg.round,13');
 fs.writeFileSync(p,s);
}

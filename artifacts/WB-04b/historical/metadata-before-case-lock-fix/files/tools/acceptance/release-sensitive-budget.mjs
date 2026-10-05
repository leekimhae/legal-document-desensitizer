// QA deadlines derived from existing measured planning and bounded native jobs.
// Product worker deadlines and the machine-wide serial ACL lock stay intact.
const budgets=Object.freeze({'release.sign':1_300_000+240_000,'recovery.warning':120_000,'recovery.confirm':60_000,
  'recovery.run':600_000+60_000+120_000,'audit.read':240_000,'audit.verify':240_000,'release.status':300_000,
  'vault.seal':240_000,'access.grant':300_000,'access.read':300_000,'access.revoke':60_000,
  'release.plan':1_300_000,'release.publish':1_900_000,'list-imports':300_000});
export function replyBudgetMs(action){if(!Object.hasOwn(budgets,action))throw Error(`unknown sensitive action budget: ${action}`);return budgets[action];}
export function phaseBudgetMs(phase){
  if(phase==='actions')return budgets['release.sign']+budgets['vault.seal']+budgets['recovery.warning']+budgets['recovery.confirm']
    +budgets['recovery.run']+budgets['audit.read']+budgets['audit.verify']+120_000;
  if(phase==='prepare'||phase==='restart'||phase==='fault')return 1_800_000;
  throw Error(`unknown sensitive phase: ${phase}`);
}

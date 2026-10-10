import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function cobbleBody(source) {
  const english=source.replaceAll('\r\n','\n').split('## English draft\n')[1]?.split('\n## 中文审阅稿')[0];
  assert.ok(english,'missing approved English section');
  const start=english.indexOf('Hello Michael,');assert.ok(start>=0);
  const body=english.slice(start).trim()+'\n';
  assert.ok(body.endsWith('Thank you.\n'));return body;
}
export function pdfiumText(source) {
  const text=source.replaceAll('\r\n','\n'),title=text.match(/^Subject: (.+)$/m)?.[1];
  assert.ok(title,'missing approved issue title');
  const start=text.indexOf('We are auditing the plain Windows x64 DLLs');assert.ok(start>=0);
  return {title,body:text.slice(start).trim()+'\n'};
}
export function assertPublishable(body) {
  assert.ok(body.length>500 && body.length<10000);
  assert.doesNotMatch(body,/^Subject:|^# Draft|^## (English draft|中文审阅稿)|prepared draft only|草稿（未发送）/m);
  assert.doesNotMatch(body,/C:[\\/]|\.codex[\\/]|(?:GH_TOKEN|GITHUB_TOKEN)\s*=/i);
}

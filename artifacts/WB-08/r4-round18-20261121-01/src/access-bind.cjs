// The overlay is fixed and hashed. It runs only in this test process's own production UI.
const url = new URL(window.webContents.getURL());url.hash='';const page=url.href;
if (page !== pathToFileURL(join(software,'out/renderer/index.html')).href) throw Error('UNEXPECTED_TEST_WINDOW');
const proof = JSON.parse(readFileSync(join(__dirname,'../step01-materials.json'),'utf8'));
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
if (proof.status !== 'PASS' || proof.workspace.caseLabel !== 'WB08-R18-20261121-01-正例' ||
    proof.workspace.publishRoot !== 'C:\\Users\\小李\\Desktop\\WB08完整复测-R18-20261121-01\\正例\\02_Agent脱敏材料' ||
    !uuid.test(proof.workspace.workspaceId) || proof.materials.length !== 6 ||
    !proof.materials.every(m=>m.status==='PASS' && uuid.test(m.materialId) && m.sourceSha256===m.storedSha256)) throw Error('TEST_CASE_BINDING');
const binding = {workspaceId:proof.workspace.workspaceId,materialIds:proof.materials.map(m=>m.materialId)};
await window.webContents.executeJavaScript('(()=>{const expected='+JSON.stringify(binding)+';'+client+';})()');


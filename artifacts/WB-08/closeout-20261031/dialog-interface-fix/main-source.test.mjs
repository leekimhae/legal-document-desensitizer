import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
test('candidate changes only the private dialog adapter and its pure helper import',()=>{
 const before=read('./main.before.mjs'),after=read('./main.after.mjs');assert.equal(createHash('sha256').update(before).digest('hex'),'607e3de7171315ae040ceb6501a49a1f578c2e72d3ab5d0c1c942bb2a3224b6c');
 const start=before.indexOf(' const originalDialog=dialog.showOpenDialog;'),end=before.indexOf(' await import(pathToFileURL',start);
 const replacement=" dialog.showOpenDialog=createDialogInterface({getWindow:()=>window,getIpcRecords:()=>ipcRecords,publishParent:join(config.runRoot,'publish-parent'),selectionPaths,record:event=>retain(uiEvents,event),onFault:fault=>faults.push(fault)});\n";
 const needle="import {verifyPin,validateConfigShape} from './prepare-scene.mjs';";
 const expected=(before.slice(0,start)+replacement+before.slice(end)).replace(needle,needle+"\nimport {createDialogInterface} from './dialog-interface.mjs';");assert.equal(after,expected);assert.equal(after.includes('Reflect.apply(originalDialog'),false);
});
test('production UI parse driver and its single-click budget remain byte-identical',()=>{assert.equal(read('./ui-flow.mjs'),read('./ui-flow.before.mjs'));assert.equal(createHash('sha256').update(read('./ui-flow.mjs')).digest('hex'),'b33ea4b5d8608970da1782b5b874ec6db58bedb31486df a6c29ab68d7a60a81f'.replace(' ',''));});

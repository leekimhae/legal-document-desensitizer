// Verify original source/runtime bytes before importing a product module.
import { verifyManifest } from './release-sign-recovery-window-report.mjs';
await verifyManifest(process.env.WB04B_MANIFEST,process.env.WB04B_MANIFEST_SHA,process.cwd());
const {app}=await import('electron');
if(!app.commandLine.hasSwitch('disable-gpu'))throw Error('GPU switch missing');
await import(process.env.WB04B_PHASE==='prepare'&&process.env.WB04B_REUSE_INPUT!=='1'?'../../out/main/release-ipc-acceptance.js':'../../out/main/release-sign-recovery-acceptance.js');

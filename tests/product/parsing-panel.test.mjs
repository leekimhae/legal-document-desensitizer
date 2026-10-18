import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
test('recognition starts with one disabled batch action and an explicit local prerequisite',async()=>{
 const {build}=await import('vite');const directory=resolve('.task-work/WB08-BATCH-UX-01/recognition-ssr');await mkdir(directory,{recursive:true});
 await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},build:{ssr:resolve('desktop/renderer/src/RecognitionPanel.tsx'),outDir:directory,emptyOutDir:false,
  rollupOptions:{external:['react','react/jsx-runtime'],output:{entryFileNames:'panel.mjs'}}}});
 const {RecognitionPanel}=await import(pathToFileURL(resolve(directory,'panel.mjs')).href);
 const markup=renderToStaticMarkup(createElement(RecognitionPanel,{workspace:null,disabled:false,onBusyChange(){}}));
 assert.match(markup,/data-action="parse-pending"[^>]*disabled/);
 assert.match(markup,/解析全部待处理/);
 assert.match(markup,/请先创建或打开工作区/);
 assert.doesNotMatch(markup,/自动签署|自动发布/);
});

import { PDF_OCR_TIMEOUT_MS } from './pdf-ocr-limits.ts';
import {z} from 'zod';
import {uuidSchema,errorCodeSchema} from './ipc-contract.ts';
import {routeModeSchema,routeSummarySchema} from './routing-contract.ts';

export const parsingBatchInputSchema=z.strictObject({workspaceId:uuidSchema,
 materialIds:z.array(uuidSchema).min(1).max(256).refine(ids=>new Set(ids).size===ids.length),
 mode:routeModeSchema,timeoutMs:z.number().int().min(1).max(PDF_OCR_TIMEOUT_MS)});
export const parsingBatchSnapshotSchema=z.strictObject({batchId:uuidSchema,workspaceId:uuidSchema,
 state:z.enum(['running','cancelling','completed','cancelled','failed']),
 errorCode:errorCodeSchema.optional(),
 items:z.array(z.strictObject({materialId:uuidSchema,state:z.enum(['queued','running','succeeded','failed','cancelled']),
  stage:z.string().regex(/^[a-z][a-z0-9-]{0,63}$/).optional(),percent:z.number().int().min(0).max(100).optional(),
  route:routeSummarySchema.optional(),errorCode:errorCodeSchema.optional()})).min(1).max(256)}).superRefine((batch,ctx)=>{
 if(new Set(batch.items.map(item=>item.materialId)).size!==batch.items.length)ctx.addIssue({code:'custom',message:'Duplicate material'});
 if(batch.state==='failed'&&!batch.errorCode)ctx.addIssue({code:'custom',message:'Missing batch failure'});
 if(batch.errorCode&&batch.state!=='failed'&&batch.state!=='running'&&batch.state!=='cancelling')ctx.addIssue({code:'custom',message:'Unexpected batch failure'});
 for(const item of batch.items){
  if(item.route&&(item.route.workspaceId!==batch.workspaceId||item.route.materialId!==item.materialId||item.route.status!==item.state||item.route.errorCode!==item.errorCode))ctx.addIssue({code:'custom',message:'Route binding mismatch'});
  if(item.state==='succeeded'&&!item.route)ctx.addIssue({code:'custom',message:'Missing successful route'});
  if(!['running','cancelling'].includes(batch.state)&&['queued','running'].includes(item.state))ctx.addIssue({code:'custom',message:'Terminal batch has live items'});
 }
});
export type ParsingBatchInput=z.infer<typeof parsingBatchInputSchema>;
export type ParsingBatchSnapshot=z.infer<typeof parsingBatchSnapshotSchema>;

import { basename, dirname } from 'node:path';
import { correlationId } from '../../shared/ipc-contract.ts';
import { matchesWorkspaceResponse, workspaceFailure, workspaceMessages, workspaceRequestSchema, workspaceResponseSchema, type WorkspaceResponse, type WorkspaceSummary, type WorkspaceErrorCode } from '../../shared/workspace-contract.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { DocumentRoutingService } from '../sidecar/document-routing-service.ts';
import type { RouteSummary } from '../../shared/routing-contract.ts';
import { plainDirectory, WorkspaceError } from './layout.ts';
import type { WorkspaceStore } from './workspace-store.ts';
import { importSelected, listImports } from '../import/import-store.ts';
import { ImportError } from '../import/source-path.ts';
import type { ImportView } from '../../shared/import-contract.ts';
import { noteWorkspaceGuard } from './switch-steps.ts';
import { inspectMigration, migrateLegacyWorkspace, MigrationPendingError, type MigrationDeps } from './migration-coordinator.ts';
import type { MigrationView } from '../../shared/migration-contract.ts';
import { exportLegacyPublication } from './legacy-history-export.ts';
import type {ParsingBatchService} from '../sidecar/parsing-batch-service.ts';
import type {CaseSessionRegistry} from '../case/session-registry.ts';

export type OpenCandidate = { workspaceId: string; caseLabel: string; publishRootName: string };

export function createWorkspaceController(store: WorkspaceStore, choose: (kind: 'create' | 'open' | 'migrate' | 'export-history') => Promise<string | undefined>,
  chooseMaterials: (kind: 'files' | 'folder') => Promise<string[] | undefined> = async () => undefined,
  routing?: Pick<DocumentRoutingService, 'route' | 'list'>, migration?:Omit<MigrationDeps,'store'>,
  batch?:ParsingBatchService,session?:CaseSessionRegistry,
  chooseCandidate?: (candidates: readonly OpenCandidate[]) => Promise<string | undefined>) {
  let active: WorkspaceSummary | null = null;
  let busy = false;
  let running: AbortController | undefined;
  const seen = new Set<string>();
  // Who is inside the single-flight guard right now.  Read at the refusal so the answer names the
  // holder from the guard's own variable, rather than being inferred from whichever panel is
  // mounted.  Observation only: nothing below branches on it.
  let holder: { action: string; requestId: string; since: number } | null = null;
  // Individual requests belong to the document. The window owns the parsing batch.
  return { cancelActive() { running?.abort(); }, currentWorkspace() { return active; },
    clearWorkspace(workspaceId: string) { if (active?.workspaceId === workspaceId) active = null; return active; },
    async handle(raw: unknown, alive: () => boolean = () => true): Promise<WorkspaceResponse> {
    const id = correlationId(raw);
    const parsed = workspaceRequestSchema.safeParse(raw);
    if (!parsed.success) return workspaceFailure(id, 'INVALID_REQUEST');
    if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
    const input = parsed.data;
    if(input.action==='route-batch-status'||input.action==='route-batch-cancel'){
      if(!active||active.workspaceId!==input.workspaceId)return workspaceFailure(id,'WORKSPACE_CONFLICT');
      if(!batch)return workspaceFailure(id,'TRANSPORT_ERROR');
      try{return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:active,cancelled:false,
        parsingBatch:input.action==='route-batch-status'?batch.status(input.workspaceId,input.batchId):batch.cancel(input.workspaceId,input.batchId)};}
      catch{return workspaceFailure(id,'FORBIDDEN');}
    }
    if(input.action==='migration.cancel'){
      if(!active||active.workspaceId!==input.workspaceId)return workspaceFailure(id,'WORKSPACE_CONFLICT');
      running?.abort();return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:active,cancelled:true};
    }
    if (seen.has(input.requestId)) return workspaceFailure(id, 'INVALID_REQUEST');
    if (busy || batch?.busy) {
      // The refusal is the only place the holder is knowable: record it here, before returning.
      noteWorkspaceGuard({ kind: 'refused', action: input.action, requestId: input.requestId,
        holderAction: holder?.action ?? null, holderRequestId: holder?.requestId ?? null,
        holderHeldMs: holder ? Date.now() - holder.since : null,
        code: 'BUSY' });
      return workspaceFailure(id, 'BUSY');
    }
    if (seen.size >= 4096) {
      const oldest = seen.values().next().value;
      if (oldest !== undefined) seen.delete(oldest);
    }
    seen.add(input.requestId); busy = true;
    holder = { action: input.action, requestId: input.requestId, since: Date.now() };
    noteWorkspaceGuard({ kind: 'held', action: input.action, requestId: input.requestId,
      holderAction: null, holderRequestId: null, holderHeldMs: null, code: null });
    try {
      let cancelled = false;
      let imports: ImportView | undefined;
      let route: RouteSummary | undefined;
      let routes: RouteSummary[] | undefined;
      let migrationView:MigrationView|null|undefined;
      let migrationReceipt:Awaited<ReturnType<typeof migrateLegacyWorkspace>>['receipt']|undefined;
      let historyExport:Awaited<ReturnType<typeof exportLegacyPublication>>|undefined;
      if(input.action==='route-batch'){
        if(!active||active.workspaceId!==input.workspaceId)return workspaceFailure(id,'WORKSPACE_CONFLICT');
        if(active.storageFormat==='legacy-v1')return workspaceFailure(id,'WORKSPACE_READ_ONLY');
        if(!batch)return workspaceFailure(id,'TRANSPORT_ERROR');
        if(session&&!session.beginParsing(input.workspaceId))return workspaceFailure(id,'BUSY');
        try{
          if(session&&!await session.reclaimAll())throw new SidecarError('ISOLATION_REQUIRED');
          if(!alive())throw new SidecarError('CANCELLED');
          const {protocolVersion:_protocol,requestId:_request,action:_action,...batchInput}=input;
          const parsingBatch=batch.start(batchInput,input.requestId);
          void batch.drain().then(()=>session?.endParsing(!batch.requiresRecovery),()=>session?.endParsing(false));
          return {protocolVersion:1,requestId:input.requestId,ok:true,workspace:active,cancelled:false,parsingBatch};
        }catch(error){session?.endParsing(!(error instanceof SidecarError&&error.code==='ISOLATION_REQUIRED'));throw error;}
      }else if(input.action==='migration.inspect'){
        if(!active)return workspaceFailure(id,'IMPORT_NO_WORKSPACE');
        migrationView=await inspectMigration(store,active.workspaceId);
      }else if(input.action==='history.export'){
        if(!active||active.workspaceId!==input.workspaceId)return workspaceFailure(id,'WORKSPACE_CONFLICT');
        if(active.storageFormat!=='legacy-v1')return workspaceFailure(id,'WORKSPACE_VERSION');
        const selected=await choose('export-history');if(!alive())return workspaceFailure(id,'FORBIDDEN');
        if(!selected)cancelled=true;
        else{running=new AbortController();historyExport=await exportLegacyPublication(store,input,selected,running.signal);}
      }else if(input.action==='migration.run'){
        if(!active||active.workspaceId!==input.workspaceId)return workspaceFailure(id,'WORKSPACE_CONFLICT');
        if(active.storageFormat!=='legacy-v1')return workspaceFailure(id,'WORKSPACE_VERSION');
        if(!migration)return workspaceFailure(id,'ISOLATION_REQUIRED');
        const selected=await choose('migrate');if(!alive())return workspaceFailure(id,'FORBIDDEN');
        if(!selected)cancelled=true;
        else{
          running=new AbortController();
          try{const result=await migrateLegacyWorkspace({...migration,store},input,selected,running.signal);
            active=result.workspace;migrationReceipt=result.receipt;
          }catch(error){if(error instanceof SidecarError&&error.code==='CANCELLED')cancelled=true;else throw error;}
        }
      } else if (input.action === 'route-material' || input.action === 'list-routes') {
        if (!active) return workspaceFailure(id, 'IMPORT_NO_WORKSPACE');
        if(input.action==='route-material'&&active.storageFormat==='legacy-v1')return workspaceFailure(id,'WORKSPACE_READ_ONLY');
        if (!routing) return workspaceFailure(id, 'TRANSPORT_ERROR');
        const previous = active; active = null;
        active = await store.open(previous.workspaceId);
        if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
        if (input.action === 'list-routes') routes = await routing.list(active.workspaceId);
        else if (input.action === 'route-material') {
          running = new AbortController();
          route = await routing.route({ workspaceId: active.workspaceId, materialId: input.materialId, mode: input.mode, timeoutMs: input.timeoutMs }, { signal: running.signal });
        }
      } else if (input.action === 'status') {
        if (active) {
          const previous = active; active = null;
          active = await store.open(previous.workspaceId);
        }
      } else if (input.action === 'import-files' || input.action === 'import-folder' || input.action === 'list-imports') {
        if (!active) return workspaceFailure(id, 'IMPORT_NO_WORKSPACE');
        if(input.action!=='list-imports'&&active.storageFormat==='legacy-v1')return workspaceFailure(id,'WORKSPACE_READ_ONLY');
        const previous = active; active = null;
        active = await store.open(previous.workspaceId);
        if (input.action === 'list-imports') imports = await listImports(store, active.workspaceId, alive);
        else {
          const paths = await chooseMaterials(input.action === 'import-files' ? 'files' : 'folder');
          if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
          if (!paths?.length) { cancelled = true; imports = await listImports(store, active.workspaceId, alive); }
          else imports = await importSelected(store, active.workspaceId, paths, alive);
        }
      } else if (input.action === 'open-registered') {
        // A user explicitly enters recovery or migration for a listed case.
        // Validate its registered storage before the normal open/recovery path.
        await store.restoreContext(input.workspaceId);
        if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
        const opened = await store.open(input.workspaceId);
        if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
        active = opened;
      } else {
        const selected = await choose(input.action);
        if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
        if (!selected) cancelled = true;
        else if (input.action === 'create') active = await (store.createV2?store.createV2(selected,input.caseLabel):store.create(selected, input.caseLabel));
        else {
          const matches = await store.findWorkspacesByDirectory(selected);
          if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
          if (matches.length === 0) throw new WorkspaceError('WORKSPACE_INVALID');
          if (matches.length === 1) {
            active = await store.open(matches[0].workspaceId);
          } else {
            const pickedId = chooseCandidate ? await chooseCandidate(matches) : undefined;
            if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
            if (!pickedId) cancelled = true;
            else active = await store.open(pickedId);
          }
        }
      }
      if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
      const response = workspaceResponseSchema.safeParse({ protocolVersion: 1, requestId: input.requestId, ok: true, workspace: active, cancelled, ...(imports ? { imports } : {}), ...(routes ? { routes } : {}), ...(route ? { route } : {}),
        ...(migrationView!==undefined?{migrationView}:{}),...(migrationReceipt?{migrationReceipt}:{}),...(historyExport?{historyExport}:{}) });
      return response.success && matchesWorkspaceResponse(input, response.data) ? response.data : workspaceFailure(id, 'INVALID_RESPONSE');
    } catch (error) {
      if (error instanceof ImportError && error.code === 'IMPORT_INTEGRITY') active = null;
      if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
      if(error instanceof MigrationPendingError)return {...workspaceFailure(id,error.code),operationId:error.operationId};
      const sidecarCode = error instanceof SidecarError && Object.hasOwn(workspaceMessages, error.code)
        ? error.code as WorkspaceErrorCode : null;
      return workspaceFailure(id, error instanceof WorkspaceError || error instanceof ImportError
        ? error.code : sidecarCode ?? 'WORKSPACE_IO');
    } finally {
      // Cleared before the release record, so the record's own `holderHeldMs` reads the interval
      // that just ended rather than a value zeroed under it.
      const heldMs = holder ? Date.now() - holder.since : null;
      noteWorkspaceGuard({ kind: 'released', action: input.action, requestId: input.requestId,
        holderAction: null, holderRequestId: null, holderHeldMs: heldMs, code: null });
      holder = null; busy = false; running = undefined;
    }
  } };
}
export type WorkspaceController = ReturnType<typeof createWorkspaceController>;

export function withStartupRecovery(store:WorkspaceStore,controller:WorkspaceController,recovery:()=>Promise<unknown>=()=>store.recover()):WorkspaceController {
  // No unhandled rejection, no fallback to processing, and a retry after failure.
  const recover=()=>recovery().then(()=>null,(error:unknown):WorkspaceErrorCode=>error instanceof WorkspaceError?error.code:'WORKSPACE_RECOVERY');
  let startup:Promise<WorkspaceErrorCode|null>|undefined=recover();let ready=false;
  return {cancelActive:()=>controller.cancelActive(),
    currentWorkspace:()=>controller.currentWorkspace(),
    clearWorkspace:(workspaceId:string)=>controller.clearWorkspace(workspaceId),
    handle:async(raw,alive)=>{
    if(!ready){startup??=recover();const failure=await startup;startup=undefined;if(failure)return workspaceFailure(correlationId(raw),failure);ready=true;}
    return controller.handle(raw,alive);
  }};
}

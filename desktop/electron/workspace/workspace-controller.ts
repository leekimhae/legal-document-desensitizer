import { basename, dirname } from 'node:path';
import { correlationId } from '../../shared/ipc-contract.ts';
import { matchesWorkspaceResponse, workspaceFailure, workspaceRequestSchema, workspaceResponseSchema, type WorkspaceResponse, type WorkspaceSummary, type WorkspaceErrorCode } from '../../shared/workspace-contract.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { DocumentRoutingService } from '../sidecar/document-routing-service.ts';
import type { RouteSummary } from '../../shared/routing-contract.ts';
import { plainDirectory, WorkspaceError } from './layout.ts';
import type { WorkspaceStore } from './workspace-store.ts';
import { importSelected, listImports } from '../import/import-store.ts';
import { ImportError } from '../import/source-path.ts';
import type { ImportView } from '../../shared/import-contract.ts';

export function createWorkspaceController(store: WorkspaceStore, choose: (kind: 'create' | 'open') => Promise<string | undefined>,
  chooseMaterials: (kind: 'files' | 'folder') => Promise<string[] | undefined> = async () => undefined,
  routing?: Pick<DocumentRoutingService, 'route' | 'list'>) {
  let active: WorkspaceSummary | null = null;
  let busy = false;
  let running: AbortController | undefined;
  const seen = new Set<string>();
  return { cancelActive() { running?.abort(); }, async handle(raw: unknown, alive: () => boolean = () => true): Promise<WorkspaceResponse> {
    const id = correlationId(raw);
    const parsed = workspaceRequestSchema.safeParse(raw);
    if (!parsed.success) return workspaceFailure(id, 'INVALID_REQUEST');
    if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
    const input = parsed.data;
    if (seen.has(input.requestId)) return workspaceFailure(id, 'INVALID_REQUEST');
    if (busy || seen.size >= 4096) return workspaceFailure(id, 'BUSY');
    seen.add(input.requestId); busy = true;
    try {
      let cancelled = false;
      let imports: ImportView | undefined;
      let route: RouteSummary | undefined;
      let routes: RouteSummary[] | undefined;
      if (input.action === 'route-material' || input.action === 'list-routes') {
        if (!active) return workspaceFailure(id, 'IMPORT_NO_WORKSPACE');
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
        const previous = active; active = null;
        active = await store.open(previous.workspaceId);
        if (input.action === 'list-imports') imports = await listImports(store, active.workspaceId, alive);
        else {
          const paths = await chooseMaterials(input.action === 'import-files' ? 'files' : 'folder');
          if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
          if (!paths?.length) { cancelled = true; imports = await listImports(store, active.workspaceId, alive); }
          else imports = await importSelected(store, active.workspaceId, paths, alive);
        }
      } else {
        const selected = await choose(input.action);
        if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
        if (!selected) cancelled = true;
        else if (input.action === 'create') active = await store.create(selected, input.caseLabel);
        else {
          active = null;
          const directory = await plainDirectory(selected);
          if (await plainDirectory(dirname(directory)) !== await plainDirectory(store.internalRoot)) throw new WorkspaceError('WORKSPACE_INVALID');
          active = await store.open(basename(directory));
        }
      }
      if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
      const response = workspaceResponseSchema.safeParse({ protocolVersion: 1, requestId: input.requestId, ok: true, workspace: active, cancelled, ...(imports ? { imports } : {}), ...(routes ? { routes } : {}), ...(route ? { route } : {}) });
      return response.success && matchesWorkspaceResponse(input, response.data) ? response.data : workspaceFailure(id, 'INVALID_RESPONSE');
    } catch (error) {
      if (error instanceof ImportError && error.code === 'IMPORT_INTEGRITY') active = null;
      if (!alive()) return workspaceFailure(id, 'FORBIDDEN');
      return workspaceFailure(id, error instanceof WorkspaceError || error instanceof ImportError || error instanceof SidecarError ? error.code : 'WORKSPACE_IO');
    } finally { busy = false; running = undefined; }
  } };
}
export type WorkspaceController = ReturnType<typeof createWorkspaceController>;

export function withStartupRecovery(store:WorkspaceStore,controller:WorkspaceController,recovery:()=>Promise<unknown>=()=>store.recover()):WorkspaceController {
  // No unhandled rejection, no fallback to processing, and a retry after failure.
  const recover=()=>recovery().then(()=>null,(error:unknown):WorkspaceErrorCode=>error instanceof WorkspaceError?error.code:'WORKSPACE_RECOVERY');
  let startup:Promise<WorkspaceErrorCode|null>|undefined=recover();let ready=false;
  return {cancelActive:()=>controller.cancelActive(),handle:async(raw,alive)=>{
    if(!ready){startup??=recover();const failure=await startup;startup=undefined;if(failure)return workspaceFailure(correlationId(raw),failure);ready=true;}
    return controller.handle(raw,alive);
  }};
}

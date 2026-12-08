import {
  CANCEL_GRACE_MS, MAX_CASE_FRAME_BYTES, MAX_FRAME_BYTES, sidecarCancelSchema, sidecarRequestLimitCode,
  sidecarMessageSchema, sidecarRequestSchema,
  type SidecarCancel, type SidecarMessage, type SidecarRequest,
} from '../../shared/sidecar-contract.ts';
import { ERROR_MESSAGES } from '../../shared/ipc-contract.ts';
import { PUBLISH_CHECKPOINTS } from '../../shared/atomic-release-contract.ts';
import { strictJson } from './strict-json.ts';

const documentErrorCodes = new Set(['PDF_ENCRYPTED', 'INVALID_PDF', 'DOCUMENT_LIMIT_EXCEEDED', 'DOCUMENT_CONVERSION_FAILED', 'UNSUPPORTED_TEXT_ENCODING']);

export function isCaseEngineResult(message: SidecarMessage): boolean {
  return message.type === 'result' && 'engine' in message.result && message.result.engine === 'sensitive'
    || message.type === 'result' && 'engine' in message.result && message.result.engine === 'publish';
}

function assertRequestSize(method: unknown, bytes: number): void {
  const code = sidecarRequestLimitCode(method);
  if (bytes > (code ? MAX_CASE_FRAME_BYTES : MAX_FRAME_BYTES)) throw new Error(code ?? 'PROTOCOL_ERROR');
}

export function assertSidecarRequestFrameSize(request: SidecarRequest): void {
  assertRequestSize(request.method, Buffer.byteLength(JSON.stringify(request), 'utf8'));
}

function checkMessageSize(message: SidecarMessage, bytes: number): void {
  if (message.type === 'request') assertRequestSize(message.method, bytes);
  else if (bytes > (isCaseEngineResult(message) ? MAX_CASE_FRAME_BYTES : MAX_FRAME_BYTES))
    throw new Error('PROTOCOL_ERROR');
}

export function encodeFrame(raw: unknown): Buffer {
  const parsed = sidecarMessageSchema.safeParse(raw);
  if (!parsed.success) throw new Error('PROTOCOL_ERROR');
  const text = JSON.stringify(parsed.data);
  const bytes = Buffer.byteLength(text, 'utf8');
  checkMessageSize(parsed.data, bytes);
  const frame = Buffer.allocUnsafe(4 + bytes);
  frame.writeUInt32BE(bytes, 0);
  frame.write(text, 4, bytes, 'utf8');
  return frame;
}

export class FrameDecoder {
  private header = Buffer.alloc(4);
  private headerLength = 0;
  private body: Buffer | null = null;
  private bodyLength = 0;
  private closed = false;

  private fail(): never {
    this.closed = true;
    this.body = null;
    throw new Error('PROTOCOL_ERROR');
  }

  push(chunk: Uint8Array): SidecarMessage[] {
    if (this.closed) return this.fail();
    const messages: SidecarMessage[] = [];
    let offset = 0;
    try {
      while (offset < chunk.byteLength) {
        if (!this.body) {
          const count = Math.min(4 - this.headerLength, chunk.byteLength - offset);
          this.header.set(chunk.subarray(offset, offset + count), this.headerLength);
          this.headerLength += count;
          offset += count;
          if (this.headerLength < 4) continue;
          const length = this.header.readUInt32BE(0);
          if (length < 1 || length > MAX_CASE_FRAME_BYTES) return this.fail();
          this.body = Buffer.allocUnsafe(length);
          this.bodyLength = 0;
        }
        const count = Math.min(this.body.length - this.bodyLength, chunk.byteLength - offset);
        this.body.set(chunk.subarray(offset, offset + count), this.bodyLength);
        this.bodyLength += count;
        offset += count;
        if (this.bodyLength !== this.body.length) continue;
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(this.body);
        const parsed = sidecarMessageSchema.safeParse(strictJson(text));
        if (!parsed.success) return this.fail();
        checkMessageSize(parsed.data, this.bodyLength);
        messages.push(parsed.data);
        this.body = null;
        this.headerLength = 0;
      }
    } catch { return this.fail(); }
    return messages;
  }

  end(): void {
    if (this.closed || this.body || this.headerLength !== 0) return this.fail();
    this.closed = true;
  }
}

// SidecarSupervisor drives poll().terminate through the native Job Object host.
export class SidecarConversation {
  private request: SidecarRequest;
  private clock: () => number;
  private deadline: number;
  private nextSequence = 1;
  private percent = 0;
  private stageIndex = -1;
  private terminal = false;
  private recoveryStage = 0;
  private failed = false;
  private cancellation: { reason: 'CANCELLED' | 'TIMEOUT'; deadline: number } | null = null;

  constructor(raw: unknown, clock: () => number = () => performance.now()) {
    const parsed = sidecarRequestSchema.safeParse(raw);
    if (!parsed.success) throw new Error('PROTOCOL_ERROR');
    this.request = parsed.data;
    this.clock = clock;
    this.deadline = clock() + this.request.timeoutMs;
  }

  private fail(): never { this.failed = true; throw new Error('PROTOCOL_ERROR'); }

  accept(raw: unknown): SidecarMessage | null {
    if (this.failed || this.terminal) return this.fail();
    const parsed = sidecarMessageSchema.safeParse(raw);
    if (!parsed.success) return this.fail();
    const message = parsed.data;
    if (message.type !== 'progress' && message.type !== 'result' && message.type !== 'error' &&
        message.type !== 'recovery.state') return this.fail();
    if (message.requestId !== this.request.requestId || message.jobId !== this.request.jobId || message.caseId !== this.request.caseId) return this.fail();
    if (message.sequence !== this.nextSequence) return this.fail();
    if (message.type==='result' && ((this.request.method==='core.status') !== ('core' in message.result))) return this.fail();
    if (message.type==='result' && ((this.request.method==='mineru.initialize') !== ('state' in message.result && message.result.state==='ready'))) return this.fail();
    if (message.type==='result' && ((this.request.method==='mineru.ocr') !== ('state' in message.result && message.result.state==='ocr-complete'))) return this.fail();
    if (message.type==='result' && this.request.method==='mineru.ocr' && 'sourceSha256' in message.result && message.result.sourceSha256!==this.request.params.sourceSha256) return this.fail();
    if (message.type==='error' && documentErrorCodes.has(message.error.code) && this.request.method!=='mineru.ocr') return this.fail();
    if (!this.cancellation && this.clock() >= this.deadline) return this.fail();
    if (this.cancellation && (this.clock() >= this.cancellation.deadline || message.type === 'result')) return this.fail();
    if (message.type === 'progress') {
      if (message.percent < this.percent) return this.fail();
      const stages=this.request.method==='mineru.initialize'?['starting','checking','loading-model','ready']
        :this.request.method==='mineru.ocr' && this.request.params.format!=='pdf'?['starting','checking','converting','writing','complete']
        :this.request.method==='mineru.ocr'?['starting','checking','loading-model','rendering','recognizing','writing','complete']
        :this.request.method==='publish.inspect'||this.request.method==='publish.plan'||this.request.method==='publish.prepare'?['starting','checking','complete']
        :this.request.method==='publish.recover'?['starting','checking','recovered','complete']
        :this.request.method==='publish.rollback'?['starting','checking','pointer-written','pointer-switched','complete']
        :this.request.method==='publish.publish'?['starting','checking',...PUBLISH_CHECKPOINTS,'complete']
        :this.request.method==='agent.read-material'?['starting','checking','complete']
        :['starting','checking'];
      const index=stages.indexOf(message.stage);
      if(index<0||index<this.stageIndex)return this.fail();
      this.stageIndex=index;
      this.percent = message.percent;
    } else if (message.type === 'recovery.state') {
      if (this.request.method !== 'sensitive.recovery-session' ||
          message.stage !== ['warning', 'confirmed', 'secret-required', 'staged'][this.recoveryStage]) return this.fail();
      this.recoveryStage++;
    } else {
      if (message.type === 'result' && this.request.method === 'sensitive.recovery-session' && this.recoveryStage !== 4)
        return this.fail();
      this.terminal = true;
    }
    this.nextSequence++;
    if (this.cancellation && (message.type === 'progress' || message.type === 'recovery.state')) return null;
    if (this.cancellation && message.type === 'error') {
      const code = this.cancellation.reason;
      return { ...message, error: { code, message: ERROR_MESSAGES[code] } };
    }
    return message;
  }

  cancel(reason: 'CANCELLED' | 'TIMEOUT'): SidecarCancel {
    if (this.failed || this.terminal || this.cancellation) return this.fail();
    this.cancellation = { reason, deadline: this.clock() + CANCEL_GRACE_MS };
    return sidecarCancelSchema.parse({
      protocolVersion: 1, type: 'cancel', requestId: this.request.requestId,
      jobId: this.request.jobId, caseId: this.request.caseId, reason,
    });
  }

  poll(): { cancel: SidecarCancel | null; terminate: boolean } {
    if (this.failed) return { cancel: null, terminate: true };
    if (this.terminal) return { cancel: null, terminate: false };
    if (this.cancellation) return { cancel: null, terminate: this.clock() >= this.cancellation.deadline };
    if (this.clock() >= this.deadline) return { cancel: this.cancel('TIMEOUT'), terminate: false };
    return { cancel: null, terminate: false };
  }
}

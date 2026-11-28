/* eslint-disable no-control-regex -- Intentionally reject control characters in archive names and text. */
import type { FileHandle } from 'node:fs/promises';
import type { z } from 'zod';
import { extensionSchema, type SourceRecord } from '../../shared/import-contract.ts';
import { refuse } from './source-path.ts';

async function slice(handle: FileHandle, offset: number, length: number): Promise<Buffer> {
  const result = Buffer.alloc(length); let read = 0;
  while (read < length) { const { bytesRead } = await handle.read(result, read, length - read, offset + read); if (!bytesRead) refuse('IMPORT_CHANGED'); read += bytesRead; }
  return result;
}
async function docx(handle: FileHandle, size: number): Promise<void> {
  if (size < 22) refuse('IMPORT_TYPE');
  const tail = await slice(handle, Math.max(0, size - 65557), Math.min(size, 65557));
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0 || end + 22 > tail.length || end + 22 + tail.readUInt16LE(end + 20) !== tail.length) refuse('IMPORT_TYPE');
  const count = tail.readUInt16LE(end + 10); const cdSize = tail.readUInt32LE(end + 12); const offset = tail.readUInt32LE(end + 16);
  if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6) || count !== tail.readUInt16LE(end + 8) || !count || count > 512 || cdSize > 1024 * 1024 || offset + cdSize !== size - tail.length + end) refuse('IMPORT_TYPE');
  const directory = await slice(handle, offset, cdSize); const names = new Set<string>(); let cursor = 0; let total = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > cdSize || directory.readUInt32LE(cursor) !== 0x02014b50) refuse('IMPORT_TYPE');
    const flags = directory.readUInt16LE(cursor + 8); const method = directory.readUInt16LE(cursor + 10);
    const compressed = directory.readUInt32LE(cursor + 20); const expanded = directory.readUInt32LE(cursor + 24);
    const length = directory.readUInt16LE(cursor + 28); const extra = directory.readUInt16LE(cursor + 30); const comment = directory.readUInt16LE(cursor + 32);
    const attrs = directory.readUInt32LE(cursor + 38); const localOffset = directory.readUInt32LE(cursor + 42);
    if (cursor + 46 + length + extra + comment > cdSize || directory.readUInt16LE(cursor + 34) !== 0) refuse('IMPORT_TYPE');
    const nameBytes = directory.subarray(cursor + 46, cursor + 46 + length);
    let name: string; try { name = new TextDecoder('utf-8', { fatal: true }).decode(nameBytes); } catch { refuse('IMPORT_TYPE'); }
    const parts = name.replace(/\/$/, '').split('/');
    if (!name || name.includes('\\') || name.includes(':') || name.startsWith('/') || parts.some((p) => !p || p === '.' || p === '..') || /[\x00-\x1f\x7f]/.test(name) || names.has(name.toLowerCase())) refuse('IMPORT_TYPE');
    if (flags & 1 || ![0, 8].includes(method) || ((attrs >>> 16) & 0o170000) === 0o120000 || /vbaproject\.bin$/i.test(name) || expanded > 128 * 1024 * 1024 || expanded > Math.max(1, compressed) * 200) refuse('IMPORT_TYPE');
    total += expanded; if (total > 256 * 1024 * 1024 || localOffset + 30 > offset) refuse('IMPORT_TYPE');
    const local = await slice(handle, localOffset, 30);
    if (local.readUInt32LE(0) !== 0x04034b50 || local.readUInt16LE(6) !== flags || local.readUInt16LE(8) !== method || local.readUInt16LE(26) !== length) refuse('IMPORT_TYPE');
    if (localOffset + 30 + length + local.readUInt16LE(28) + compressed > offset) refuse('IMPORT_TYPE');
    if (!(await slice(handle, localOffset + 30, length)).equals(nameBytes)) refuse('IMPORT_TYPE');
    names.add(name.toLowerCase()); cursor += 46 + length + extra + comment;
  }
  if (cursor !== cdSize || !['[content_types].xml', '_rels/.rels', 'word/document.xml'].every((name) => names.has(name))) refuse('IMPORT_TYPE');
}
export function textDecoders(head: Buffer, extension: z.infer<typeof extensionSchema>): TextDecoder[] {
  // Bounded format sniff only. The confined adapter validates all declarations,
  // BOM consistency and the complete byte stream before producing any Markdown.
  const legacyHtml = (extension === '.html' || extension === '.htm') && /<meta\b[^>]*\bcharset\s*=\s*["']?(?:gb18030|gbk|gb2312)(?=[\s;"'/>])/i
    .test(head.toString('latin1').replace(/<!--[\s\S]*?-->/g, ''));
  const utf8Bom = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf;
  const encodings = head[0] === 0xff && head[1] === 0xfe ? ['utf-16le'] : head[0] === 0xfe && head[1] === 0xff ? ['utf-16be'] :
    utf8Bom ? ['utf-8'] : legacyHtml ? ['gb18030'] : ['utf-8','gb18030'];
  return encodings.map(name => new TextDecoder(name,{fatal:true}));
}

export function decodeTextChunk(decoders:TextDecoder[], chunk:Buffer|undefined, stream:boolean):string {
  let first:string|undefined;
  for(const decoder of [...decoders]){
    try {
      const text=decoder.decode(chunk,{stream});
      if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))throw Error();
      first??=text;
    }catch{decoders.splice(decoders.indexOf(decoder),1);}
  }
  if(first===undefined)refuse('IMPORT_TYPE');
  return first;
}
export async function identifyFile(handle: FileHandle, extension: z.infer<typeof extensionSchema>, size: number): Promise<SourceRecord['mime']> {
  const head = await slice(handle, 0, Math.min(size, 65536));
  if (extension === '.pdf') {
    const tail = await slice(handle, Math.max(0, size - 2048), Math.min(size, 2048));
    if (!/^%PDF-[12]\.\d/.test(head.toString('ascii')) || !tail.includes(Buffer.from('%%EOF'))) refuse('IMPORT_TYPE');
    return 'application/pdf';
  }
  if (extension === '.docx') { await docx(handle, size); return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'; }
  const text=decodeTextChunk(textDecoders(head,extension),head,head.length<size);
  if (extension === '.txt') return 'text/plain';
  if (!/<(?:!doctype\s+html|html)(?:\s|>)/i.test(text)) refuse('IMPORT_TYPE');
  return 'text/html';
}

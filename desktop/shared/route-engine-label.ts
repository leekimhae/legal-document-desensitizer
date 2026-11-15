// Historical wire identifiers stay stable; display the backend that actually ran.
export function routeEngineLabel(engine:'markitdown'|'mineru',version?:string):string {
 return engine==='markitdown'?'MarkItDown':version==='3.4.5'?'MinerU':'PaddleOCR';
}

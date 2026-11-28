// Historical wire identifiers stay stable; display the backend that actually ran.
export function routeEngineLabel(engine:'markitdown'|'mineru',version?:string):string {
 return engine==='markitdown'?'旧版文档解析器':version==='3.4.5'?'MinerU':'PaddleOCR';
}

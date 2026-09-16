// JSON.parse alone silently discards duplicate keys (including secret-bearing values).
export function strictJson(text: string): unknown {
  const stack: Array<Set<string>|null> = [];
  for(let index=0;index<text.length;index++) {
    const ch=text[index];
    if(ch==='{' || ch==='[') {stack.push(ch==='{'?new Set():null);if(stack.length>32)throw Error('PROTOCOL_ERROR');}
    else if(ch==='}' || ch===']') stack.pop();
    else if(ch==='"') {
      const start=index++;
      while(index<text.length && text[index]!=='"') {if(text[index]==='\\')index++;index++;}
      let next=index+1;while(/\s/u.test(text[next]??'x'))next++;
      if(text[next]===':') {
        const key=JSON.parse(text.slice(start,index+1)) as string;const keys=stack.at(-1);
        if(!keys || keys.has(key))throw Error('PROTOCOL_ERROR');keys.add(key);
      }
    }
  }
  return JSON.parse(text) as unknown;
}

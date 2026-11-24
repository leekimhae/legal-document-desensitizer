// Bounded owner/group/DACL grammar. Domain-relative aliases cannot be resolved
// without a domain binding, so reject them rather than invent a normalized SID.
const aliases=new Map(Object.entries({
  WD:'S-1-1-0',CO:'S-1-3-0',CG:'S-1-3-1',OW:'S-1-3-4',NU:'S-1-5-2',IU:'S-1-5-4',SU:'S-1-5-6',AN:'S-1-5-7',
  ED:'S-1-5-9',PS:'S-1-5-10',AU:'S-1-5-11',RC:'S-1-5-12',SY:'S-1-5-18',LS:'S-1-5-19',NS:'S-1-5-20',
  BA:'S-1-5-32-544',BU:'S-1-5-32-545',BG:'S-1-5-32-546',PU:'S-1-5-32-547',AO:'S-1-5-32-548',SO:'S-1-5-32-549',
  PO:'S-1-5-32-550',BO:'S-1-5-32-551',RE:'S-1-5-32-552',RU:'S-1-5-32-554',RD:'S-1-5-32-555',NO:'S-1-5-32-556',
  MU:'S-1-5-32-558',LU:'S-1-5-32-559',IS:'S-1-5-32-568',CY:'S-1-5-32-569',ER:'S-1-5-32-573',CD:'S-1-5-32-574',
  AC:'S-1-15-2-1',LW:'S-1-16-4096',ME:'S-1-16-8192',MP:'S-1-16-8448',HI:'S-1-16-12288',SI:'S-1-16-16384',
}));
export function canonicalSid(value) {
  if (aliases.has(value)) return aliases.get(value);
  if (typeof value !== 'string' || !/^S-1-(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*)){1,15}$/u.test(value)) return null;
  const [, , authority, ...parts] = value.split('-');
  return BigInt(authority)<=0xffffffffffffn && parts.every(p=>BigInt(p)<=0xffffffffn)?value:null;
}
export const validSid=value=>canonicalSid(value)!==null;
const pairs = (value, allowed) => value.length % 2 === 0 && [...value.matchAll(/../gu)].every(m => allowed.has(m[0])) && new Set(value.match(/../gu) ?? []).size * 2 === value.length;
export function parseSddlSids(value) {
  if (typeof value !== 'string') return null;
  const match = /^O:([^:()]+)G:([^:()]+)D:((?:P|AI|AR)*)(.*)$/u.exec(value);
  if (!match || !validSid(match[1]) || !validSid(match[2])) return null;
  const sids=new Set([canonicalSid(match[1]),canonicalSid(match[2])]);
  const controls = match[3].match(/P|AI|AR/gu) ?? [];
  if (new Set(controls).size !== controls.length) return null;
  const guid = value => value === '' || /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(value);
  const flags = new Set(['OI','CI','NP','IO','ID']);
  const rights = new Set(['GA','GR','GW','GX','RC','SD','WD','WO','FA','FR','FW','FX','CC','DC','LC','SW','RP','WP','DT','LO','CR']);
  let rest = match[4];
  while (rest.length) {
    const ace = /^\(([^()]*)\)/u.exec(rest);
    if (!ace) return null;
    const fields = ace[1].split(';');
    if (fields.length !== 6) return null;
    const [type, f, r, object, inherit, sid] = fields;
    if (!['A','D','OA','OD'].includes(type) || !pairs(f, flags) || !validSid(sid) || !guid(object) || !guid(inherit)) return null;
    if (['A','D'].includes(type) && (object || inherit)) return null;
    if (!r || (!/^0x[a-f0-9]{1,8}$/iu.test(r) && !pairs(r, rights))) return null;
    sids.add(canonicalSid(sid));rest = rest.slice(ace[0].length);
  }
  return sids;
}
export const validSddl=value=>parseSddlSids(value)!==null;

// Deliberately bounded Windows owner/group/DACL grammar; unsupported ACEs fail closed.
const aliases = new Set(('AA AC AN AO AP AU BA BG BO BU CA CD CG CO CN CY DA DC DD DG DU EA ED EK ER ES HA HI HO IS IU KA LA LG LS LU LW ME MP MU NO NS NU OW PA PO PS PU RA RC RD RE RM RO RS RU SA SI SO SS SU SY UD WD WR').split(' '));
export function validSid(value) {
  if (aliases.has(value)) return true;
  if (typeof value !== 'string' || !/^S-1-\d+(?:-\d+){1,15}$/u.test(value)) return false;
  const [, , authority, ...parts] = value.split('-');
  return BigInt(authority) <= 0xffffffffffffn && parts.every(p => BigInt(p) <= 0xffffffffn);
}
const pairs = (value, allowed) => value.length % 2 === 0 && [...value.matchAll(/../gu)].every(m => allowed.has(m[0])) && new Set(value.match(/../gu) ?? []).size * 2 === value.length;
export function validSddl(value) {
  if (typeof value !== 'string') return false;
  const match = /^O:([^:()]+)G:([^:()]+)D:((?:P|AI|AR)*)(.*)$/u.exec(value);
  if (!match || !validSid(match[1]) || !validSid(match[2])) return false;
  const controls = match[3].match(/P|AI|AR/gu) ?? [];
  if (new Set(controls).size !== controls.length) return false;
  const guid = value => value === '' || /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(value);
  const flags = new Set(['OI','CI','NP','IO','ID']);
  const rights = new Set(['GA','GR','GW','GX','RC','SD','WD','WO','FA','FR','FW','FX','CC','DC','LC','SW','RP','WP','DT','LO','CR']);
  let rest = match[4];
  while (rest.length) {
    const ace = /^\(([^()]*)\)/u.exec(rest);
    if (!ace) return false;
    const fields = ace[1].split(';');
    if (fields.length !== 6) return false;
    const [type, f, r, object, inherit, sid] = fields;
    if (!['A','D','OA','OD'].includes(type) || !pairs(f, flags) || !validSid(sid) || !guid(object) || !guid(inherit)) return false;
    if (['A','D'].includes(type) && (object || inherit)) return false;
    if (!r || (!/^0x[a-f0-9]{1,8}$/iu.test(r) && !pairs(r, rights))) return false;
    rest = rest.slice(ace[0].length);
  }
  return true;
}

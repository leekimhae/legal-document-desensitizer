export const LEGACY_PUBLISH_ROOT_NAME = '02_Agent脱敏材料';
const calendarDay = String.raw`(?!0000)\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])`;
const minute = String.raw`(?:[01]\d|2[0-3])-[0-5]\d`;
// Spell out ASCII case folding so exported JSON schemas enforce the same grammar.
export const PUBLISH_ROOT_NAME_SOURCE = `(?:${calendarDay}(?:_${minute})?|02_[Aa][Gg][Ee][Nn][Tt]脱敏材料)`;
export const publishRootNamePattern = new RegExp(`^${PUBLISH_ROOT_NAME_SOURCE}$`, 'u');

export function isPublishRootName(name: string): boolean {
  if (name.toLowerCase() === LEGACY_PUBLISH_ROOT_NAME.toLowerCase()) return true;
  if (!publishRootNamePattern.test(name)) return false;
  const [year, month, day] = name.slice(0, 10).split('-').map(Number);
  const calendar = new Date(0);
  // Use UTC only for calendar arithmetic, independent of local daylight-saving gaps.
  calendar.setUTCFullYear(year, month - 1, day);
  return calendar.getUTCMonth() === month - 1;
}

export function localPublishMinute(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = [String(date.getFullYear()).padStart(4, '0'), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  return `${day}_${pad(date.getHours())}-${pad(date.getMinutes())}`;
}

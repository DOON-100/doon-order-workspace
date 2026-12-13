const chinaDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
export const today=()=>chinaDate.format(new Date());

let cachedToday = '';
let cachedSoonCutoff = '';

export function getSoonCutoff(todayStr: string): string {
  if (cachedToday === todayStr && cachedSoonCutoff) return cachedSoonCutoff;
  const dt = new Date(`${todayStr}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 7);
  cachedSoonCutoff = dt.toISOString().slice(0, 10);
  cachedToday = todayStr;
  return cachedSoonCutoff;
}

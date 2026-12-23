export function elapsedRelationship(now, start) {
  if (!Number.isFinite(now) || !Number.isFinite(start)) return 'Contador no disponible';
  const nowTime = new Date(now).getTime();
  const startTime = new Date(start).getTime();
  if (!Number.isFinite(nowTime) || !Number.isFinite(startTime) || nowTime < 0 || startTime < 0) return 'Contador no disponible';
  if (startTime > nowTime) return 'El contador aún no ha comenzado';
  let cursor = new Date(startTime);
  const end = new Date(nowTime);
  let years = end.getUTCFullYear() - cursor.getUTCFullYear();
  cursor.setUTCFullYear(cursor.getUTCFullYear() + years);
  if (!Number.isFinite(cursor.getTime())) return 'Contador no disponible';
  if (cursor > end) { years--; cursor.setUTCFullYear(cursor.getUTCFullYear() - 1); }
  if (!Number.isFinite(cursor.getTime())) return 'Contador no disponible';
  let months = (end.getUTCFullYear() - cursor.getUTCFullYear()) * 12 + end.getUTCMonth() - cursor.getUTCMonth();
  const monthAnchor = new Date(cursor);
  cursor.setUTCMonth(cursor.getUTCMonth() + months);
  if (!Number.isFinite(cursor.getTime())) return 'Contador no disponible';
  if (cursor > end) { months--; cursor = monthAnchor; cursor.setUTCMonth(cursor.getUTCMonth() + months); }
  if (!Number.isFinite(cursor.getTime())) return 'Contador no disponible';
  let rest = Math.max(0, end - cursor);
  const days = Math.floor(rest / 86400000); rest %= 86400000;
  const hours = Math.floor(rest / 3600000); rest %= 3600000;
  const minutes = Math.floor(rest / 60000); rest %= 60000;
  const seconds = Math.floor(rest / 1000);
  if (![years, months, days, hours, minutes, seconds].every(Number.isFinite)) return 'Contador no disponible';
  return `${years} años · ${months} meses · ${days} días · ${hours} h · ${minutes} min · ${seconds} s`;
}

export function remainingTime(target, now) {
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const rest = seconds % 60;
  return `${days}d ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(rest).padStart(2, '0')}s`;
}

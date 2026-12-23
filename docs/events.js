export function elapsedRelationship(now, start) {
  if (!Number.isFinite(now) || !Number.isFinite(start) || now < 0 || start < 0) return 'Contador no disponible';
  if (start > now) return 'El contador aún no ha comenzado';
  let cursor = new Date(Math.min(now, start));
  const end = new Date(Math.max(now, start));
  let years = end.getUTCFullYear() - cursor.getUTCFullYear();
  cursor.setUTCFullYear(cursor.getUTCFullYear() + years);
  if (cursor > end) { years--; cursor.setUTCFullYear(cursor.getUTCFullYear() - 1); }
  let months = (end.getUTCFullYear() - cursor.getUTCFullYear()) * 12 + end.getUTCMonth() - cursor.getUTCMonth();
  const monthAnchor = new Date(cursor);
  cursor.setUTCMonth(cursor.getUTCMonth() + months);
  if (cursor > end) { months--; cursor = monthAnchor; cursor.setUTCMonth(cursor.getUTCMonth() + months); }
  let rest = Math.max(0, end - cursor);
  const days = Math.floor(rest / 86400000); rest %= 86400000;
  const hours = Math.floor(rest / 3600000); rest %= 3600000;
  const minutes = Math.floor(rest / 60000); rest %= 60000;
  const seconds = Math.floor(rest / 1000);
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

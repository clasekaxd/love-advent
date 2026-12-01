export function elapsedRelationship(now, start) {
  const difference = Math.max(0, now - start);
  const days = Math.floor(difference / 86400000);
  const hours = Math.floor(difference % 86400000 / 3600000);
  const minutes = Math.floor(difference % 3600000 / 60000);
  return `${days} días, ${hours} horas y ${minutes} minutos`;
}

export function remainingTime(target, now) {
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const rest = seconds % 60;
  return `${days}d ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(rest).padStart(2, '0')}s`;
}

export const days = Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0'));
const MiB = 1024 * 1024;
export const fileLimit = 6 * MiB;
export const letterLimit = 8 * MiB;
export const writeLimit = 15_000_000;
const encodedLimit = (bytes) => 4 * Math.ceil(bytes / 3);
export const allowedMedia = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav',
  'video/mp4', 'video/webm',
]);

export function validateRawFiles(files) {
  let total = 0;
  for (const { name, size, type } of files) {
    if (!allowedMedia.has(type)) throw new Error(`El formato de «${name}» no es compatible.`);
    if (!Number.isSafeInteger(size) || size <= 0 || size > fileLimit) {
      throw new Error(`«${name}» debe pesar entre 1 byte y 6 MiB.`);
    }
    total += size;
  }
  if (total > letterLimit) throw new Error('Los adjuntos de una carta deben sumar como máximo 8 MiB.');
}

export async function encodeFile(file) {
  validateRawFiles([file]);
  const result = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reader.onabort = () => reject(new Error(`No se pudo leer «${file.name}».`));
    reader.readAsDataURL(file);
  });
  const base64 = result.slice(result.indexOf(',') + 1);
  if (base64.length !== encodedLimit(file.size)) throw new Error('La codificación del adjunto está incompleta.');
  return { id: crypto.randomUUID(), name: file.name, size: file.size, type: file.type, base64 };
}

export function prepareLetter(fields, attachments) {
  validateRawFiles(attachments);
  const manifest = {};
  const media = {};
  let totalEncoded = 0;
  for (const { id, name, size, type, base64 } of attachments) {
    if (typeof base64 !== 'string' || base64.length !== encodedLimit(size) || base64.length > encodedLimit(fileLimit)) {
      throw new Error(`«${name}» supera el límite Base64 o no está completo.`);
    }
    totalEncoded += base64.length;
    manifest[id] = { name, size, type };
    media[id] = base64;
  }
  // Cada archivo puede aportar hasta dos bytes de relleno antes de codificar.
  if (totalEncoded > encodedLimit(letterLimit + Math.max(0, 2 * (attachments.length - 1)))) {
    throw new Error('El total de adjuntos codificados supera el límite de la carta.');
  }
  return { details: { ...fields, attachments: manifest }, media };
}

export function verifyWrite(payload) {
  const size = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
  if (size > writeLimit) throw new Error('El borrador completo supera el límite de la escritura. Reduce los adjuntos.');
  return size;
}

export function mediaBlob(base64, type, size) {
  if (!allowedMedia.has(type) || typeof base64 !== 'string' || base64.length !== encodedLimit(size)) {
    throw new Error('El archivo no está disponible en esta versión de la carta.');
  }
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64) : Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  if (bytes.length !== size) throw new Error('El archivo no está completo.');
  return new Blob([bytes], { type });
}

export function dayLabel(day) {
  return `${Number(day)} de diciembre de 2026`;
}

export function nextRefresh(timestamps, estimatedTime) {
  const next = Object.values(timestamps).filter((time) => time > estimatedTime).sort((a, b) => a - b)[0];
  return next === undefined ? 60_000 : Math.min(60_000, Math.max(150, next - estimatedTime + 150));
}

import { LOCALE, MONEDA, ZONA_HORARIA } from '@entradas/shared';

// Montos en centavos (ADR-0010): 15050 → "Bs 150,50".
const moneda = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: MONEDA });
export const formatearMonto = (centavos: number) => moneda.format(centavos / 100);

// Fechas en UTC desde la API, mostradas en la hora de Bolivia.
const fecha = new Intl.DateTimeFormat(LOCALE, {
  timeZone: ZONA_HORARIA,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export const formatearFecha = (iso: string) => fecha.format(new Date(iso));

// Ciudades de la semilla (Región Metropolitana Kanata). Sin endpoint de
// ciudades todavía: se mantienen a mano junto con packages/db/prisma/semillas/datos.mts.
export const CIUDADES = [
  { slug: 'cochabamba', nombre: 'Cochabamba' },
  { slug: 'quillacollo', nombre: 'Quillacollo' },
  { slug: 'sacaba', nombre: 'Sacaba' },
  { slug: 'tiquipaya', nombre: 'Tiquipaya' },
  { slug: 'colcapirhua', nombre: 'Colcapirhua' },
  { slug: 'vinto', nombre: 'Vinto' },
  { slug: 'sipe-sipe', nombre: 'Sipe Sipe' },
] as const;

// "150", "150,5" o "150.50" → 15050. Sobre el texto, sin pasar por float:
// 1.15 * 100 da 114.99999999999999. null = no es un monto.
export function aCentavos(texto: string): number | null {
  const m = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(texto.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

// <input type="datetime-local"> no lleva zona horaria: lo que se escribe es hora
// de Bolivia (UTC-4 fijo, sin horario de verano), esté donde esté el navegador.
const DESFASE_BOLIVIA_MS = 4 * 60 * 60 * 1000;
export const deHoraBolivia = (local: string) => `${local.slice(0, 16)}:00-04:00`;
export const aHoraBolivia = (fecha: Date) => new Date(fecha.getTime() - DESFASE_BOLIVIA_MS).toISOString().slice(0, 16);

// Fila n (desde 1) → A..Z, AA… Igual que apps/api/src/inventario/etiqueta-fila.ts.
export function etiquetaFila(n: number): string {
  let etiqueta = '';
  for (let resto = n; resto > 0; resto = Math.floor((resto - 1) / 26)) {
    etiqueta = String.fromCharCode(65 + ((resto - 1) % 26)) + etiqueta;
  }
  return etiqueta;
}

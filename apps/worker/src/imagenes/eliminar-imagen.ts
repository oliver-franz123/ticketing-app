import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const TIMEOUT_MS = 10_000;

// IMAGEN_ELIMINADA (ADR-0019): la API ya borró la referencia; aquí se borra el
// archivo en Cloudinary. Es idempotente: "not found" también es éxito, así que
// repetir la fila después de una caída no molesta.
@Injectable()
export class EliminarImagen {
  constructor(private readonly config: ConfigService) {}

  async ejecutar(publicId: string): Promise<void> {
    // Mismo formato que valida la API al arrancar. Sin ella la fila queda
    // pendiente en el outbox y se procesa cuando se configure.
    const m = /^cloudinary:\/\/(\d+):([\w-]+)@([\w-]+)$/.exec(this.config.get<string>('CLOUDINARY_URL')?.trim() ?? '');
    if (!m) throw new Error('falta CLOUDINARY_URL o no es válida');
    const [, clave, secreto, nube] = m;

    // invalidate: también la saca de la CDN. Parámetros en orden alfabético.
    const timestamp = Math.floor(Date.now() / 1000);
    const firma = createHash('sha1')
      .update(`invalidate=true&public_id=${publicId}&timestamp=${timestamp}${secreto}`)
      .digest('hex');
    // CLOUDINARY_API_BASE solo la usan los tests.
    const base = this.config.get<string>('CLOUDINARY_API_BASE') || 'https://api.cloudinary.com';
    const r = await fetch(`${base}/v1_1/${nube}/image/destroy`, {
      method: 'POST',
      body: new URLSearchParams({
        invalidate: 'true',
        public_id: publicId,
        timestamp: String(timestamp),
        api_key: clave,
        signature: firma,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { result } = (await r.json().catch(() => ({}))) as { result?: string };
    if (!r.ok || (result !== 'ok' && result !== 'not found')) {
      throw new Error(`Cloudinary respondió ${r.status} (${result ?? 'sin resultado'}) al borrar ${publicId}`);
    }
  }
}

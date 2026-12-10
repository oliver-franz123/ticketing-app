import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// Todo lo que la API sabe de Cloudinary está aquí (ADR-0019). Sin SDK: firmar es
// un hash. El borrado lo hace el Worker (apps/worker/src/imagenes).

export interface CuentaCloudinary {
  nube: string;
  clave: string;
  secreto: string;
}

// cloudinary://<api_key>:<api_secret>@<cloud_name>, tal como la da su panel.
// Vacía = imágenes apagadas: el resto de la API funciona igual. Mal escrita =
// la API no arranca. El error no muestra el valor porque lleva el secreto.
export function leerCuentaCloudinary(config: Pick<ConfigService, 'get'>): CuentaCloudinary | null {
  const url = config.get<string>('CLOUDINARY_URL')?.trim();
  if (!url) return null;
  const m = /^cloudinary:\/\/(\d+):([\w-]+)@([\w-]+)$/.exec(url);
  if (!m) throw new Error('CLOUDINARY_URL tiene que ser cloudinary://<api_key>:<api_secret>@<cloud_name>');
  return { clave: m[1], secreto: m[2], nube: m[3] };
}

// Parámetros en orden alfabético, unidos con & y con el secreto pegado al final.
export function firmar(parametros: Record<string, string | number>, secreto: string, algoritmo: 'sha1' | 'sha256' = 'sha1') {
  const texto = Object.keys(parametros)
    .sort()
    .map((k) => `${k}=${parametros[k]}`)
    .join('&');
  return createHash(algoritmo).update(texto + secreto).digest('hex');
}

@Injectable()
export class Cloudinary {
  private readonly cuenta: CuentaCloudinary | null;

  constructor(config: ConfigService) {
    this.cuenta = leerCuentaCloudinary(config);
  }

  get habilitado() {
    return this.cuenta !== null;
  }

  // Permiso para subir UNA imagen directo desde el navegador. Todo lo firmado
  // queda fijo: si alguien cambia el public_id o los formatos, Cloudinary la
  // rechaza. Cloudinary acepta la firma durante una hora.
  // `transformation` achica el original al recibirlo, antes de guardarlo.
  permisoDeSubida(publicId: string) {
    const { nube, clave, secreto } = this.exigirCuenta();
    const parametros = {
      allowed_formats: 'jpg,png,webp',
      overwrite: 'false',
      public_id: publicId,
      timestamp: String(Math.floor(Date.now() / 1000)),
      transformation: 'c_limit,h_2000,w_2000',
    };
    return {
      url: `https://api.cloudinary.com/v1_1/${nube}/image/upload`,
      campos: { ...parametros, api_key: clave, signature: firmar(parametros, secreto) },
    };
  }

  // Cloudinary firma su respuesta con el mismo secreto: prueba que la imagen se
  // subió de verdad. El navegador hace de mensajero y no se le cree sin esto.
  // La cuenta puede estar configurada con SHA-1 o SHA-256: se sabe por el largo.
  respuestaValida(publicId: string, version: number, firma: string): boolean {
    const esperada = firmar(
      { public_id: publicId, version },
      this.exigirCuenta().secreto,
      firma.length === 64 ? 'sha256' : 'sha1',
    );
    return firma.length === esperada.length && timingSafeEqual(Buffer.from(firma), Buffer.from(esperada));
  }

  // Dos tamaños fijos: cada variante nueva gasta cuota. f_auto y q_auto eligen
  // el formato y la calidad según el navegador, que es lo que importa en 4G.
  urls({ publicId, version }: { publicId: string; version: bigint }) {
    const base = `https://res.cloudinary.com/${this.exigirCuenta().nube}/image/upload`;
    const url = (t: string) => `${base}/${t}/f_auto,q_auto/v${version}/${publicId}`;
    return { miniatura: url('c_fill,g_auto,h_360,w_640'), grande: url('c_limit,h_1200,w_1600') };
  }

  private exigirCuenta(): CuentaCloudinary {
    if (!this.cuenta) throw new Error('Falta CLOUDINARY_URL');
    return this.cuenta;
  }
}

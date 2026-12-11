import type { ConfigService } from '@nestjs/config';
import { Cloudinary, firmar, leerCuentaCloudinary } from './cloudinary';

const config = (url?: string) => ({ get: () => url }) as unknown as ConfigService;

describe('Cloudinary', () => {
  it('firma igual que el ejemplo de su documentación', () => {
    expect(firmar({ timestamp: 1315060510, public_id: 'sample_image' }, 'abcd')).toBe(
      'b4ad47fb4e25c7bf5f92a20089f9db59bc302313',
    );
  });

  it('lee CLOUDINARY_URL; vacía = deshabilitado', () => {
    expect(leerCuentaCloudinary(config('cloudinary://123:abC-_9@mi-nube'))).toEqual({
      clave: '123',
      secreto: 'abC-_9',
      nube: 'mi-nube',
    });
    expect(leerCuentaCloudinary(config(''))).toBeNull();
    expect(leerCuentaCloudinary(config(undefined))).toBeNull();
  });

  it('una CLOUDINARY_URL mal escrita no arranca y el error no muestra el secreto', () => {
    const leer = () => leerCuentaCloudinary(config('cloudinary://123:secretísimo'));
    expect(leer).toThrow(/CLOUDINARY_URL/);
    expect(leer).not.toThrow(/secretísimo/);
  });

  it('acepta solo la firma de esa imagen y esa versión, en SHA-1 o SHA-256', () => {
    const c = new Cloudinary(config('cloudinary://123:abcd@nube'));
    expect(c.respuestaValida('a/b', 7, firmar({ public_id: 'a/b', version: 7 }, 'abcd'))).toBe(true);
    expect(c.respuestaValida('a/b', 7, firmar({ public_id: 'a/b', version: 7 }, 'abcd', 'sha256'))).toBe(true);
    expect(c.respuestaValida('a/b', 8, firmar({ public_id: 'a/b', version: 7 }, 'abcd'))).toBe(false);
    expect(c.respuestaValida('a/b', 7, firmar({ public_id: 'a/b', version: 7 }, 'otro'))).toBe(false);
    expect(c.respuestaValida('a/b', 7, '')).toBe(false);
  });
});

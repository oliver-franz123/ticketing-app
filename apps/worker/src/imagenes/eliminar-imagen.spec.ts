import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ConfigService } from '@nestjs/config';
import { EliminarImagen } from './eliminar-imagen';

// Un Cloudinary de mentira: guarda lo que recibe y responde lo que pida el test.
describe('EliminarImagen', () => {
  let servidor: Server;
  let respuesta = { estado: 200, cuerpo: '{"result":"ok"}' };
  let recibido: { ruta?: string; datos?: URLSearchParams } = {};

  beforeAll(async () => {
    servidor = createServer((req, res) => {
      let cuerpo = '';
      req.on('data', (d) => (cuerpo += d));
      req.on('end', () => {
        recibido = { ruta: req.url, datos: new URLSearchParams(cuerpo) };
        res.writeHead(respuesta.estado).end(respuesta.cuerpo);
      });
    });
    await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
  });
  afterAll(() => servidor.close());

  const crear = (url = 'cloudinary://123:abcd@nube') => {
    const env: Record<string, string> = {
      CLOUDINARY_URL: url,
      CLOUDINARY_API_BASE: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
    };
    return new EliminarImagen({ get: (k: string) => env[k] } as unknown as ConfigService);
  };

  it('manda la petición firmada', async () => {
    respuesta = { estado: 200, cuerpo: '{"result":"ok"}' };
    await crear().ejecutar('yakache/eventos/e/i');
    expect(recibido.ruta).toBe('/v1_1/nube/image/destroy');
    const { signature, api_key, ...firmados } = Object.fromEntries(recibido.datos!);
    expect(api_key).toBe('123');
    const texto = Object.keys(firmados).sort().map((k) => `${k}=${firmados[k]}`).join('&');
    expect(signature).toBe(createHash('sha1').update(`${texto}abcd`).digest('hex'));
  });

  it('"not found" es éxito: repetir el borrado no falla', async () => {
    respuesta = { estado: 200, cuerpo: '{"result":"not found"}' };
    await expect(crear().ejecutar('x')).resolves.toBeUndefined();
  });

  it.each([
    ['401', { estado: 401, cuerpo: '{"error":{"message":"Invalid Signature"}}' }],
    ['500 sin JSON', { estado: 500, cuerpo: 'caído' }],
  ])('%s → lanza, para que el outbox reintente', async (_caso, r) => {
    respuesta = r;
    await expect(crear().ejecutar('x')).rejects.toThrow(/Cloudinary respondió/);
  });

  it('sin CLOUDINARY_URL → lanza y la fila queda pendiente', async () => {
    await expect(crear('').ejecutar('x')).rejects.toThrow(/CLOUDINARY_URL/);
  });
});

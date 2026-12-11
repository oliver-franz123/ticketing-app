import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Rol } from '@entradas/db';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { firmar } from '../src/catalogo/imagenes/cloudinary';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { crearFixtures, enDias, type Fixtures, SECRETO, tokenDe } from './fixtures-eventos';

// Sin red: el test hace de Cloudinary firmando la respuesta con el mismo secreto.
const SECRETO_NUBE = 'secreto-de-prueba';

const levantarApp = async (cloudinaryUrl: string) => {
  process.env.JWT_SECRET = SECRETO;
  process.env.CLOUDINARY_URL = cloudinaryUrl;
  const app = configurarApp((await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication());
  await app.init();
  return app;
};

describe('Imágenes del evento (ADR-0019)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let fx: Fixtures;
  const anterior = process.env.CLOUDINARY_URL;

  beforeAll(async () => {
    app = await levantarApp(`cloudinary://123456:${SECRETO_NUBE}@nube-prueba`);
    prisma = app.get(PrismaService);
    fx = await crearFixtures(prisma);
  });

  afterAll(async () => {
    await fx?.limpiar();
    await app.close();
    if (anterior === undefined) delete process.env.CLOUDINARY_URL;
    else process.env.CLOUDINARY_URL = anterior;
  });

  type Usuario = { id: string; rol: Rol } | null;
  const pedir = (metodo: 'get' | 'post' | 'put' | 'delete', ruta: string, usuario: Usuario, body?: object) => {
    const req = request(app.getHttpServer())[metodo](ruta);
    if (usuario) req.set('Authorization', `Bearer ${tokenDe(usuario)}`);
    return body ? req.send(body) : req;
  };

  const nuevoEvento = async (estado = 'BORRADOR') =>
    (
      await prisma.evento.create({
        data: {
          organizadorId: fx.usuarios.organizadorA.id,
          recintoId: fx.recintoA.id,
          titulo: 'Con fotos',
          descripcion: 'Dos horas de música',
          inicio: enDias(30),
          ventaInicio: enDias(-1),
          estado,
        },
      })
    ).id;

  const respuestaDe = (eventoId: string, imagenId: string, version = 1700000000) => ({
    imagenId,
    version,
    firma: firmar({ public_id: `yakache/eventos/${eventoId}/${imagenId}`, version }, SECRETO_NUBE),
  });
  const subir = (eventoId: string, imagenId: string = randomUUID()) =>
    pedir('post', `/eventos/${eventoId}/imagenes`, fx.usuarios.organizadorA, respuestaDe(eventoId, imagenId));

  it('I-01: sin token → 401; COMPRADOR y VALIDADOR → 403; organizador ajeno → el mismo 404 que un evento inexistente', async () => {
    const id = await nuevoEvento();
    const imagenId = randomUUID();
    const rutas = (e: string) =>
      [
        ['get', `/eventos/${e}/imagenes`],
        ['post', `/eventos/${e}/imagenes/permiso`],
        ['post', `/eventos/${e}/imagenes`, respuestaDe(e, imagenId)],
        ['put', `/eventos/${e}/imagenes/orden`, { ids: [] }],
        ['delete', `/eventos/${e}/imagenes/${imagenId}`],
      ] as const;
    for (const [metodo, ruta, body] of rutas(id)) {
      await pedir(metodo, ruta, null, body).expect(401);
      await pedir(metodo, ruta, fx.usuarios.comprador, body).expect(403);
      await pedir(metodo, ruta, fx.usuarios.validador, body).expect(403);
      const res = await pedir(metodo, ruta, fx.usuarios.organizadorB, body).expect(404);
      expect(res.body.message).toBe('Evento no encontrado');
    }
    for (const [metodo, ruta, body] of rutas(randomUUID())) {
      await pedir(metodo, ruta, fx.usuarios.organizadorA, body).expect(404);
    }
    expect(await prisma.eventoImagen.count({ where: { eventoId: id } })).toBe(0);
  });

  it('I-02: el permiso va firmado y no incluye el secreto', async () => {
    const id = await nuevoEvento();
    const res = await pedir('post', `/eventos/${id}/imagenes/permiso`, fx.usuarios.organizadorA).expect(200);
    const { signature, api_key, ...firmados } = res.body.campos;
    expect(res.body.url).toBe('https://api.cloudinary.com/v1_1/nube-prueba/image/upload');
    expect(api_key).toBe('123456');
    expect(firmados.public_id).toBe(`yakache/eventos/${id}/${res.body.imagenId}`);
    expect(signature).toBe(firmar(firmados, SECRETO_NUBE));
    expect(JSON.stringify(res.body)).not.toContain(SECRETO_NUBE);
  });

  it('I-03: registra una vez aunque se repita la petición', async () => {
    const id = await nuevoEvento();
    const imagenId = randomUUID();
    await subir(id, imagenId).expect(201);
    const res = await subir(id, imagenId).expect(201);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].miniatura).toContain(`/v1700000000/yakache/eventos/${id}/${imagenId}`);
  });

  it('I-04: firma falsa, de otra versión o de otro evento → 400 y no guarda nada', async () => {
    const [id, otro] = [await nuevoEvento(), await nuevoEvento()];
    const buena = respuestaDe(id, randomUUID());
    const registrar = (body: object) => pedir('post', `/eventos/${id}/imagenes`, fx.usuarios.organizadorA, body);
    await registrar({ ...buena, firma: 'a'.repeat(40) }).expect(400);
    await registrar({ ...buena, version: buena.version + 1 }).expect(400);
    await registrar(respuestaDe(otro, randomUUID())).expect(400);
    await registrar({ ...buena, firma: 'corta' }).expect(400);
    expect(await prisma.eventoImagen.count({ where: { eventoId: id } })).toBe(0);
  });

  it('I-05: 12 registros a la vez → exactamente 9 quedan y 3 reciben 409', async () => {
    const id = await nuevoEvento();
    const codigos = (await Promise.all(Array.from({ length: 12 }, () => subir(id)))).map((r) => r.status);
    expect(codigos.filter((c) => c === 201)).toHaveLength(9);
    expect(codigos.filter((c) => c === 409)).toHaveLength(3);
    const ordenes = (await prisma.eventoImagen.findMany({ where: { eventoId: id } })).map((i) => i.orden);
    expect(ordenes.sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    await pedir('post', `/eventos/${id}/imagenes/permiso`, fx.usuarios.organizadorA).expect(409);
  });

  it('I-06: ordenar cambia la portada; una lista incompleta o ajena → 409', async () => {
    const id = await nuevoEvento('PUBLICADO');
    const [a, b] = [randomUUID(), randomUUID()];
    await subir(id, a).expect(201);
    await subir(id, b).expect(201);
    const ordenar = (ids: string[]) =>
      pedir('put', `/eventos/${id}/imagenes/orden`, fx.usuarios.organizadorA, { ids });
    const res = await ordenar([b, a]).expect(200);
    expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([b, a]);

    const lista = await pedir('get', `/eventos?ciudad=${fx.ciudadA.slug}`, null).expect(200);
    expect(lista.body.items.find((e: { id: string }) => e.id === id).portada).toContain(b);

    await ordenar([a]).expect(409);
    await ordenar([a, randomUUID()]).expect(409);
  });

  it('I-07: borrar quita la referencia y encola el borrado en el outbox; repetir → 404 sin encolar otra vez', async () => {
    const id = await nuevoEvento();
    const imagenId = randomUUID();
    await subir(id, imagenId).expect(201);
    const borrar = () => pedir('delete', `/eventos/${id}/imagenes/${imagenId}`, fx.usuarios.organizadorA);
    await borrar().expect(204);
    await borrar().expect(404);
    const filas = await prisma.$queryRaw<{ tipo: string }[]>`
      SELECT tipo FROM outbox WHERE payload->>'publicId' = ${`yakache/eventos/${id}/${imagenId}`}`;
    expect(filas).toEqual([{ tipo: 'IMAGEN_ELIMINADA' }]);
  });

  it('I-08: GET /eventos/:id es público y trae descripción e imágenes; un BORRADOR da 404', async () => {
    const id = await nuevoEvento('PUBLICADO');
    await subir(id).expect(201);
    const res = await pedir('get', `/eventos/${id}`, null).expect(200);
    expect(res.body).toMatchObject({
      id,
      descripcion: 'Dos horas de música',
      recinto: { nombre: 'Coliseo A', direccion: 'Av. de prueba' },
      zonas: [],
    });
    expect(Object.keys(res.body.imagenes[0]).sort()).toEqual(['grande', 'id', 'miniatura']);
    expect(res.body).not.toHaveProperty('organizadorId');
    await pedir('get', `/eventos/${await nuevoEvento()}`, null).expect(404);
  });

  it('I-09: registrar una imagen no espera a una venta en curso del mismo evento', async () => {
    const id = await nuevoEvento('PUBLICADO');
    await prisma.$transaction(async (tx) => {
      // El lock que toma la FK al insertar una orden.
      await tx.$queryRaw`SELECT id FROM eventos WHERE id = ${id}::uuid FOR KEY SHARE`;
      await subir(id).timeout(3000).expect(201);
    });
  });

  it('I-10: sin CLOUDINARY_URL la API funciona, pedir permiso da 503 y no hay portada', async () => {
    const id = await nuevoEvento('PUBLICADO');
    await subir(id).expect(201);
    const sinNube = await levantarApp('');
    try {
      const servidor = sinNube.getHttpServer();
      await request(servidor)
        .post(`/eventos/${id}/imagenes/permiso`)
        .set('Authorization', `Bearer ${tokenDe(fx.usuarios.organizadorA)}`)
        .expect(503);
      expect((await request(servidor).get(`/eventos/${id}`).expect(200)).body.imagenes).toEqual([]);
    } finally {
      await sinNube.close();
    }
  });
});

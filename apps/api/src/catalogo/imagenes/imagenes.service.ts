import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { type Prisma, Rol } from '@entradas/db';
import type { UsuarioAutenticado } from '../../auth/tipos';
import { registrarEnOutbox } from '../../outbox/registrar';
import { PrismaService } from '../../prisma/prisma.service';
import type { RegistrarImagenDto } from '../dto/imagenes.dto';
import { MAX_IMAGENES } from '../limites';
import { Cloudinary } from './cloudinary';

// Imágenes del evento (ADR-0019). El archivo nunca pasa por la API: el navegador
// lo sube a Cloudinary con un permiso firmado y aquí solo se guarda la referencia.
// La primera por `orden` es la portada. No son parte del mapa congelado: se
// pueden cambiar después de publicar.
@Injectable()
export class ImagenesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: Cloudinary,
  ) {}

  async listar(usuario: UsuarioAutenticado, eventoId: string) {
    const evento = await this.prisma.evento.findFirst({
      where: { id: eventoId, ...this.soloSuyos(usuario) },
      select: { titulo: true, imagenes: { orderBy: { orden: 'asc' } } },
    });
    if (!evento) throw new NotFoundException('Evento no encontrado');
    return { titulo: evento.titulo, maximo: MAX_IMAGENES, items: this.publicas(evento.imagenes) };
  }

  async permisoDeSubida(usuario: UsuarioAutenticado, eventoId: string) {
    if (!this.cloudinary.habilitado) {
      throw new ServiceUnavailableException('La subida de imágenes no está configurada en este servidor');
    }
    const { items } = await this.listar(usuario, eventoId);
    if (items.length >= MAX_IMAGENES) throw this.limite();
    const imagenId = randomUUID();
    return { imagenId, ...this.cloudinary.permisoDeSubida(publicIdDe(eventoId, imagenId)) };
  }

  // Idempotente: si la red corta la respuesta y el navegador repite, es la misma
  // imagen. El public_id se arma aquí con el evento de la URL, así una firma
  // válida de otro evento no sirve.
  async registrar(usuario: UsuarioAutenticado, eventoId: string, { imagenId, version, firma }: RegistrarImagenDto) {
    const publicId = publicIdDe(eventoId, imagenId);
    if (!this.cloudinary.habilitado || !this.cloudinary.respuestaValida(publicId, version, firma)) {
      throw new BadRequestException('Firma inválida');
    }
    await this.prisma.$transaction(async (tx) => {
      await this.bloquearEvento(tx, usuario, eventoId);
      const actuales = await tx.eventoImagen.findMany({ where: { eventoId }, select: { id: true, orden: true } });
      if (actuales.some((i) => i.id === imagenId)) return;
      if (actuales.length >= MAX_IMAGENES) throw this.limite();
      const orden = Math.max(0, ...actuales.map((i) => i.orden)) + 1;
      await tx.eventoImagen.create({ data: { id: imagenId, eventoId, publicId, version: BigInt(version), orden } });
    });
    return this.listar(usuario, eventoId);
  }

  // Recibe la lista completa. Si no coincide con la guardada (otra pestaña subió
  // o borró una), 409: la web recarga en vez de perder cambios.
  async ordenar(usuario: UsuarioAutenticado, eventoId: string, ids: string[]) {
    await this.prisma.$transaction(async (tx) => {
      await this.bloquearEvento(tx, usuario, eventoId);
      const actuales = await tx.eventoImagen.findMany({ where: { eventoId }, select: { id: true } });
      if (actuales.length !== ids.length || !actuales.every((i) => ids.includes(i.id))) {
        throw new ConflictException('Las imágenes cambiaron mientras las ordenabas. Vuelve a cargar la página');
      }
      for (const [i, id] of ids.entries()) await tx.eventoImagen.update({ where: { id }, data: { orden: i + 1 } });
    });
    return this.listar(usuario, eventoId);
  }

  // Borra la referencia y encola el borrado en Cloudinary en la MISMA transacción
  // (ADR-0005): si Cloudinary está caído, el Worker reintenta.
  async eliminar(usuario: UsuarioAutenticado, eventoId: string, imagenId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.bloquearEvento(tx, usuario, eventoId);
      const imagen = await tx.eventoImagen.findFirst({ where: { id: imagenId, eventoId }, select: { publicId: true } });
      if (!imagen) throw new NotFoundException('Imagen no encontrada');
      await tx.eventoImagen.delete({ where: { id: imagenId } });
      await registrarEnOutbox(tx, 'IMAGEN_ELIMINADA', { publicId: imagen.publicId });
    });
  }

  // Sin cuenta configurada no se pueden armar las URL: la web usa su respaldo.
  publicas(imagenes: { id: string; publicId: string; version: bigint }[]) {
    if (!this.cloudinary.habilitado) return [];
    return imagenes.map((i) => ({ id: i.id, ...this.cloudinary.urls(i) }));
  }

  // Serializa los cambios de imágenes de UN evento: sin esto, dos subidas a la
  // vez leen 8 y quedan 10. FOR NO KEY UPDATE y no FOR UPDATE: crear una orden
  // toma FOR KEY SHARE sobre el evento (por la FK), y con FOR UPDATE subir una
  // foto frenaría la venta. Evento ajeno = el mismo 404 que uno inexistente.
  private async bloquearEvento(tx: Prisma.TransactionClient, usuario: UsuarioAutenticado, eventoId: string) {
    const [evento] = await tx.$queryRaw<{ organizador_id: string }[]>`
      SELECT organizador_id FROM eventos WHERE id = ${eventoId}::uuid FOR NO KEY UPDATE`;
    if (!evento || (usuario.rol !== Rol.ADMIN && evento.organizador_id !== usuario.id)) {
      throw new NotFoundException('Evento no encontrado');
    }
  }

  private soloSuyos(usuario: UsuarioAutenticado) {
    return usuario.rol === Rol.ADMIN ? {} : { organizadorId: usuario.id };
  }

  private limite() {
    return new ConflictException(`El evento no puede tener más de ${MAX_IMAGENES} imágenes`);
  }
}

// Minúsculas: un UUID en mayúsculas en la URL tiene que dar la misma ruta.
const publicIdDe = (eventoId: string, imagenId: string) => `yakache/eventos/${eventoId}/${imagenId}`.toLowerCase();

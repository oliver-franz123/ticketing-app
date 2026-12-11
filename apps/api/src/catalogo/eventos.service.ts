import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Rol } from '@entradas/db';
import type { UsuarioAutenticado } from '../auth/tipos';
import { InventarioService } from '../inventario/inventario.service';
import { registrarEnOutbox } from '../outbox/registrar';
import { PrismaService } from '../prisma/prisma.service';
import { aNumero } from './a-numero';
import type { CrearEventoDto } from './dto/crear-evento.dto';
import type { ListarEventosQuery } from './dto/listar-eventos.query';
import type { PaginacionQuery } from './dto/paginacion.query';
import { EstadoEvento, ESTADOS_PUBLICOS } from './estados-evento';
import { ImagenesService } from './imagenes/imagenes.service';
import { resolverOrganizador } from './resolver-organizador';

// Un evento no tiene hora de fin: hasta 12 h después del inicio se sigue validando en la puerta.
const MARGEN_EN_CURSO_MS = 12 * 60 * 60 * 1000;

@Injectable()
export class EventosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventario: InventarioService,
    private readonly imagenes: ImagenesService,
  ) {}

  // Evento + zonas + grillas en UNA transacción: si la grilla falla, no queda
  // un evento sin asientos (ni asientos sin evento).
  async crear(usuario: UsuarioAutenticado, datos: CrearEventoDto) {
    // Antes de abrir la transacción: el 403 no necesita la BD.
    const { organizadorId, verificarRol } = resolverOrganizador(usuario, datos.organizadorId);

    return this.prisma.$transaction(async (tx) => {
      // id es la PK (único total): findUnique es correcto aquí (ADR-0016).
      if (!(await tx.recinto.findUnique({ where: { id: datos.recintoId }, select: { id: true } }))) {
        throw new BadRequestException('El recinto no existe');
      }
      if (verificarRol) {
        const dueno = await tx.usuario.findUnique({ where: { id: organizadorId }, select: { rol: true } });
        if (dueno?.rol !== Rol.ORGANIZADOR) {
          throw new BadRequestException('El organizador no existe o no tiene el rol ORGANIZADOR');
        }
      }

      const evento = await tx.evento.create({
        data: {
          organizadorId,
          recintoId: datos.recintoId,
          titulo: datos.titulo,
          descripcion: datos.descripcion || null,
          inicio: new Date(datos.inicio),
          ventaInicio: new Date(datos.ventaInicio),
          estado: EstadoEvento.BORRADOR,
        },
      });
      const zonas = [];
      let totalAsientos = 0;
      let primeraFila = 1;
      for (const z of datos.zonas) {
        const zona = await tx.zona.create({
          data: { eventoId: evento.id, nombre: z.nombre, precioCentavos: BigInt(z.precioCentavos) },
        });
        totalAsientos += await this.inventario.generarGrilla(tx, {
          eventoId: evento.id,
          zonaId: zona.id,
          filas: z.filas,
          columnas: z.columnas,
          primeraFila,
        });
        primeraFila += z.filas;
        zonas.push({ id: zona.id, nombre: zona.nombre, precioCentavos: aNumero(zona.precioCentavos), moneda: zona.moneda });
      }

      return {
        id: evento.id,
        titulo: evento.titulo,
        estado: evento.estado,
        inicio: evento.inicio,
        ventaInicio: evento.ventaInicio,
        organizadorId: evento.organizadorId,
        recintoId: evento.recintoId,
        zonas,
        totalAsientos,
      };
    });
  }

  // RF-23. CAS sin leer antes: dos PATCH a la vez no pueden publicar los dos.
  // El dueño va en el WHERE, así que un ORGANIZADOR ajeno ve el mismo 404 que
  // un id inexistente (no se revela que el borrador existe).
  async publicar(usuario: UsuarioAutenticado, id: string) {
    const { count } = await this.prisma.evento.updateMany({
      where: {
        id,
        estado: EstadoEvento.BORRADOR,
        ...(usuario.rol !== Rol.ADMIN && { organizadorId: usuario.id }),
      },
      data: { estado: EstadoEvento.PUBLICADO },
    });
    if (count === 1) return { id, estado: EstadoEvento.PUBLICADO };

    // id es la PK (único total): findUnique es correcto aquí (ADR-0016).
    const evento = await this.prisma.evento.findUnique({ where: { id }, select: { organizadorId: true } });
    if (!evento || (usuario.rol !== Rol.ADMIN && evento.organizadorId !== usuario.id)) {
      throw new NotFoundException('Evento no encontrado');
    }
    throw new ConflictException('El evento ya no está en BORRADOR');
  }

  // RF-26 (ADR-0020). Las órdenes pendientes pasan a CANCELADA en la misma
  // transacción; las pagadas no se tocan (el reembolso es manual). Los asientos
  // reservados no hace falta liberarlos: el evento ya no se vende.
  async cancelar(usuario: UsuarioAutenticado, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const evento = await this.bloquear(tx, usuario, id);
      if (evento.estado !== EstadoEvento.PUBLICADO) {
        throw new ConflictException('Solo se puede cancelar un evento publicado');
      }
      if (evento.empezo) throw new ConflictException('El evento ya empezó: no se puede cancelar');
      await tx.evento.update({ where: { id }, data: { estado: EstadoEvento.CANCELADO } });
      await tx.orden.updateMany({ where: { eventoId: id, estado: 'PENDIENTE_PAGO' }, data: { estado: 'CANCELADA' } });
    });
    return { id, estado: EstadoEvento.CANCELADO };
  }

  // RF-27 (ADR-0020). Con una sola orden, aunque esté vencida, no se borra nada.
  // Las FK son RESTRICT: si algo se escapara, la base lo rechaza. Las fotos se
  // borran de Cloudinary por el outbox (ADR-0019).
  async eliminar(usuario: UsuarioAutenticado, id: string) {
    await this.prisma.$transaction(
      async (tx) => {
        await this.bloquear(tx, usuario, id);
        if (await tx.orden.findFirst({ where: { eventoId: id }, select: { id: true } })) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            codigo: 'EVENTO_CON_ORDENES',
            message: 'El evento tiene compras o reservas: no se puede eliminar',
          });
        }
        const imagenes = await tx.eventoImagen.findMany({ where: { eventoId: id }, select: { publicId: true } });
        for (const { publicId } of imagenes) await registrarEnOutbox(tx, 'IMAGEN_ELIMINADA', { publicId });
        await tx.eventoImagen.deleteMany({ where: { eventoId: id } });
        await tx.eventoValidador.deleteMany({ where: { eventoId: id } });
        await this.inventario.eliminarGrilla(tx, id);
        await tx.zona.deleteMany({ where: { eventoId: id } });
        await tx.evento.delete({ where: { id } });
      },
      // Hasta 15.000 asientos.
      { timeout: 15_000 },
    );
  }

  // FOR UPDATE y no FOR NO KEY UPDATE: tiene que chocar con el FOR KEY SHARE de
  // POST /ordenes. Así espera a las reservas en curso (y las ve al seguir), y las
  // que llegan después esperan y leen el estado nuevo. Ajeno = 404, como publicar.
  private async bloquear(tx: Prisma.TransactionClient, usuario: UsuarioAutenticado, id: string) {
    const [evento] = await tx.$queryRaw<{ organizador_id: string; estado: string; empezo: boolean }[]>`
      SELECT organizador_id, estado, inicio <= now() AS empezo FROM eventos WHERE id = ${id}::uuid FOR UPDATE`;
    if (!evento || (usuario.rol !== Rol.ADMIN && evento.organizador_id !== usuario.id)) {
      throw new NotFoundException('Evento no encontrado');
    }
    return evento;
  }

  // RF-10: por ciudad (slug) y estado, por fecha. Usa los índices eventos(estado, inicio)
  // y recintos(ciudad_id). Desempate por id para que la paginación sea estable.
  // Los PUBLICADOS que ya empezaron no salen: no se pueden comprar (RN-09).
  async listar({ ciudad, estado, enCurso, pagina, porPagina }: ListarEventosQuery) {
    const desde = new Date(Date.now() - (enCurso === 'true' ? MARGEN_EN_CURSO_MS : 0));
    const where = {
      estado,
      recinto: { ciudad: { slug: ciudad } },
      ...(estado === EstadoEvento.PUBLICADO && { inicio: { gt: desde } }),
    };
    const [eventos, total] = await this.prisma.$transaction([
      this.prisma.evento.findMany({
        where,
        orderBy: [{ inicio: 'asc' }, { id: 'asc' }],
        skip: (pagina - 1) * porPagina,
        take: porPagina,
        select: {
          id: true,
          titulo: true,
          inicio: true,
          ventaInicio: true,
          estado: true,
          recinto: { select: { id: true, nombre: true, ciudad: { select: { slug: true, nombre: true } } } },
          imagenes: { orderBy: { orden: 'asc' }, take: 1 },
        },
      }),
      this.prisma.evento.count({ where }),
    ]);

    const items = eventos.map(({ recinto: { ciudad: c, ...recinto }, imagenes, ...evento }) => ({
      ...evento,
      recinto,
      ciudad: c,
      portada: this.portada(imagenes),
    }));
    return { items, pagina, porPagina, total };
  }

  // Panel del organizador: sus eventos en cualquier estado, con el resumen de
  // ventas (RF-24). El ADMIN ve los de todos, igual que puede publicarlos.
  async listarMios(usuario: UsuarioAutenticado, { pagina, porPagina }: PaginacionQuery) {
    const where = usuario.rol === Rol.ADMIN ? {} : { organizadorId: usuario.id };
    const [eventos, total] = await this.prisma.$transaction([
      this.prisma.evento.findMany({
        where,
        // Por estado, en orden alfabético: los BORRADOR quedan primero, que son
        // los que esperan una acción. Los que ya pasaron, al final de su grupo.
        orderBy: [{ estado: 'asc' }, { inicio: 'desc' }, { id: 'asc' }],
        skip: (pagina - 1) * porPagina,
        take: porPagina,
        select: {
          id: true,
          titulo: true,
          inicio: true,
          ventaInicio: true,
          estado: true,
          recinto: { select: { id: true, nombre: true, ciudad: { select: { slug: true, nombre: true } } } },
          imagenes: { orderBy: { orden: 'asc' }, take: 1 },
          ordenes: { select: { id: true }, take: 1 },
        },
      }),
      this.prisma.evento.count({ where }),
    ]);

    const resumenes = await this.inventario.resumenVentas(eventos.map((e) => e.id));
    const porEvento = new Map(resumenes.map(({ eventoId, recaudacionCentavos, ...r }) => [
      eventoId,
      { ...r, recaudacionCentavos: aNumero(recaudacionCentavos) },
    ]));
    const items = eventos.map(({ recinto: { ciudad, ...recinto }, imagenes, ordenes, ...evento }) => ({
      ...evento,
      recinto,
      ciudad,
      portada: this.portada(imagenes),
      // Con órdenes (aunque sean vencidas) no se puede eliminar.
      tieneOrdenes: ordenes.length > 0,
      ventas: porEvento.get(evento.id) ?? { total: 0, vendidos: 0, reservados: 0, libres: 0, recaudacionCentavos: 0 },
    }));
    return { items, pagina, porPagina, total };
  }

  // RF-11: todo lo que se ve antes de elegir asientos. Un BORRADOR da el mismo
  // 404 que un id inexistente, igual que el mapa.
  async detalle(id: string) {
    const evento = await this.prisma.evento.findFirst({
      where: { id, estado: { in: [...ESTADOS_PUBLICOS] } },
      select: {
        id: true,
        titulo: true,
        descripcion: true,
        inicio: true,
        ventaInicio: true,
        estado: true,
        recinto: {
          select: { id: true, nombre: true, direccion: true, ciudad: { select: { slug: true, nombre: true } } },
        },
        zonas: { select: { id: true, nombre: true, precioCentavos: true, moneda: true }, orderBy: { precioCentavos: 'desc' } },
        imagenes: { orderBy: { orden: 'asc' } },
      },
    });
    if (!evento) throw new NotFoundException('Evento no encontrado');
    const { recinto: { ciudad, ...recinto }, zonas, imagenes, ...datos } = evento;
    return {
      ...datos,
      recinto,
      ciudad,
      zonas: zonas.map((z) => ({ ...z, precioCentavos: aNumero(z.precioCentavos) })),
      imagenes: this.imagenes.publicas(imagenes),
    };
  }

  private portada(imagenes: { id: string; publicId: string; version: bigint }[]): string | null {
    return this.imagenes.publicas(imagenes)[0]?.miniatura ?? null;
  }

  // Mapa público. Un BORRADOR da el mismo 404 que un id inexistente: no se
  // revela que el borrador existe. REPEATABLE READ: la versión y los asientos
  // salen de la misma foto de la BD (el resync por versión depende de eso).
  mapa(eventoId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        // id es la PK (único total): findUnique es correcto aquí (ADR-0016).
        const evento = await tx.evento.findUnique({
          where: { id: eventoId },
          select: {
            estado: true,
            mapaVersion: true,
            zonas: { select: { id: true, nombre: true, precioCentavos: true, moneda: true }, orderBy: { nombre: 'asc' } },
          },
        });
        if (!evento || !(ESTADOS_PUBLICOS as readonly string[]).includes(evento.estado)) {
          throw new NotFoundException('Evento no encontrado');
        }

        return {
          eventoId,
          version: aNumero(evento.mapaVersion),
          zonas: evento.zonas.map((z) => ({ ...z, precioCentavos: aNumero(z.precioCentavos) })),
          asientos: await this.inventario.snapshotMapa(eventoId, tx),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}

import { BadRequestException, Body, ConflictException, Controller, Get, Header, Post, Query } from '@nestjs/common';
import { Rol } from '@entradas/db';
import { Publico, Roles } from '../auth/decoradores';
import { PrismaService } from '../prisma/prisma.service';
import { CrearRecintoDto } from './dto/crear-recinto.dto';
import { ListarRecintosQuery } from './dto/listar-recintos.query';

const SELECCION = {
  id: true,
  nombre: true,
  direccion: true,
  ciudad: { select: { slug: true, nombre: true } },
} as const;

// Los recintos son compartidos: no tienen dueño y cualquier organizador los usa.
// Por eso se pueden crear pero no editar (cambiaría los eventos de otros).
@Controller('recintos')
export class RecintosController {
  constructor(private readonly prisma: PrismaService) {}

  // Público como el catálogo: nombre y dirección no son datos personales.
  @Publico()
  @Get()
  @Header('Cache-Control', 'public, max-age=30')
  async listar(@Query() { ciudad }: ListarRecintosQuery) {
    const recintos = await this.prisma.recinto.findMany({
      where: { ciudad: { slug: ciudad } },
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
      select: SELECCION,
    });
    return { items: recintos };
  }

  // RF-20. La búsqueda previa solo evita el duplicado por descuido: no hay UNIQUE,
  // y dos altas simultáneas del mismo recinto serían una molestia, no un error.
  @Roles(Rol.ORGANIZADOR, Rol.ADMIN)
  @Post()
  async crear(@Body() { nombre, direccion, ciudad: slug }: CrearRecintoDto) {
    // slug es @unique total (no parcial): findUnique es correcto aquí (ADR-0016).
    const ciudad = await this.prisma.ciudad.findUnique({ where: { slug }, select: { id: true } });
    if (!ciudad) throw new BadRequestException('La ciudad no existe');
    const repetido = await this.prisma.recinto.findFirst({
      where: { ciudadId: ciudad.id, nombre: { equals: nombre, mode: 'insensitive' } },
      select: { id: true },
    });
    if (repetido) throw new ConflictException('Ya existe un recinto con ese nombre en esa ciudad');
    return this.prisma.recinto.create({ data: { ciudadId: ciudad.id, nombre, direccion }, select: SELECCION });
  }
}

import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Rol } from '@entradas/db';
import { Publico, Roles, UsuarioActual } from '../auth/decoradores';
import type { UsuarioAutenticado } from '../auth/tipos';
import { CrearEventoDto } from './dto/crear-evento.dto';
import { ListarEventosQuery } from './dto/listar-eventos.query';
import { PaginacionQuery } from './dto/paginacion.query';
import { EventosService } from './eventos.service';

@Controller('eventos')
export class EventosController {
  constructor(private readonly eventos: EventosService) {}

  // Un ORGANIZADOR solo crea a su nombre; el ADMIN puede indicar otro organizador.
  @Roles(Rol.ORGANIZADOR, Rol.ADMIN)
  @Post()
  crear(@UsuarioActual() usuario: UsuarioAutenticado, @Body() datos: CrearEventoDto) {
    return this.eventos.crear(usuario, datos);
  }

  // Catálogo público (doc 05): caché HTTP de 30 s.
  @Publico()
  @Get()
  @Header('Cache-Control', 'public, max-age=30')
  listar(@Query() query: ListarEventosQuery) {
    return this.eventos.listar(query);
  }

  // Panel del organizador: incluye BORRADOR y ventas, así que no es público ni
  // se cachea. Un ORGANIZADOR ve lo suyo; el ADMIN, todo.
  @Roles(Rol.ORGANIZADOR, Rol.ADMIN)
  @Get('mios')
  listarMios(@UsuarioActual() usuario: UsuarioAutenticado, @Query() query: PaginacionQuery) {
    return this.eventos.listarMios(usuario, query);
  }

  // BORRADOR → PUBLICADO, sin vuelta atrás: congela el mapa. Un ORGANIZADOR
  // solo publica lo suyo; el ADMIN, cualquiera.
  @Roles(Rol.ORGANIZADOR, Rol.ADMIN)
  @Patch(':id/publicar')
  publicar(@UsuarioActual() usuario: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string) {
    return this.eventos.publicar(usuario, id);
  }

  // PUBLICADO → CANCELADO, sin vuelta atrás (ADR-0020). Mismos permisos que publicar.
  @Roles(Rol.ORGANIZADOR, Rol.ADMIN)
  @Patch(':id/cancelar')
  cancelar(@UsuarioActual() usuario: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string) {
    return this.eventos.cancelar(usuario, id);
  }

  // Solo si nunca tuvo órdenes: con historial de compras se cancela, no se borra.
  @Roles(Rol.ORGANIZADOR, Rol.ADMIN)
  @Delete(':id')
  @HttpCode(204)
  eliminar(@UsuarioActual() usuario: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string) {
    return this.eventos.eliminar(usuario, id);
  }

  // Detalle (RF-11). Va después de 'mios' para que no lo tape.
  @Publico()
  @Get(':id')
  detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.eventos.detalle(id);
  }

  // Snapshot del mapa (doc 05). Sin tiempo real todavía: llega con el WebSocket.
  @Publico()
  @Get(':id/asientos')
  mapa(@Param('id', ParseUUIDPipe) id: string) {
    return this.eventos.mapa(id);
  }
}

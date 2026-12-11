import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { Rol } from '@entradas/db';
import { Roles, UsuarioActual } from '../../auth/decoradores';
import type { UsuarioAutenticado } from '../../auth/tipos';
import { OrdenarImagenesDto, RegistrarImagenDto } from '../dto/imagenes.dto';
import { ImagenesService } from './imagenes.service';

// Gestión desde el panel: un ORGANIZADOR solo toca lo suyo; el ADMIN, todo. El
// público ve las imágenes en GET /eventos y GET /eventos/:id.
@Roles(Rol.ORGANIZADOR, Rol.ADMIN)
@Controller('eventos/:id/imagenes')
export class ImagenesController {
  constructor(private readonly imagenes: ImagenesService) {}

  @Get()
  listar(@UsuarioActual() usuario: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string) {
    return this.imagenes.listar(usuario, id);
  }

  @Post('permiso')
  @HttpCode(200)
  permiso(@UsuarioActual() usuario: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string) {
    return this.imagenes.permisoDeSubida(usuario, id);
  }

  @Post()
  registrar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() datos: RegistrarImagenDto,
  ) {
    return this.imagenes.registrar(usuario, id, datos);
  }

  @Put('orden')
  ordenar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { ids }: OrdenarImagenesDto,
  ) {
    return this.imagenes.ordenar(usuario, id, ids);
  }

  @Delete(':imagenId')
  @HttpCode(204)
  eliminar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imagenId', ParseUUIDPipe) imagenId: string,
  ) {
    return this.imagenes.eliminar(usuario, id, imagenId);
  }
}

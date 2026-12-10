import { Controller, HttpCode, Post } from '@nestjs/common';
import { Rol } from '@entradas/db';
import { AuthService } from './auth.service';
import { Roles, UsuarioActual } from './decoradores';
import type { UsuarioAutenticado } from './tipos';

// Aparte de AuthController, que es @Publico() entero: este endpoint exige sesión.
@Controller('auth/organizador')
export class OrganizadorController {
  constructor(private readonly auth: AuthService) {}

  // ORGANIZADOR también: quien ya activó la cuenta en otra pestaña recibe su token.
  @Roles(Rol.COMPRADOR, Rol.ORGANIZADOR)
  @Post()
  @HttpCode(200)
  activar(@UsuarioActual() usuario: UsuarioAutenticado) {
    return this.auth.activarOrganizador(usuario);
  }
}

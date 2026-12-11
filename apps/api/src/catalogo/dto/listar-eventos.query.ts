import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { EstadoEvento, ESTADOS_PUBLICOS } from '../estados-evento';
import { PaginacionQuery } from './paginacion.query';

export class ListarEventosQuery extends PaginacionQuery {
  // RF-10: Cochabamba por defecto. Es el slug de ciudades, nunca texto libre (doc 09 §3).
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @MaxLength(80)
  ciudad: string = 'cochabamba';

  // BORRADOR no está en la lista: el público nunca ve borradores (400).
  @IsOptional()
  @IsIn(ESTADOS_PUBLICOS, { message: `estado debe ser uno de: ${ESTADOS_PUBLICOS.join(', ')}` })
  estado: (typeof ESTADOS_PUBLICOS)[number] = EstadoEvento.PUBLICADO;

  // Para la puerta: agrega los PUBLICADOS que empezaron hace poco. Sin esto, el
  // listado solo trae lo que todavía se puede comprar (RN-09).
  @IsOptional()
  @IsIn(['true', 'false'])
  enCurso: 'true' | 'false' = 'false';
}

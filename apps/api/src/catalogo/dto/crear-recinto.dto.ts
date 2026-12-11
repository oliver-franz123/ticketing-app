import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CrearRecintoDto {
  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'El nombre del recinto es obligatorio' })
  @MaxLength(120)
  nombre!: string;

  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'La dirección es obligatoria' })
  @MaxLength(200)
  direccion!: string;

  // Slug de ciudades, el mismo que usan los filtros.
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @IsNotEmpty({ message: 'La ciudad es obligatoria' })
  @MaxLength(80)
  ciudad!: string;
}

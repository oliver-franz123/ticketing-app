import { ArrayMaxSize, ArrayUnique, IsArray, IsInt, IsString, IsUUID, Matches, Max, Min } from 'class-validator';
import { MAX_IMAGENES } from '../limites';

// Lo que Cloudinary le respondió al navegador.
export class RegistrarImagenDto {
  @IsUUID()
  imagenId!: string;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  version!: number;

  // SHA-1 o SHA-256 en hexadecimal.
  @IsString()
  @Matches(/^([0-9a-f]{40}|[0-9a-f]{64})$/, { message: 'Firma inválida' })
  firma!: string;
}

export class OrdenarImagenesDto {
  @IsArray()
  @ArrayMaxSize(MAX_IMAGENES)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

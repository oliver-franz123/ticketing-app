import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { EventosController } from './eventos.controller';
import { EventosService } from './eventos.service';
import { Cloudinary } from './imagenes/cloudinary';
import { ImagenesController } from './imagenes/imagenes.controller';
import { ImagenesService } from './imagenes/imagenes.service';
import { RecintosController } from './recintos.controller';

// Dueño de departamentos, ciudades, recintos, eventos y zonas (doc 03 §4).
// Los asientos los escribe Inventario, con la transacción que le pasa Catálogo.
@Module({
  imports: [InventarioModule],
  controllers: [EventosController, RecintosController, ImagenesController],
  providers: [EventosService, ImagenesService, Cloudinary],
})
export class CatalogoModule {}

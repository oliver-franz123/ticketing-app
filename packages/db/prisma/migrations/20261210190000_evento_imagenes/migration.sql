-- AlterTable
ALTER TABLE "eventos" ADD COLUMN     "descripcion" TEXT;

-- CreateTable
CREATE TABLE "evento_imagenes" (
    "id" UUID NOT NULL,
    "evento_id" UUID NOT NULL,
    "public_id" TEXT NOT NULL,
    "version" BIGINT NOT NULL,
    "orden" INTEGER NOT NULL,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evento_imagenes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "evento_imagenes_evento_id_orden_idx" ON "evento_imagenes"("evento_id", "orden");

-- AddForeignKey
ALTER TABLE "evento_imagenes" ADD CONSTRAINT "evento_imagenes_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "eventos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- SQL manual (Prisma no lo expresa): el outbox también encola el borrado de
-- imágenes en Cloudinary (ADR-0019).
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_tipo_chk";
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_tipo_chk"
    CHECK ("tipo" IN ('ENTRADAS_EMITIDAS', 'REEMBOLSO_REQUERIDO', 'IMAGEN_ELIMINADA'));

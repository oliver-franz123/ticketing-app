# ADR-0019 — Imágenes de eventos en Cloudinary, con subida directa firmada

- **Estado:** Aceptado · **Fecha:** 2026-12-10
- **Amplía a:** [ADR-0005](0005-outbox-transaccional.md) y [ADR-0017](0017-worker-consume-outbox-sin-bullmq.md) (un tipo nuevo de mensaje en el outbox)

## Contexto
Los eventos no tenían imágenes: la web elegía una foto de muestra según el título. El organizador necesita una portada y fotos que muestren cómo será el evento. Restricciones: solo planes gratuitos, sin dominio propio y compradores con datos móviles.

## Opciones consideradas (planes gratuitos consultados el 10/12/2026)
1. **Cloudinary:** 25 créditos al mes sin tarjeta (1 crédito = 1 GB guardado, 1 GB entregado o 1.000 transformaciones). Adapta tamaño y formato.
2. **Cloudflare R2:** 10 GB y tráfico sin costo, pero la URL `r2.dev` es solo para desarrollo y tiene límite de velocidad: en producción pide dominio propio. Cobra si se pasa del cupo.
3. **Supabase Storage:** 1 GB y 5 + 5 GB de tráfico. Sin transformaciones en el plan gratis, y el proyecto se pausa tras 1 semana sin uso.
4. **Guardarlas en Postgres o en el disco de la API:** el disco no se comparte entre instancias y la base pagaría el tráfico de imágenes.

## Decisión
**Opción 1.** Lo decisivo es que entrega cada foto en el tamaño y formato justos, que no pide tarjeta y que no necesita dominio.

**Subida directa firmada.** El archivo nunca pasa por la API:
1. `POST /eventos/:id/imagenes/permiso`: la API comprueba que el evento sea del organizador y firma los parámetros (ruta, formatos JPG/PNG/WebP y tamaño máximo en píxeles). La firma vence en 1 hora.
2. El navegador sube el archivo a Cloudinary.
3. `POST /eventos/:id/imagenes`: la API verifica la **firma de la respuesta de Cloudinary** y guarda la referencia. El navegador solo hace de mensajero: sin esa firma no se le cree que la subida ocurrió.

**La primera imagen es la portada.** Solo hay una columna `orden`, sin un tipo PORTADA/GALERIA: no puede haber cero ni dos portadas.

**Máximo 9 por evento.** Se cuentan con la fila del evento bloqueada `FOR NO KEY UPDATE`. No es `FOR UPDATE` porque crear una orden toma `FOR KEY SHARE` sobre el evento (por la clave foránea): subir una foto frenaría la venta (test I-09).

**Borrado por el outbox.** La API borra la referencia y encola `IMAGEN_ELIMINADA` en la misma transacción; el Worker borra el archivo. Si Cloudinary está caído, se reintenta. Es idempotente: "not found" también es éxito.

**Sin SDK:** firmar es un SHA-1 de los parámetros ordenados más el secreto.

## Consecuencias
- Positivas: la API no gasta CPU ni memoria en archivos. Si Cloudinary se cae, la venta sigue y la web muestra la portada de muestra.
- Positivas: `CLOUDINARY_URL` es opcional. Sin ella todo funciona menos la subida (503), así que CI y quien no tenga cuenta no necesitan configurar nada.
- Negativas: si el navegador se cierra entre los pasos 2 y 3, el archivo queda en Cloudinary sin referencia. Gasta cuota pero no se ve en la web. Se limpia a mano; no justifica un job todavía.
- Negativas: el máximo de 10 MB lo revisa la web, no la firma. Cloudinary achica cada original a 2000 px antes de guardarlo.
- Negativas: nadie modera las fotos (igual que los eventos, ADR-0018).
- Qué haría cambiar esta decisión: acercarse a los 25 créditos o tener dominio propio (entonces R2). Lo específico de Cloudinary está en `cloudinary.ts` (API), `eliminar-imagen.ts` (Worker) y el paso 2 de la página de fotos.

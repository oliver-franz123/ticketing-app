# ADR-0020 — Ocultar, cancelar y eliminar eventos

- **Estado:** Aceptado · **Fecha:** 2026-12-11
- **Amplía a:** [ADR-0002](0002-postgres-fuente-de-verdad-update-condicional.md) y [ADR-0019](0019-imagenes-en-cloudinary.md)

## Contexto
Los eventos pasados seguían en el inicio y nadie podía quitar uno creado por error. Pero un evento con compras tiene pagos y entradas que no se pueden perder.

## Opciones consideradas
1. **Borrar en cascada:** simple, pero destruye el registro de pagos.
2. **Borrado lógico (`eliminado_en`) para todo:** no pierde nada, pero cada consulta tiene que acordarse de filtrarlo y los borradores descartados quedan para siempre.
3. **Según el historial:** eliminar de verdad si nunca hubo órdenes; si las hubo, cancelar.

## Decisión
**Opción 3.**
- **Ya empezó:** `GET /eventos` deja de listarlo, porque no se puede comprar (RN-09). No hace falta un job ni cambiar el estado. Con `?enCurso=true` se incluyen los que empezaron hace menos de 12 h: los usa el validador en la puerta.
- **Eliminar** (`DELETE /eventos/:id`): solo sin órdenes, ni siquiera vencidas. Las fotos se borran de Cloudinary por el outbox. Las FK son `RESTRICT`, así que la base también lo impide.
- **Cancelar** (`PATCH /eventos/:id/cancelar`): PUBLICADO → CANCELADO, antes de que empiece. Las órdenes `PENDIENTE_PAGO` pasan a `CANCELADA`; las `PAGADA` no se tocan.
- Los puede usar el organizador dueño o un ADMIN.

**Carrera con las reservas.** Sin bloqueo, una reserva puede leer PUBLICADO, el organizador cancelar, y la orden insertarse después. Por eso cancelar y eliminar toman `FOR UPDATE` sobre el evento, y `POST /ordenes` lee el evento con `FOR KEY SHARE`. Es el mismo bloqueo que ya tomaba la FK al insertar la orden, así que las ventas no se frenan entre sí. Los tests G-06 fallan si se quita.

**Carrera con los pagos.** Si el pago se confirma con el evento ya cancelado, la orden pasa a `REEMBOLSO_REQUERIDO` y no se emiten entradas (P-09). También si estaba EXPIRADA, que de otro modo se podría re-capturar.

## Consecuencias
- Positivas: nunca queda una reserva viva en un evento cancelado, ni se pierde una compra.
- Negativas: los reembolsos de las órdenes `PAGADA` son manuales y el sistema no avisa a los compradores por correo.
- Negativas: las entradas ya emitidas de un evento cancelado siguen EMITIDAS. El validador no ve ese evento en su lista.
- Qué haría cambiar esta decisión: un proveedor de pagos con API de reembolsos.

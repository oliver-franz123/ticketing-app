# ADR-0018 — Cualquier comprador puede activar su cuenta de organizador

- **Estado:** Aceptado · **Fecha:** 2026-12-10
- **Modifica a:** RF-03 (doc 02), solo para el rol ORGANIZADOR. El rol VALIDADOR lo sigue asignando un ADMIN.

## Contexto
El registro siempre crea un COMPRADOR y `POST /eventos` exige ORGANIZADOR o ADMIN. Sin una forma de cambiar de rol, quien quería organizar un evento dependía de la semilla.

## Opciones consideradas
1. Solicitud y aprobación de un ADMIN: evita eventos falsos, pero necesita una tabla, una pantalla y alguien que apruebe.
2. **Activación inmediata** por autoservicio.
3. Solo el ADMIN asigna el rol, como decía RF-03.

## Decisión
**Opción 2**, con `POST /auth/organizador`.
- El cambio es un CAS: `UPDATE usuarios SET rol = 'ORGANIZADOR' WHERE id = $1 AND rol = 'COMPRADOR'`. Un VALIDADOR o un ADMIN nunca cambia de rol por aquí, aunque llegue con un token viejo de COMPRADOR.
- Repetir la petición da el mismo resultado (doble clic, otra pestaña).
- Devuelve un **token nuevo**, porque el rol viaja en el JWT (ADR-0009).

## Consecuencias
- Positivas: una persona pasa de registrarse a publicar sin esperar a nadie. No hizo falta una migración.
- Negativas: **cualquiera puede publicar un evento falso**. Para un lanzamiento real habría que agregar la aprobación o verificar al organizador.
- Negativas: cada usuario tiene un solo rol y `POST /ordenes` es solo para COMPRADOR, así que la cuenta **deja de poder comprar** y de ver sus órdenes en la web. El panel lo avisa antes de activar. Las entradas ya pagadas llegan igual por email.
- Qué haría cambiar esta decisión: vender entradas con dinero real, o que los organizadores pidan comprar con la misma cuenta (habría que pasar a varios roles por usuario).

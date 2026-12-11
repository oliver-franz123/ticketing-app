# 14 — Todo el proyecto en un solo lugar (guía para el jurado)

> **Para qué es este archivo:** estudiar y llegar preparado a la defensa. Junta en un solo lugar lo que está repartido en `docs/00`–`13`, los ADR y el código, explicado con ejemplos del sistema.
> **Regla:** aquí no hay nada inventado. Cada dato sale del código, de otro documento (se indica cuál) o de una medición que se corrió el **28/10/2026** (sección 12). Lo que es estimación o todavía no está hecho se dice claramente.

---

## Índice

1. [El sistema en un minuto](#1-el-sistema-en-un-minuto)
2. [Tecnologías: qué usamos y por qué](#2-tecnologías-qué-usamos-y-por-qué)
3. [Arquitectura: qué elegimos y por qué](#3-arquitectura-qué-elegimos-y-por-qué)
4. [Los 3 nodos: frontend, backend y base de datos](#4-los-3-nodos-frontend-backend-y-base-de-datos)
5. [Cómo se comunican los nodos y los componentes](#5-cómo-se-comunican-los-nodos-y-los-componentes)
6. [¿Qué pasa si 2 usuarios quieren el mismo asiento?](#6-qué-pasa-si-2-usuarios-quieren-el-mismo-asiento)
7. [¿Y si son 1000 usuarios con la misma petición?](#7-y-si-son-1000-usuarios-con-la-misma-petición)
8. [Idempotencia: dónde está y cómo funciona](#8-idempotencia-dónde-está-y-cómo-funciona)
9. [La reserva de 5 minutos (expiración)](#9-la-reserva-de-5-minutos-expiración)
10. [Tolerancia a fallos: ¿qué pasa si se cae X?](#10-tolerancia-a-fallos-qué-pasa-si-se-cae-x)
11. [¿Es escalable? Horizontal y vertical](#11-es-escalable-horizontal-y-vertical)
12. [Pruebas: cuáles, por qué y resultados](#12-pruebas-cuáles-por-qué-y-resultados)
13. [¿Cuánta carga aguanta y cómo se prueba?](#13-cuánta-carga-aguanta-y-cómo-se-prueba)
14. [Conceptos de sistemas distribuidos que se demuestran](#14-conceptos-de-sistemas-distribuidos-que-se-demuestran)
15. [Estado real: qué está hecho y qué no](#15-estado-real-qué-está-hecho-y-qué-no)
16. [Preguntas probables del jurado (con respuesta)](#16-preguntas-probables-del-jurado-con-respuesta)
17. [Mapa: dónde está cada cosa en el código](#17-mapa-dónde-está-cada-cosa-en-el-código)

---

## 1. El sistema en un minuto

**YaKache** es una plataforma de venta de entradas **con asientos numerados** para Bolivia. Se lanza en Cochabamba y después se extiende a los demás departamentos.

**El problema difícil no es vender entradas, sino vender cada asiento UNA sola vez** cuando cientos de personas lo quieren en el mismo segundo (por ejemplo, la fila A de un concierto en el Félix Capriles). A eso se le llama **sobreventa** y el sistema nunca debe permitirla.

**Cómo compra alguien:**

1. Entra a la web y elige el evento de su ciudad.
2. Ve el mapa de asientos y elige hasta **6**.
3. Toca **Reservar**: los asientos quedan apartados **5 minutos** a su nombre.
4. Paga en la pasarela (un **simulador propio**, porque Stripe no acepta comercios bolivianos, ADR-0015).
5. La pasarela avisa a nuestro backend con un **webhook firmado**: la orden queda PAGADA y los asientos VENDIDO.
6. Un proceso aparte (el **Worker**) genera las entradas con un **QR firmado**, arma un **PDF** y lo manda por **email**.
7. En la puerta, el **validador** escanea el QR: la primera vez sale VALIDA y la segunda YA_USADA.

**Roles:** Comprador, Organizador/Admin y Validador.

**La frase que hay que saber decir:**
> "La base de datos PostgreSQL es la única que decide quién gana un asiento. Lo hace con una operación atómica (`UPDATE ... WHERE estado='LIBRE'`), así que da igual cuántos servidores o usuarios haya: siempre gana uno solo."

---

## 2. Tecnologías: qué usamos y por qué

Cada tecnología tiene que resolver un problema concreto. Si no lo resuelve, no entra (fuente: doc 03 §3, ADR-0012, ADR-0013).

| Tecnología | Para qué la usamos | Por qué esta y no otra |
|---|---|---|
| **TypeScript** (en todo) | Front, API y Worker en el mismo lenguaje | Un solo lenguaje para 3 personas. Los tipos se comparten (`packages/shared`) |
| **Next.js + React** (en **Vercel**) | La web: catálogo, mapa, órdenes y validador | Páginas rápidas desde una CDN para celulares con 4G. Vercel escala solo y es gratis para un proyecto universitario |
| **NestJS** (API y Worker) | El backend | Trae módulos, inyección de dependencias y *guards* (`@Roles`), así el código queda ordenado sin inventar una estructura propia |
| **PostgreSQL 16** (en **Supabase** `sa-east-1`) | **Fuente de verdad**: asientos, órdenes, pagos, entradas y cola de trabajos | Transacciones ACID, `UNIQUE` (también parciales), `CHECK`, `FOR UPDATE SKIP LOCKED`. Todo lo que necesitamos para que no haya sobreventa. De Supabase usamos **solo el Postgres** (ni su Auth ni su Realtime) |
| **Prisma** | ORM: esquema, migraciones y tipos | Fácil de aprender. Las consultas críticas van en **SQL explícito** (`$queryRaw`) para que se vea qué hace la BD (ADR-0013) |
| **Fly.io**, región `gru` (São Paulo) | Donde corre la API (y el Worker) | Es la única plataforma de la lista con cómputo en Sudamérica y está en la **misma ciudad** que Supabase. Escala con un comando (`fly scale count` / `fly scale vm`) |
| **Docker / docker compose** | Postgres, Redis y Mailpit en local y en CI | Los 3 integrantes y el CI usan exactamente las mismas versiones |
| **JWT propio** (HS256, 60 min) + **argon2id** | Login y roles | El token lleva el rol, así cualquier servidor lo verifica sin guardar sesiones: es lo que permite tener **varias instancias** (ADR-0009). argon2id es el hash recomendado para contraseñas |
| **Ed25519** | Firma del QR de la entrada | El Worker firma con la clave **privada** y la API verifica con la **pública**: la API ni siquiera puede fabricar entradas. El QR no lleva datos personales (ADR-0011) |
| **Simulador de pagos** propio | Proveedor principal de la demo | Stripe no acepta cuentas bolivianas (doc 13). El simulador manda un webhook firmado **de verdad** por HTTP y puede provocar fallos a pedido: duplicar, demorar, desordenar, rechazar (ADR-0015) |
| **Outbox en Postgres** | Cola de trabajos para PDF, QR y email | Se escribe en la **misma transacción** que el pago. Hoy el Worker la lee directo, sin BullMQ (ADR-0017) |
| **Mailpit** (local) / **Resend** (producción) | Email | Mailpit atrapa los emails en local para verlos. Resend tiene plan gratis (SendGrid retiró el suyo) |
| **GitHub Actions** | CI: lint, tipos y tests contra Postgres, Redis y Mailpit **reales** | Una regresión de concurrencia no llega a `main`: hace falta CI verde y 1 aprobación |
| **Redis 7** | **Reservado** para Socket.IO multi-instancia y rate limit | Hoy **no** está en el camino crítico: el WebSocket se recortó y el rate limit está pendiente. **Nunca** decide quién gana un asiento |

**Lo que NO usamos y por qué** (doc 03 §3). Esto suele salir en el jurado:

| No usamos | Por qué |
|---|---|
| Microservicios | El problema es **transaccional**: reservar + crear la orden necesita UNA transacción ACID. Con servicios separados haría falta una *saga* con compensaciones. Somos 3 personas en 6 semanas (ver §3) |
| Kubernetes | Fly ya da réplicas y despliegue. K8s serían semanas de configuración sin mejorar la concurrencia |
| Kafka / RabbitMQ | Están pensados para millones de eventos. Nosotros tenemos decenas de trabajos por segundo, y el outbox en Postgres alcanza |
| GraphQL | Las consultas son pocas y fijas. REST es más simple de cachear y de explicar (ADR-0006) |
| Locks en Redis (Redlock) | Habría **dos fuentes de verdad**, y un lock con TTL falla ante pausas del proceso (ver §6) |
| Serverless | No mantiene WebSockets, abre una conexión a Postgres por invocación (en un pico agota las conexiones) y complica los trabajos en segundo plano |

---

## 3. Arquitectura: qué elegimos y por qué

### 3.1 Qué es

**Un monolito modular (NestJS) + un proceso Worker separado**, los dos en el mismo repositorio (ADR-0001).

- **Monolito modular:** una sola aplicación (la API) dividida en **módulos con fronteras claras**. Cada módulo es **dueño de sus tablas**. Por ejemplo, solo `Inventario` escribe en `asientos`: si `Pagos` necesita marcar asientos como vendidos, llama a `InventarioService` y **le pasa su transacción**.
- **Worker:** otro proceso, compilado del mismo repo, **sin servidor HTTP**. Hace lo lento (QR, PDF, email). Si se cae, la API sigue vendiendo.

```mermaid
flowchart TB
    subgraph WEB["Frontend · Next.js (Vercel)"]
        W1["Catálogo por ciudad"]
        W2["Mapa de asientos<br/>(polling cada 5 s)"]
        W3["Orden y pago<br/>(polling cada 3 s)"]
        W4["Validador en puerta"]
    end

    subgraph API["API NestJS · 1..N instancias idénticas"]
        G["Guards: JWT + @Roles<br/>validación de DTOs"]
        M1["Auth"]
        M2["Catálogo<br/>eventos · recintos"]
        M3["Inventario<br/>asientos"]
        M4["Órdenes y Pagos<br/>webhook idempotente"]
        M5["Entradas<br/>validación QR"]
        M6["Outbox<br/>registrar()"]
        SIM["SimuladorPagos<br/>(se comporta como un proveedor externo)"]
        G --> M1 & M2 & M3 & M4 & M5
        M4 --> M3
        M4 --> M5
        M4 --> M6
    end

    subgraph WK["Worker NestJS · 1..M instancias"]
        K1["Reclamar outbox<br/>SKIP LOCKED + lease"]
        K2["QR Ed25519 + PDF"]
        K3["Email"]
        K1 --> K2 --> K3
    end

    PG[("PostgreSQL<br/>fuente de verdad")]
    MAIL["Mailpit / Resend"]

    WEB -- "REST (HTTPS + JWT)" --> G
    SIM -. "webhook HTTP firmado<br/>POST /webhooks/pagos/simulador" .-> G
    M1 & M2 & M3 & M4 & M5 & M6 --> PG
    SIM --> PG
    K1 -- "lee la tabla outbox" --> PG
    K3 --> MAIL
```

### 3.2 Por qué esta arquitectura (problema → opciones → elección → por qué)

**Problema:** aguantar picos de concurrencia sin sobreventa, que las tareas lentas no frenen las ventas, y que 3 estudiantes lo terminen en 6 semanas.

**Opciones** (doc 03 §1):
1. Monolito clásico (todo en un proceso, sin módulos).
2. **Monolito modular + Worker.**
3. Microservicios (Catálogo, Reservas, Pagos, Entradas, Notificaciones).
4. Serverless.

**Elección:** la 2.

**Por qué:**
- **Contra la 1:** separar el Worker da **tolerancia a fallos de verdad**. Generar un PDF o mandar un email puede tardar segundos o fallar, y eso no debe pasar dentro de la petición del comprador.
- **Contra la 3:** reservar un asiento y crear la orden tiene que ser **una sola transacción ACID**. Con Inventario y Órdenes en servicios separados, cada uno con su base, haría falta una **saga**: reservar en A, crear la orden en B y, si B falla, compensar liberando en A. Eso multiplica los casos de fallo. Además, cada salto de red agrega latencia y un punto de fallo, y cada servicio pide su propio despliegue, monitoreo y costo.
- **Contra la 4:** ver la tabla de §2.

**Lo importante para el jurado:** el monolito **también escala horizontalmente**: se corren N copias idénticas detrás del balanceador. El cuello de botella es Postgres, y los microservicios **no** lo eliminan.

**¿Cuándo sí partiríamos en microservicios?** (doc 03 §5) Cuando un módulo tenga una carga muy distinta (la validación en 50 recintos a las 20:00), dependencias externas lentas (facturación con el SIN, bancos para el QR) o haya equipos distintos. Como los módulos ya son dueños de sus tablas, separar uno es gradual (patrón *Strangler Fig*). El simulador de pagos, por ejemplo, ya habla solo por HTTP y tiene su propia tabla: sacarlo afuera sería cambiar una URL.

---

## 4. Los 3 nodos: frontend, backend y base de datos

```mermaid
flowchart LR
    U["Usuarios en Bolivia<br/>celular 4G / PC"]

    subgraph N1["NODO 1 · Frontend"]
        FE["Next.js en Vercel<br/>(CDN global)"]
    end

    subgraph N2["NODO 2 · Backend · Fly.io gru (São Paulo)"]
        LB["Proxy/balanceador de Fly<br/>TLS · entradas-api.fly.dev"]
        A1["API máquina 1"]
        A2["API máquina 2..N<br/>(fly scale count)"]
        WK["Worker<br/>(sin puerto público)"]
        LB --> A1 & A2
    end

    subgraph N3["NODO 3 · Base de datos · Supabase sa-east-1 (São Paulo)"]
        POOL["Supavisor (pooler)<br/>puerto 6543, modo transacción"]
        PG[("PostgreSQL")]
        POOL --> PG
    end

    U -- HTTPS --> FE
    U -- "HTTPS (REST)" --> LB
    A1 & A2 & WK -- "TLS" --> POOL
```

| Nodo | Qué corre | Dónde | Cómo escala |
|---|---|---|---|
| **Frontend** | Next.js (`apps/web`) | Vercel (CDN global) | Solo: Vercel lo reparte en su CDN |
| **Backend** | API NestJS (`apps/api`) + Worker (`apps/worker`) | Fly.io, región `gru` | **Horizontal** (más máquinas) y **vertical** (máquinas más grandes). Ver §11 |
| **Base de datos** | PostgreSQL 16 | Supabase `sa-east-1` | Vertical primero. Réplicas de lectura solo para el catálogo, nunca para reservar |

**¿Por qué São Paulo?** Es la región más cercana a Bolivia con cómputo (doc 07 §2). Y lo más importante: **la API y la BD están en la misma ciudad**. Una reserva hace de 2 a 4 consultas. Si la API estuviera en Virginia y la BD en São Paulo, cada consulta cruzaría el continente.

**Configuración real de la API en Fly** (`fly.api.toml`):
- Máquina `shared-cpu-1x` de **256 MB** (≈ US$3,54/mes en `gru`, doc 07 §3), con 512 MB de swap para que un pico de logins (argon2) se vuelva lentitud y no un cierre por falta de memoria.
- `auto_stop_machines = "off"` y `min_machines_running = 1`: la máquina no se apaga, así no hay arranque en frío en la demo.
- `soft_limit = 200`, `hard_limit = 250` peticiones por máquina. Por defecto Fly corta en 25 y la carrera de 50 no llegaría entera.
- Health check en `/health` **sin tocar la BD**: si Supabase falla, Fly no entra en un bucle de reinicios.
- Las migraciones **no** corren en la máquina: corren en CI antes del deploy.

**Costos** (doc 07 §4, precios verificados el 26/10/2026):

| Configuración | US$/mes aprox. |
|---|---|
| 1 API de 256 MB siempre encendida (lo que hay hoy) | ~3,6 |
| API + Worker + Redis (3 × 256 MB) + volumen | ~10,8 |
| Lo mismo con 2 APIs (demo multi-instancia) | ~14,3 |

> Fly cobra por segundo, así que se puede subir a 2 máquinas solo durante la demo (`fly scale count 2`) y después bajar a 1.

---

## 5. Cómo se comunican los nodos y los componentes

### 5.1 Los canales

| De → a | Canal | Para qué |
|---|---|---|
| Navegador → API | **REST** sobre HTTPS, con `Authorization: Bearer <JWT>` | Todo: login, catálogo, mapa, reservar, pagar, validar |
| Navegador → API (repetido) | **Polling**: el mapa cada **5 s** y la orden cada **3 s** | Ver el mapa actualizado y saber cuándo la orden pasó a PAGADA |
| Simulador de pagos → API | **Webhook HTTP real** a `POST /webhooks/pagos/simulador`, firmado con **HMAC** sobre el cuerpo crudo | Avisar "el pago salió bien o mal". Aunque vive dentro de la API, **no** llama a `PagosService` en memoria: hace un HTTP de verdad, como un proveedor externo |
| API → Worker | **Ninguna llamada directa.** La API escribe una fila en la tabla `outbox` y el Worker la lee | Desacoplar: si el Worker está caído, la fila espera |
| API y Worker → Postgres | SQL por el **pooler** de Supabase | Todo el estado |
| Worker → email | SMTP (Mailpit) / API de Resend | Mandar el PDF |

> **WebSocket (Socket.IO):** está **diseñado** (ADR-0007, doc 05 §3) pero **recortado** para la demo. Hoy el mapa se refresca por polling. Si el jurado pregunta, el diseño es: Socket.IO con el **adaptador de Redis** (pub/sub), así un cambio en la API 1 llega a los clientes conectados a la API 2.

**¿Por qué la API y el Worker se comunican por la base y no por HTTP?** Porque así el Worker puede estar caído sin que la API se entere. Si la API le hablara directo al Worker y el Worker estuviera caído, el trabajo se perdería o la compra fallaría. La tabla es un "buzón" durable.

### 5.2 Una compra completa, paso a paso

```mermaid
sequenceDiagram
    autonumber
    actor C as Comprador
    participant W as Web (Vercel)
    participant A as API (Fly)
    participant S as Simulador de pagos
    participant DB as PostgreSQL
    participant K as Worker
    participant M as Email

    C->>W: elige A1 y A2, toca "Reservar"
    W->>A: POST /ordenes + Idempotency-Key
    A->>DB: BEGIN · INSERT orden · UPDATE asientos WHERE LIBRE · COMMIT
    A-->>W: 201 {ordenId, expiresAt (+5 min)}
    C->>W: toca "Pagar"
    W->>A: POST /ordenes/:id/pago
    A->>S: crear intento
    A->>DB: INSERT pagos (EN_PROCESO)
    A-->>W: {redirectUrl}
    C->>S: paga en la página del simulador
    S->>A: POST /webhooks/pagos/simulador (firmado)
    A->>DB: BEGIN · webhook_eventos · asientos VENDIDO · orden PAGADA · entradas · outbox · COMMIT
    A-->>S: 200 {recibido: true}
    loop cada 3 s
        W->>A: GET /ordenes/:id
        A-->>W: estado PAGADA
    end
    loop cada 1 s
        K->>DB: reclamar filas del outbox (SKIP LOCKED + lease)
    end
    K->>K: firma QR (Ed25519) y arma el PDF
    K->>M: email con el PDF
    K->>DB: envios_email = ENVIADO · outbox procesado
```

**Fíjate:** el comprador **no espera** al PDF ni al email. La venta termina en el paso del webhook (COMMIT), y lo lento lo hace el Worker después.

### 5.3 Estados (para entender los nombres)

```mermaid
stateDiagram-v2
    direction LR
    state "Asiento" as asiento {
        [*] --> LIBRE
        LIBRE --> RESERVADO: POST /ordenes gana
        RESERVADO --> VENDIDO: webhook de pago OK
        RESERVADO --> LIBRE: venció (5 min) o pago tardío sin todos los asientos
        LIBRE --> VENDIDO: re-captura de un pago tardío
    }
```

| Orden | Significado |
|---|---|
| `PENDIENTE_PAGO` | Reservada, esperando el pago (5 min) |
| `PAGADA` | Pago confirmado, entradas emitidas |
| `EXPIRADA` | Venció sin pagar |
| `REEMBOLSO_REQUERIDO` | Pagó tarde y alguien ya tenía uno de sus asientos, o el evento se canceló: no se vende a medias, se devuelve la plata |
| `REVISION_MANUAL` | El monto del webhook no coincide con el de la orden: lo revisa una persona |
| `CANCELADA` | El organizador canceló el evento antes de que se pagara |

---

## 6. ¿Qué pasa si 2 usuarios quieren el mismo asiento?

### 6.1 El problema con un ejemplo

Ana (Cochabamba) y Beto (Sacaba) tocan **A1** en el mismo milisegundo, y sus peticiones caen en **servidores distintos**.

Código ingenuo (**MAL**), del doc 04 §2:

```text
1. SELECT estado FROM asientos WHERE id='A1'   → 'LIBRE'  (Ana)
2. SELECT estado FROM asientos WHERE id='A1'   → 'LIBRE'  (Beto)
3. UPDATE asientos SET estado='RESERVADO', orden=Ana
4. UPDATE asientos SET estado='RESERVADO', orden=Beto   ← pisa a Ana. ¡Sobreventa!
```

Esto se llama **condición de carrera de tipo "check-then-act"** (leer, decidir, escribir). Entre la lectura y la escritura, el mundo cambió.

### 6.2 La solución: que la condición y la escritura sean UNA sola operación

Lo que hace de verdad `InventarioService.reservar()` (`apps/api/src/inventario/inventario.service.ts`):

```sql
WITH candidatos AS (
  SELECT id FROM asientos
  WHERE evento_id = $evento
    AND id = ANY($asientos)
    AND (estado = 'LIBRE' OR (estado = 'RESERVADO' AND expires_at < now()))
  ORDER BY id
  FOR UPDATE SKIP LOCKED
)
UPDATE asientos a
SET estado = 'RESERVADO', orden_id = $orden,
    expires_at = now() + interval '5 min', version = a.version + 1
FROM candidatos c
WHERE a.id = c.id
RETURNING a.id;
```

Cómo se lee:
- `WHERE estado = 'LIBRE'`: solo toma el asiento si **sigue** libre. La pregunta y la escritura son atómicas.
- `FOR UPDATE SKIP LOCKED`: si otra transacción está tomando ese asiento justo ahora, **no espera**: lo salta. El perdedor recibe "0 filas" en milisegundos.
- `ORDER BY id`: todas las transacciones bloquean en el mismo orden, así no hay *deadlocks* (abrazos mortales).
- `RETURNING a.id`: devuelve cuáles consiguió. Si pidió 3 y consiguió 2, el servicio lanza un 409 y **ROLLBACK de todo** (todo o nada, RN-03).
- `now()` es la hora **de Postgres**, nunca la del servidor. Así no hay problemas si los relojes de dos máquinas difieren.

```mermaid
sequenceDiagram
    autonumber
    actor Ana
    actor Beto
    participant API1 as API máquina 1
    participant API2 as API máquina 2
    participant PG as PostgreSQL

    par casi al mismo tiempo
        Ana->>API1: POST /ordenes {A1}
    and
        Beto->>API2: POST /ordenes {A1}
    end
    API1->>PG: BEGIN · INSERT orden · UPDATE ... WHERE LIBRE ... SKIP LOCKED
    API2->>PG: BEGIN · INSERT orden · UPDATE ... WHERE LIBRE ... SKIP LOCKED
    Note over PG: La transacción de Ana bloquea la fila A1.<br/>La de Beto la salta: 0 candidatos.
    PG-->>API1: 1 fila (A1)
    PG-->>API2: 0 filas
    API2->>PG: ROLLBACK (también se borra la orden de Beto)
    API2-->>Beto: 409 ASIENTOS_NO_DISPONIBLES
    API1->>PG: INSERT orden_items · COMMIT
    API1-->>Ana: 201 {ordenId, expiresAt}
```

**Lo que ve Beto en la web:** *"Alguien ganó uno de esos asientos hace un instante. Elige otros."* El 409 dice **qué** asientos faltan, pero nunca **de quién** son.

### 6.3 ¿Por qué no otras soluciones? (doc 04 §3)

| Opción | ¿Por qué no? |
|---|---|
| **Bloqueo pesimista** (`SELECT FOR UPDATE` y dejar la transacción abierta mientras el usuario paga) | Cada comprador ocuparía una conexión de Postgres durante minutos, y el pooler gratis tiene decenas, no miles. El segundo usuario quedaría colgado esperando |
| **Lock en Redis** (`SET lock:A1 NX PX 5000`) | Dos fuentes de verdad. Si el proceso se pausa 6 s (GC, red), el lock de 5 s vence, otro lo toma y **los dos escriben**. Para evitarlo hace falta un *fencing token* que tiene que verificar... la base de datos. O sea, se termina en nuestra solución igual |
| **Una cola única por evento** | Imposible que haya carrera, pero es lenta, es un punto único de fallo y el usuario no recibe respuesta inmediata |

**Clave:** el estado `RESERVADO` + `expires_at` funciona como un **"lock lógico" guardado en la tabla**: dura 5 minutos, sobrevive a reinicios y **no ocupa conexiones**. El lock de fila real de Postgres dura solo los milisegundos de la transacción.

### 6.4 Segunda red de seguridad (defensa en profundidad)

Aunque hubiera un bug en el código, la base tiene restricciones que impiden el desastre:
- `ux_entrada_valida_por_asiento`: índice **único parcial**. Solo puede haber **una** entrada EMITIDA o USADA por asiento (RN-01, la invariante principal).
- `ux_orden_pendiente_por_evento`: una sola orden pendiente por usuario y evento (RN-04).
- `CHECK` de coherencia en `asientos` (si está RESERVADO, tiene `orden_id` y `expires_at`).

---

## 7. ¿Y si son 1000 usuarios con la misma petición?

**Respuesta corta: gana exactamente 1 y los otros 999 reciben 409.** Esto **se midió** el 28/10/2026 (no es teoría).

### 7.1 Cómo se midió

El script `scripts/carrera.mjs` (`npm run demo:carrera`):
1. Registra N compradores distintos (de a lotes, porque argon2 es caro).
2. Crea y publica un evento de 1 fila × 10 asientos.
3. Dispara **N `POST /ordenes` a la vez** por el asiento **A1** (`Promise.all` con `fetch`).
4. Cuenta los códigos HTTP y revisa el mapa público: A1 RESERVADO y los otros 9 LIBRE. Si no hay exactamente 1 ganador, termina con error.

**Entorno:** una laptop (Intel i7-1355U, 12 hilos, 15 GB de RAM), **1 sola instancia de la API**, Postgres 16 en Docker, todo local (sin latencia de red). El script del repo acepta hasta 500. Para 1000 se usó una copia temporal con el tope más alto (la lógica es la misma).

### 7.2 Resultados reales

| Compradores simultáneos | 201 (ganó) | 409 (perdió) | Otros códigos | A1 en el mapa | Duración de la carrera | Latencia por petición (p50 / p95 / máx.) |
|---|---|---|---|---|---|---|
| 50 | **1** | 49 | 0 | RESERVADO | 490 ms | 367 / 470 / 477 ms |
| 200 | **1** | 199 | 0 | RESERVADO | 1.238 ms | 811 / 1.193 / 1.219 ms |
| 500 | **1** | 499 | 0 | RESERVADO | 2.181 ms | 1.182 / 1.967 / 2.099 ms |
| 1000 | **1** | 999 | 0 | RESERVADO | 3.781 ms | 2.235 / 3.567 / 3.647 ms |

**Cómo leer la tabla:**
- **La correctitud no cambia con la carga:** con 50 o con 1000, siempre 1 ganador y **0 errores 500**.
- **Lo que sí crece es la latencia:** las 1000 peticiones tardaron en total 3,8 s, y la mitad de los usuarios recibió su respuesta en menos de 2,2 s. La explicación más probable (no se midió por separado) es la **fila de espera por conexiones**: cada instancia tiene un pool de **10 conexiones** a Postgres, así que las 1000 transacciones pasan de a 10.

### 7.3 ¿Dónde se rompería? (estimación, no medido)

- Cada transacción de reserva espera **como máximo 5 s** por una conexión del pool (`maxWait: 5000` en `ordenes.service.ts`). Con 1000 el peor caso fue 3,6 s. Con bastante más gente a la vez en **una sola** instancia, algunas peticiones pasarían esos 5 s y recibirían un **error 500 en vez de un 409**. **Aun así, nunca habría sobreventa**: la que falla hace ROLLBACK.
- En Fly, el proxy no le manda más de `hard_limit = 250` peticiones a la vez a una misma máquina.
- **La solución** es la de §11: más instancias (cada una con su pool) + el pooler de Supabase + la sala de espera virtual (doc 06 §5) para eventos grandes.

### 7.4 ¿Y si 1000 personas piden asientos DISTINTOS?

Ahí no hay contención: cada `UPDATE` toca filas distintas y no se bloquean entre sí. El límite es cuántas transacciones por segundo aguanta Postgres. Eso **no se midió todavía** (ver §13).

---

## 8. Idempotencia: dónde está y cómo funciona

### 8.1 Qué es, con un ejemplo

**Idempotente** = hacerlo 1 vez o 10 veces deja **el mismo resultado**.

En un sistema distribuido **la red falla**, así que los mensajes se repiten:
- Ana reserva en 4G, la reserva **se hace**, pero la respuesta se pierde. Ana toca de nuevo.
- La pasarela de pago no recibe nuestro 200 a tiempo y **reenvía** el webhook.
- El Worker manda el email y se cae antes de anotar que lo mandó.

La fórmula del sistema (doc 05 §5):
> **entrega "al menos una vez" + receptor idempotente = efecto "exactamente una vez"**

**La técnica es siempre la misma:** una **restricción `UNIQUE` en Postgres + `INSERT ... ON CONFLICT DO NOTHING`**, o un **`UPDATE` condicional**. La base decide, no un `if` en el código. Un `SELECT` seguido de un `INSERT` tiene un hueco entre los dos donde se cuela una carrera.

### 8.2 Los 5 lugares donde hay idempotencia

```mermaid
flowchart LR
    R["1 · Reserva<br/>Idempotency-Key<br/>UNIQUE(usuario, clave)"] --> P["2 · Iniciar pago<br/>UNIQUE parcial:<br/>1 pago EN_PROCESO por orden"]
    P --> WH["3 · Webhook<br/>UNIQUE(proveedor,<br/>evento_externo_id)"]
    WH --> OB["4 · Outbox + Worker<br/>PK envios_email<br/>(orden, tipo)"]
    OB --> V["5 · Puerta<br/>UPDATE ... WHERE<br/>estado='EMITIDA'"]
```

#### 1) Reserva: `POST /ordenes` con el header `Idempotency-Key`

- **Dónde:** `apps/api/src/ordenes/clave-idempotencia.ts` (exige el header y que sea un UUID; si no, 400), el esquema `@@unique([usuarioId, idempotencyKey])` y `ordenes.service.ts` → `crear()` + `resolverConflicto()`.
- **Cómo:**
  1. `INSERT INTO ordenes ... ON CONFLICT DO NOTHING RETURNING id`.
  2. Si no devuelve nada, chocó con una clave única. Se busca la orden del usuario con esa clave:
     - **misma clave y mismos asientos** → es un reintento: devuelve **la misma orden**, con la misma forma de respuesta. El cliente no puede distinguir si es nueva o repetida.
     - **misma clave y otros asientos** → **422 `IDEMPOTENCY_KEY_REUTILIZADA`**.
     - **no hay orden con esa clave** → el choque fue con RN-04 (ya tiene una pendiente en el evento) → **409 `ORDEN_PENDIENTE_EXISTENTE`**.
  3. Si llegan 20 reintentos **a la vez** con la misma clave, Postgres hace esperar a los otros 19 INSERT hasta que termine el primero: se crea **una sola orden** (test C-06).
  4. Solo se guardan los éxitos. Un 409 hace ROLLBACK, así que reintentar con la misma clave vuelve a intentar la reserva.
- **Ejemplo:** Ana manda la clave `7f3c…` y se corta el 4G. Al reintentar con `7f3c…`, recibe el **mismo** `ordenId` en vez de un 409 por su propio asiento.

#### 2) Iniciar el pago: doble clic en "Pagar"

- **Dónde:** el índice único **parcial** `ux_pago_en_proceso_por_orden` (`UNIQUE(orden_id) WHERE estado='EN_PROCESO'`) y `pagos.service.ts` → `iniciarPago()`.
- **Cómo:** si ya hay un pago EN_PROCESO, se devuelve ese. Si no, `INSERT ... SELECT ... WHERE la orden sigue pagable ... ON CONFLICT DO NOTHING`. Con dos clics simultáneos, el que pierde recibe **la misma URL** del ganador. Por eso responde 200 y no 201: no siempre crea algo.
- Es parcial porque, si un pago es **rechazado**, se puede intentar otro.
- Detalle importante: no se mantiene una transacción abierta mientras se espera al proveedor. Si se hiciera, unos pocos pagos a la vez agotarían el pool.

#### 3) Webhook de pago: la pieza central (ADR-0004)

- **Dónde:** la tabla `webhook_eventos` con `UNIQUE(proveedor, evento_externo_id)`, `pagos.service.ts` → `procesarWebhook()` / `aplicar()` / `confirmarOrden()` y `webhooks.controller.ts`.

```mermaid
flowchart TD
    A["Llega POST /webhooks/pagos/simulador"] --> B{"¿Firma HMAC válida<br/>sobre el cuerpo crudo?"}
    B -- No --> X["400 · no se toca la BD"]
    B -- Sí --> C["BEGIN"]
    C --> D{"¿El pago existe y es de esa orden?"}
    D -- No --> R1["200 · REFERENCIA_DESCONOCIDA<br/>(no se registra: un reenvío lo procesará)"]
    D -- Sí --> E["INSERT webhook_eventos<br/>ON CONFLICT DO NOTHING"]
    E -- "0 filas" --> DUP["200 · DUPLICADO · no se toca nada"]
    E -- "1 fila" --> F["SELECT orden FOR UPDATE<br/>(serializa eventos de la misma orden)"]
    F --> G{"¿Tipo y monto?"}
    G -- FALLIDO --> H["pago FALLIDO (solo si estaba EN_PROCESO)"]
    G -- "monto distinto" --> I["REVISION_MANUAL"]
    G -- "EXITOSO, monto OK" --> J["SAVEPOINT · re-capturar asientos"]
    J -- "todos" --> K["VENDIDO · PAGADA · entradas · outbox"]
    J -- "falta alguno" --> L["ROLLBACK TO SAVEPOINT<br/>REEMBOLSO_REQUERIDO · liberar asientos"]
    H & I & K & L --> Z["COMMIT · 200"]
```

- **El caso de 5 copias a la vez** (modo `DUPLICAR` del simulador): las 5 hacen el INSERT. La primera inserta; las otras 4 chocan con el UNIQUE y **esperan** a que la primera termine. Si la primera hace COMMIT, las 4 reciben "0 filas" → `DUPLICADO`. Si la primera hiciera ROLLBACK, una de las 4 inserta y procesa. **El evento ni se pierde ni se procesa dos veces.**
- **Siempre 200** si la firma es válida, también a los duplicados. Con un 4xx/5xx el proveedor seguiría reintentando para siempre.
- **El SAVEPOINT** permite deshacer solo los asientos sin perder la fila de `webhook_eventos`. Si se perdiera, un reenvío volvería a procesar el evento.
- **Los UPDATE de estado son condicionales** (`WHERE estado IN ('PENDIENTE_PAGO','EXPIRADA')`, `estado <> 'CONFIRMADO'`): repetirlos no cambia nada. Así, un FALLIDO que llega **después** de un EXITOSO no deshace la venta (P-05).

#### 4) Outbox + Worker: el email no sale dos veces

- **Outbox transaccional** (`apps/api/src/outbox/registrar.ts`, ADR-0005): la fila "hay que mandar las entradas de la orden X" se inserta **en la misma transacción** que el pago. COMMIT → la tarea existe. ROLLBACK → desaparece con todo lo demás. Así se evita la **doble escritura** (guardar en la base y después en una cola: si lo segundo falla, el email nunca sale).
- **El Worker procesa "al menos una vez"** (`apps/worker/src/outbox/outbox.repositorio.ts`): reclama filas con `FOR UPDATE SKIP LOCKED` y les pone un *lease* (`reclamado_hasta = now() + 120 s`). Si muere, el lease vence y otro Worker la retoma.
- **El handler es idempotente** (`apps/worker/src/entradas/emitir-entradas.ts`): la tabla `envios_email` tiene PK `(orden_id, tipo)`. Primero hace `INSERT ... ON CONFLICT DO NOTHING` y lee el estado: si ya está `ENVIADO`, no genera nada.
- **Límite conocido y documentado** (ADR-0017): si el Worker muere **justo** entre que el servidor SMTP acepta el email y el `UPDATE ... ENVIADO`, ese email puede salir dos veces. Es un duplicado aceptado: molesta, pero no rompe nada (no crea una segunda entrada).

#### 5) Validación en puerta: cada entrada se usa una sola vez

- `apps/api/src/entradas/validaciones.service.ts`:
  ```sql
  UPDATE entradas e SET estado='USADA', usada_en=now(), usada_por=$validador
  FROM ordenes o
  WHERE e.id=$entrada AND o.id=e.orden_id AND o.evento_id=$evento AND e.estado='EMITIDA'
  RETURNING e.usada_en;
  ```
- Es un **CAS** (*compare-and-set*), el mismo patrón que la reserva. Con 10 escaneos simultáneos del mismo QR, 9 esperan el lock, re-evalúan el `WHERE` y ya no la encuentran EMITIDA: **1 VALIDA y 9 YA_USADA** (test A-06). La consulta que viene después solo explica **por qué** falló; ya no decide nada.

---

## 9. La reserva de 5 minutos (expiración)

**Problema:** Ana reserva y cierra la pestaña sin pagar. El asiento no puede quedar bloqueado para siempre.

**Solución en 3 capas** (ADR-0003):
1. **`expires_at`** en la orden y en cada asiento (`now()` de Postgres + 300 s, configurable con `RESERVA_TTL_SEGUNDOS`).
2. **Expiración perezosa:** la propia consulta de reserva trata como libre a un asiento `RESERVADO` vencido (`OR (estado='RESERVADO' AND expires_at < now())`). **No depende de ningún job.** También `GET /ordenes/:id` informa EXPIRADA si venció.
3. **Job de limpieza** `liberar-vencidas`: está diseñado (doc 04 §6) pero **todavía no implementado**. No hace falta para la correctitud gracias a la capa 2.

```mermaid
flowchart TD
    A["Reserva creada<br/>expires_at = ahora + 5 min"] --> B{"¿Pagó a tiempo?"}
    B -- Sí --> V["VENDIDO"]
    B -- No --> C["En la BD sigue RESERVADO<br/>pero ya cuenta como libre"]
    C --> F["Llega otro comprador:<br/>el UPDATE condicional lo toma"]
```

**¿Y si alguien paga tarde?** (re-captura, doc 04 §4.3) Si el webhook llega después de los 5 min, el sistema intenta volver a tomar **todos** los asientos de la orden. Si los consigue, se vende. Si otro ya tiene uno, la orden pasa a `REEMBOLSO_REQUERIDO`, **ningún asiento queda vendido a medias** y los suyos se liberan.

---

## 10. Tolerancia a fallos: ¿qué pasa si se cae X?

| Falla | Qué ve el usuario | Por qué no se rompe nada |
|---|---|---|
| **Se cae el Worker** | Compra normal y la orden queda PAGADA. El email llega cuando el Worker vuelve | La API solo escribe en `outbox`. Al volver, el Worker procesa lo pendiente (tests W-01 y W-02) |
| **Se cae una instancia de la API** | Sus peticiones en curso fallan y el reintento cae en otra instancia | No guarda estado en memoria. Si se cayó en medio de una transacción, Postgres hace ROLLBACK |
| **Se pierde la respuesta de la reserva** | Reintenta y recibe la misma orden | `Idempotency-Key` |
| **Webhook duplicado o desordenado** | Nada raro | `UNIQUE(proveedor, evento_externo_id)` + UPDATEs condicionales + `FOR UPDATE` sobre la orden |
| **Webhook falso** | — | 400: la firma HMAC no coincide y no se toca la BD |
| **El servidor de email falla** | El email tarda | La fila sigue pendiente y se reintenta al vencer el lease |
| **Redis se cae** | Nada (hoy) | Redis no está en el camino de la venta ni de la emisión (ADR-0017) |
| **Se cae Postgres** | Error: no se vende | **A propósito.** Es mejor no vender que vender dos veces (en CAP elegimos **C**, ver §14). El health check no toca la BD para que Fly no reinicie en bucle |
| **El reloj de un servidor está adelantado** | Nada | Todo usa `now()` de Postgres |
| **Un bug intenta emitir 2 entradas del mismo asiento** | Error 500 | El índice único parcial lo impide |

---

## 11. ¿Es escalable? Horizontal y vertical

**Sí, el backend escala en las dos direcciones.** La razón de fondo es una sola: **el estado no vive en el proceso de la API, vive en Postgres.**

### 11.1 Escalado horizontal (más máquinas): `fly scale count N`

```mermaid
flowchart LR
    U["Usuarios"] --> LB["Balanceador de Fly"]
    LB --> A1["API 1<br/>pool 10"] & A2["API 2<br/>pool 10"] & A3["API N<br/>pool 10"]
    A1 & A2 & A3 --> P["Supavisor (pooler)"] --> PG[("PostgreSQL<br/>decide quién gana")]
    W1["Worker 1"] & W2["Worker 2"] --> P
```

**Por qué funciona:**
1. **La API no tiene estado entre peticiones.** La sesión es un **JWT** que viaja en cada petición, así que cualquier máquina atiende a cualquier usuario y no hacen falta *sticky sessions*.
2. **La concurrencia la resuelve Postgres.** Si Ana cae en la API 1 y Beto en la API 2, los dos UPDATE llegan a la misma fila y Postgres serializa. Da igual si hay 1 o 10 instancias.
3. **Lo único "con memoria" en la API es el temporizador del simulador de pagos**, y es seguro con N instancias: reclama filas con `FOR UPDATE SKIP LOCKED` + lease, igual que el Worker. Dos instancias nunca despachan el mismo webhook.
4. **El Worker también escala:** con 2 o 3 Workers, `SKIP LOCKED` hace que cada uno tome filas **distintas** (test "dos Workers a la vez → conjuntos disjuntos").

### 11.2 Escalado vertical (máquinas más grandes): `fly scale vm` / `fly scale memory`

- Hoy: `shared-cpu-1x` con 256 MB. El propio `fly.api.toml` dice cuándo subir: *"si en reposo pasa de ~180 MB: `fly scale memory 512`"*.
- Lo que más se beneficia de más CPU es **argon2id** (cada login tarda unos 50 ms de CPU y usa bastante memoria a propósito, para que adivinar contraseñas sea caro).
- **Postgres también se escala primero en vertical** (un plan más grande en Supabase).

### 11.3 El límite real: Postgres y sus conexiones

- Cada instancia abre su propio pool de **10 conexiones**. Con N instancias son **N × 10**, y por eso se usa el **pooler de Supabase** en modo transacción (puerto 6543).
- Las transacciones son **cortas** (`maxWait` y `timeout` de 5 s) y **nunca** se espera al usuario ni al proveedor de pago con una transacción abierta.
- **Réplicas de lectura:** sirven para el catálogo, **nunca** para reservar. Una réplica con retraso mostraría un asiento como libre cuando ya no lo está (doc 06 §3).
- **Eventos distintos no compiten:** las filas de `asientos` de dos conciertos distintos no se bloquean entre sí.

### 11.4 Lo que dice el doc 06 sobre un evento grande (estimación, no medición)

Escenario: 15.000 asientos y ~30.000 personas en el Félix Capriles, con el 50 % llegando en el primer minuto (doc 06 §1):

| Operación | Pico estimado |
|---|---|
| Intentos de reserva | ~500–1.000 req/s |
| Reservas exitosas | ~7/s en promedio, ~50/s en el pico |
| Webhooks | ~5–20/s |

Conclusiones del doc 06: **las escrituras de reserva no son el problema** (Postgres hace miles de UPDATE por clave primaria por segundo con hardware dedicado). Lo difícil es la **"manada"** del minuto cero, y para eso está diseñada (no implementada) una **sala de espera virtual** que admite gente a ritmo controlado.

---

## 12. Pruebas: cuáles, por qué y resultados

### 12.1 La estrategia

```mermaid
flowchart BT
    U["Unitarias · 130 tests<br/>reglas, firma QR, firma del webhook, DTOs"]
    I["E2E / integración · 199 tests<br/>contra Postgres, Redis y Mailpit REALES"]
    D["Demo / carga<br/>scripts/carrera.mjs · Worker apagado · webhook duplicado"]
    U --> I --> D
```

**¿Por qué los tests de concurrencia NO usan mocks?** (doc 10 §1) Un mock de la base no tiene locks, ni aislamiento, ni re-evaluación del `WHERE`. Estaríamos probando nuestro mock y no Postgres. Por eso los e2e corren contra un Postgres de verdad, en local con Docker y en CI con *service containers*.

**TDD en concurrencia e idempotencia:** primero se escribe el test, se ve **en rojo** y después se implementa.

> **La lección más importante** (doc 10 §2.9): en la primera versión del test C-01, con `supertest` y el pool frío, **la versión ingenua (SELECT y después UPDATE) pasaba el test**, porque la primera petición llegaba sola mientras las demás abrían conexiones. Se cambió a `fetch` con conexiones ya abiertas y el pool lleno antes de disparar. Con eso, la versión ingenua falló con **10 ganadores de 50** (uno por conexión del pool), y el UPDATE condicional dio **1 y 49 en 10 de 10 corridas**.
> **Moraleja: un test de concurrencia que nunca viste en rojo no prueba nada.**

### 12.2 Resultados de la corrida del 28/10/2026 (local, Postgres 16 en Docker)

| Suite | Archivos | Tests | Resultado |
|---|---|---|---|
| Unitarias (`npm test`) — db | 1 | 6 | ✅ todos pasan |
| Unitarias — api | 13 | 110 | ✅ |
| Unitarias — worker | 2 | 14 | ✅ |
| E2E (`npm run test:e2e`) — db | 1 | 3 | ✅ |
| E2E — api | 9 | 185 | ✅ (40,9 s) |
| E2E — worker | 1 | 11 | ✅ (5,4 s) |
| **Total** | **27** | **329** | **✅ 0 fallas** |

> En el log aparecen algunos `ERROR` (por ejemplo, "falla simulada al insertar la grilla" o "5 intentos fallidos, se abandona"). Son **a propósito**: hay tests que provocan fallos para comprobar que el sistema se recupera.

Estos mismos tests corren en **GitHub Actions** en cada PR, y `main` está protegida: sin CI verde y 1 aprobación no se puede mergear.

### 12.3 Qué prueba cada test importante y por qué

**Concurrencia** (`apps/api/test/ordenes.e2e-spec.ts`):

| ID | Qué hace | Resultado esperado | Por qué importa |
|---|---|---|---|
| **C-01** | 50 compradores distintos por el mismo asiento, a la vez | **1 × 201 y 49 × 409** | Es la demo obligatoria: sin sobreventa |
| **C-02** | {1,2,3} y {3,4,5} a la vez, **100 rondas** | Como mucho una gana completa, **nunca reservas parciales** | Todo o nada (RN-03) |
| **C-03** | {1,2} y {2,1} a la vez, 100 rondas | Sin deadlock (< 5 s), sin 500. Medido: en 1 a 3 rondas de cada 100 pierden las dos (por `SKIP LOCKED`), y está bien | `ORDER BY id` = orden fijo de bloqueo |
| **C-04** | El asiento de una orden vencida, **sin** correr el job | Otro lo puede reservar | Expiración perezosa |
| **C-06** | 20 peticiones simultáneas con la **misma** `Idempotency-Key` | 20 × 201 con el **mismo** `ordenId` y 1 sola orden. Además: misma clave con otros asientos → 422, y la clave es por usuario | Idempotencia de la reserva |
| **C-07** | Una 2.ª orden pendiente en el mismo evento (también simultánea) | 409 `ORDEN_PENDIENTE_EXISTENTE` | RN-04 |
| **C-08** | Su orden anterior venció y el job no corrió | 201; la vieja queda EXPIRADA | RN-04 no bloquea de más |

**Pagos e idempotencia** (`apps/api/test/pagos.e2e-spec.ts`):

| ID | Qué hace | Resultado |
|---|---|---|
| **P-01** | El mismo webhook **×5 en paralelo** (también de punta a punta con el modo `DUPLICAR`) | 5 × 200, **1** registro, la orden PAGADA **una sola vez** |
| **P-02** | Firma inválida / sin cuerpo crudo | 400, nada cambia |
| **P-03** | Webhook tardío: a) los asientos siguen RESERVADO, b) ya están LIBRE, c) otra orden los tomó pero también venció | Re-captura de todos → PAGADA |
| **P-04** | Webhook tardío y **otra orden vigente** tiene uno de los asientos | REEMBOLSO_REQUERIDO, **ningún** VENDIDO, los suyos liberados |
| **P-05** | FALLIDO llega **después** de EXITOSO | La orden sigue PAGADA |
| **P-06** | Monto distinto | REVISION_MANUAL, 0 entradas |
| **P-07** | Dos eventos distintos del mismo cobro, en paralelo | 1 pago, 1 conjunto de entradas |
| — | Doble clic en "Pagar" (2 POST en paralelo) | La misma URL de pago |
| — | El proveedor no responde | 502 genérico y nada guardado |
| — | La API no responde al webhook | El simulador reintenta con backoff de 5 s, 30 s, 2 min y 10 min, y se rinde después del 5.º intento |

**Worker y outbox** (`apps/api/test/worker-apagado.e2e-spec.ts`, `apps/worker/test/outbox.e2e-spec.ts`):

| ID | Qué hace | Resultado |
|---|---|---|
| **W-01** | 3 compras con el Worker **apagado** | 3 órdenes PAGADAS y 3 filas pendientes en `outbox` |
| **W-02** | Se prende el Worker | 3 filas procesadas, 3 ENVIADO y 3 emails con PDF en Mailpit |
| **W-04** | **Dos Workers a la vez** | Toman conjuntos **disjuntos** de filas que juntos cubren las 10 |
| — | Filas bloqueadas por otro Worker sin COMMIT | Se saltan sin esperar |
| — | El Worker cae **después** de enviar y **antes** de marcar | Al reintentar, **ningún** email nuevo |
| **W-05** | SMTP caído | La fila sigue pendiente; cuando vuelve → 1 email |

**Puerta** (`apps/api/test/validaciones.e2e-spec.ts`):

| ID | Qué hace | Resultado |
|---|---|---|
| **A-06** | **10 escaneos simultáneos** del mismo QR | **1 VALIDA y 9 YA_USADA** |
| **A-05** | QR con el payload alterado / firmado con otra clave | INVALIDA |
| **A-03** | QR de otro evento | OTRO_EVENTO |

### 12.4 La carrera medida (ver §7)

| N | Resultado |
|---|---|
| 50 / 200 / 500 / 1000 | **Siempre 1 ganador**, el resto 409, 0 errores |

---

## 13. ¿Cuánta carga aguanta y cómo se prueba?

### 13.1 Lo que está medido

- **Contención sobre un asiento:** hasta **1000 peticiones simultáneas** contra 1 instancia local, con 1 ganador, 999 × 409 y 0 errores. La carrera duró 3,8 s (§7).
- **Más allá de eso, en una sola instancia, es estimación:** el límite práctico lo pone el pool de 10 conexiones + el `maxWait` de 5 s. Pasado ese punto saldrían algunos 500 (nunca sobreventa).

### 13.2 Lo que NO está medido todavía (hay que decirlo con honestidad)

- Latencia desde Cochabamba a Fly `gru` (la tabla de doc 07 §2 y doc 10 §2.7 está vacía).
- Rendimiento con asientos **distintos** (reservas por segundo sin contención).
- La carrera contra **Fly + Supabase** de verdad, con 2 instancias.

### 13.3 Cómo probarlo (los comandos)

```bash
# 1. Infra local
docker compose up -d --wait
npm run build -w @entradas/shared -w @entradas/db
npm run db:deploy -w @entradas/db
npm run seed

# 2. Todos los tests
npm test            # unitarios
npm run test:e2e    # contra Postgres, Redis y Mailpit reales

# 3. La carrera (con la API corriendo: npm run dev -w @entradas/api)
npm run demo:carrera                 # 50 por defecto
npm run demo:carrera -- --n 500      # el máximo del script

# 4. Contra el despliegue en Fly
npm run demo:carrera -- --base-url https://<app>.fly.dev --password '<SEED_PASSWORD>'
```

**Para medir de verdad en Fly** (plan del doc 10 §2.7):
1. `fly scale count 2` y repetir la carrera: comprobar en `fly logs` que las peticiones llegaron a **las dos** máquinas y que igual gana 1.
2. Una herramienta de carga (k6 o autocannon, **todavía no están en el repo**) contra `POST /ordenes` con asientos **distintos**: 50 req/s durante 60 s, anotando p50/p95/p99.
3. Repetir sobre **un asiento caliente** para medir cuánto tarda el 409.
4. Subir la cantidad hasta que aparezcan 500 o timeouts: ese es el techo de esa configuración. Después probar con más instancias o con una máquina más grande y comparar.

### 13.4 Las otras demos obligatorias (README, "Guion de la demo")

| Demo | Cómo se hace | Qué se ve |
|---|---|---|
| **Webhook duplicado** | Pagar con el modo "Aviso repetido" (`DUPLICAR`) ×5 | En el log: 1 `PAGADA` y 4 `DUPLICADO`. En SQL: 1 entrada por asiento (no 5) y 1 fila en outbox |
| **Worker apagado** | Ctrl+C al Worker, 2 o 3 compras, `SELECT ... FROM outbox WHERE publicado_en IS NULL`, prender el Worker | Las compras salen PAGADAS. Al volver, los emails llegan a Mailpit |
| **Puerta** | Validar el mismo QR dos veces / alterado / de otro evento | VALIDA → YA_USADA / INVALIDA / OTRO_EVENTO |

---

## 14. Conceptos de sistemas distribuidos que se demuestran

| Concepto | Dónde aparece en YaKache |
|---|---|
| **Fuente única de verdad** | Postgres decide asientos, órdenes y entradas. Redis nunca |
| **Compare-and-set (UPDATE condicional)** | `UPDATE ... WHERE estado='LIBRE'` (reserva) y `WHERE estado='EMITIDA'` (puerta) |
| **Condición de carrera check-then-act** | El ejemplo de Ana y Beto (§6) |
| **Lease / lock lógico con TTL** | `RESERVADO` + `expires_at` (5 min). `outbox.reclamado_hasta` (120 s) |
| **Expiración perezosa** | La consulta trata como libre lo vencido, sin esperar a un job |
| **Idempotent receiver** | `webhook_eventos`, `Idempotency-Key`, `envios_email` |
| **Al menos una vez + idempotencia = exactamente una vez** | Webhooks y Worker |
| **Transactional outbox** | Pago y tarea en la misma transacción |
| **Competing consumers** | Varios Workers con `SKIP LOCKED` |
| **Bulkhead (compartimentos)** | El Worker es otro proceso: un email lento no frena las ventas |
| **Escalado horizontal sin estado** | JWT + estado en Postgres → `fly scale count N` |
| **Defensa en profundidad** | UPDATE condicional + UNIQUE parcial + CHECK |
| **Firma digital** | JWT (HMAC), webhook (HMAC) y QR (Ed25519) |
| **Relojes** | Solo `now()` de Postgres, para evitar el *clock skew* entre máquinas |
| **Degradación elegante** | Sin WebSocket → polling. Sin Worker → se vende igual |
| **Saga** (explicada, no usada) | Es lo que haría falta con microservicios: justifica el monolito |

### Teorema CAP aplicado (doc 08 §3)

Ante una **partición de red** hay que elegir entre **Consistencia** y **Disponibilidad**:

| Parte | Elige | Ejemplo |
|---|---|---|
| Reserva y venta | **C** | Si la API no llega a Postgres, no vende. **Mejor no vender que vender dos veces** |
| Mapa en el navegador | **A** | Se muestra el último estado conocido. Un mapa con 5 s de atraso es aceptable porque la base decide al reservar |
| Email | **A** (consistencia eventual) | Llega más tarde |
| Puerta | **C** | Sin conexión no se marca USADA |

---

## 15. Estado real: qué está hecho y qué no

**Hecho en `main`** (CLAUDE.md, 27/10/2026, y verificado en el código):
- Auth propia: registro, login, JWT con rol, guards `@Publico` / `@Roles`.
- Catálogo: crear evento con una o varias zonas en una transacción, publicar, listar por ciudad, mapa REST, recintos.
- Panel del organizador (`/organizador`): activar la cuenta, crear y publicar eventos, y ver las ventas.
- Fotos y descripción del evento: subida directa a Cloudinary con permiso firmado y borrado por el Worker (ADR-0019).
- Cancelar o eliminar eventos según tengan compras, sin carreras con las reservas; los que ya pasaron salen solos del inicio (ADR-0020).
- Reserva atómica `POST /ordenes` con `Idempotency-Key` y `GET /ordenes/:id`.
- Pago con el simulador + webhook firmado e idempotente, con los modos OK, RECHAZO, DUPLICAR, DEMORA y DESORDEN.
- Worker: outbox → QR Ed25519 + PDF + email.
- `POST /validaciones` con CAS.
- Web mínima (catálogo, mapa, orden, validador) y el script `carrera.mjs`.
- CI con tests contra servicios reales y protección de `main`.
- Despliegue de la API en Fly (`fly.api.toml`, una máquina).

**Pendiente o recortado (decirlo con naturalidad si preguntan):**

| Cosa | Estado | Por qué no afecta la correctitud |
|---|---|---|
| WebSocket (Socket.IO) | Recortado: la web usa **polling cada 5 s** | La base decide al reservar. El mapa es solo una vista |
| Job `liberar-vencidas` y `DELETE /ordenes/:id` | Pendientes | La expiración perezosa ya libera en la consulta |
| Rate limit con Redis | Pendiente (el doc 06 §5 lo describe como "implementado", pero está desactualizado) | — |
| BullMQ | Diferido (ADR-0017) | El outbox con lease ya da "al menos una vez" |
| `/metrics`, panel `/admin/demo`, "Mis entradas", PDF por la API, Stripe test | Pendientes | — |
| Asignación de validadores por evento | Recortada: el validador elige el evento | — |
| Despliegue del Worker en Fly | Falta `fly.worker.toml` y su Dockerfile | — |
| Mediciones de latencia desde Cochabamba | Sin hacer | — |

---

## 16. Preguntas probables del jurado (con respuesta)

**"¿Qué pasa si dos personas compran el mismo asiento al mismo tiempo?"**
Las dos peticiones hacen `UPDATE asientos ... WHERE estado='LIBRE'`. Postgres bloquea la fila para la primera; la segunda, con `SKIP LOCKED`, no la ve como candidata y recibe 0 filas. La primera recibe 201 y la segunda 409. Lo probamos con 50, 200, 500 y 1000 a la vez: siempre gana 1.

**"¿Y si esas dos peticiones caen en servidores distintos?"**
Da igual. Ningún servidor decide: decide la base, que es única. Por eso podemos tener N servidores.

**"¿Por qué no usaron Redis para bloquear el asiento?"**
Porque serían dos fuentes de verdad, y un lock con TTL falla si el proceso se pausa más que el TTL (los dos creerían tener el lock). Para hacerlo seguro hace falta un *fencing token* que verifique la base, o sea, se termina usando la base igual.

**"¿Por qué no bloqueo pesimista?"**
Porque el usuario tarda minutos en pagar. Mantener una transacción abierta todo ese tiempo ocuparía una conexión por comprador, y los demás quedarían esperando. Nuestro "lock" es el estado RESERVADO + `expires_at`: dura 5 minutos y no ocupa conexiones.

**"¿Qué es la idempotencia y dónde la tienen?"**
Que repetir una operación no cambie el resultado. Está en 5 lugares: la reserva (`Idempotency-Key`), el inicio del pago (un pago EN_PROCESO por orden), el webhook (`UNIQUE(proveedor, evento_externo_id)`), el Worker (`envios_email`) y la puerta (`WHERE estado='EMITIDA'`). Siempre con una restricción de la base, nunca con un `if`.

**"¿Qué pasa si el webhook llega 5 veces?"**
El primero inserta en `webhook_eventos` y procesa. Los otros 4 chocan con el UNIQUE, esperan al primero y responden 200 sin hacer nada. Resultado: 1 orden pagada y 1 entrada por asiento (test P-01 y la demo con el modo DUPLICAR).

**"¿Y si se cae el Worker?"**
La API sigue vendiendo, porque solo escribe una fila en `outbox` dentro de la misma transacción del pago. Cuando el Worker vuelve, la reclama y manda los emails. Si se cae a la mitad, el lease de 120 s vence y otro Worker la retoma.

**"¿Por qué no microservicios?"**
Porque reservar el asiento y crear la orden tiene que ser una transacción ACID. Con microservicios necesitaríamos una saga con compensaciones, más latencia y más costo. El monolito escala igual en horizontal, y el cuello de botella (Postgres) no desaparecería con microservicios. Los módulos están separados, así que se podría partir después.

**"¿Es escalable? ¿Horizontal o vertical?"**
Las dos. Horizontal porque la API no tiene estado (JWT + Postgres): `fly scale count N`. Vertical con `fly scale vm` / `fly scale memory`. El límite es Postgres (conexiones y CPU), que se mitiga con el pooler, transacciones cortas, más tamaño de BD y réplicas de lectura solo para el catálogo.

**"¿Cuánto aguanta?"**
Medido: 1000 peticiones simultáneas por el mismo asiento en 1 instancia local, 1 ganador y 0 errores, en 3,8 s. No medimos todavía el rendimiento en Fly ni con asientos distintos; tenemos el plan para hacerlo (§13). El diseño para un estadio de 15.000 asientos agrega más instancias y una sala de espera virtual.

**"¿Qué pasa si alguien paga cuando su reserva ya venció?"**
Re-captura: si todos sus asientos siguen disponibles, se le venden. Si otro ya tomó uno, no se vende nada a medias: la orden pasa a REEMBOLSO_REQUERIDO y se liberan los demás.

**"¿Cómo saben que sus tests de concurrencia sirven?"**
Porque los vimos fallar. Con la versión ingenua (SELECT y después UPDATE) el test dio 10 ganadores de 50, y con el UPDATE condicional, 1 de 50 en 10 de 10 corridas. Y corren contra Postgres real, no contra mocks.

**"¿Por qué el QR no tiene el nombre del comprador?"**
Por privacidad: solo lleva IDs opacos firmados con Ed25519. La firma impide falsificarlo, y la base decide si ya se usó.

**"¿Cómo manejan la hora si los servidores tienen relojes distintos?"**
Todas las comparaciones de tiempo usan `now()` de Postgres, nunca la hora de la API. El contador del navegador es solo visual.

**"¿Qué eligen en CAP?"**
Consistencia para la venta (sin base, no se vende) y disponibilidad para el mapa y el email.

---

## 17. Mapa: dónde está cada cosa en el código

| Tema | Archivo |
|---|---|
| Reserva atómica | `apps/api/src/inventario/inventario.service.ts` → `reservar()`, `recapturar()` |
| Orden + `Idempotency-Key` | `apps/api/src/ordenes/ordenes.service.ts`, `clave-idempotencia.ts` |
| Pago y webhook idempotente | `apps/api/src/ordenes/pagos/pagos.service.ts`, `webhooks.controller.ts` |
| Simulador de pagos | `apps/api/src/simulador-pagos/` |
| Outbox (escritura) | `apps/api/src/outbox/registrar.ts` |
| Outbox (lectura, lease) | `apps/worker/src/outbox/outbox.repositorio.ts`, `outbox.procesador.ts` |
| Email idempotente + PDF + QR | `apps/worker/src/entradas/emitir-entradas.ts` |
| Validación en puerta (CAS) | `apps/api/src/entradas/validaciones.service.ts` |
| Esquema, UNIQUE y índices parciales | `packages/db/prisma/schema.prisma` + `migrations/` |
| Despliegue en Fly | `fly.api.toml`, `apps/api/Dockerfile` |
| CI | `.github/workflows/ci.yml` |
| Carrera | `scripts/carrera.mjs` |
| Tests de concurrencia | `apps/api/test/ordenes.e2e-spec.ts` |
| Tests de pagos | `apps/api/test/pagos.e2e-spec.ts` |
| Tests del Worker | `apps/api/test/worker-apagado.e2e-spec.ts`, `apps/worker/test/outbox.e2e-spec.ts` |

**Para profundizar:** `docs/04` (concurrencia), `docs/05` (comunicación e idempotencia), `docs/06` (carga), `docs/07` (despliegue), `docs/08` (patrones y CAP), `docs/10` (pruebas) y `docs/adr/`.

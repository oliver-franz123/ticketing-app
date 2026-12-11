# 07 — Despliegue

> **Datos verificados el 16/10/2026** con las páginas oficiales de cada proveedor (fuentes al final). **Fly.io y Vercel se volvieron a verificar el 26/10/2026 (T3)**: los precios de Fly en `gru` resultaron más altos de lo estimado (ver §3 y §4).
> **Presupuesto acordado:** hasta ~US$5–10/mes durante las semanas de demo.

## 1. Diagrama de despliegue

```mermaid
flowchart TB
    subgraph Usuarios["Bolivia (Cochabamba, La Paz, Santa Cruz...)"]
        M["Celular 4G / PC"]
        V["Celular del validador"]
    end

    subgraph Vercel["Vercel · CDN global"]
        FE["Next.js<br/>&lt;proyecto&gt;.vercel.app<br/>(opcional: app.&lt;dominio&gt;)"]
    end

    subgraph Fly["Fly.io · región gru (São Paulo) · red privada 6PN"]
        direction TB
        LB["Proxy Fly (TLS)<br/>&lt;app-api&gt;.fly.dev<br/>(opcional: api.&lt;dominio&gt;)"]
        API1["api · máquina 1<br/>shared-cpu-1x"]
        API2["api · máquina 2<br/>(para demo multi-instancia)"]
        WK["worker · máquina 1<br/>sin puerto público"]
        RDS[("redis · máquina + volumen<br/>AOF activado<br/>solo red privada")]
        SIM["Simulador de pagos<br/>módulo SimuladorPagos dentro<br/>de la API NestJS (no es otra máquina)"]
    end

    subgraph Supabase["Supabase · sa-east-1 (São Paulo)"]
        POOL["Supavisor (pooler)"]
        PG[("PostgreSQL")]
    end

    STR["Stripe (modo test)<br/>OPCIONAL"]
    RES["Resend<br/>(dominio verificado: opcional)"]
    GH["GitHub Actions<br/>CI + deploy"]

    M -- HTTPS --> FE
    M -- "HTTPS + WSS" --> LB
    V -- HTTPS --> FE
    LB --> API1 & API2
    API1 & API2 -- "redis.internal" --> RDS
    WK -- "redis.internal" --> RDS
    API1 & API2 & WK -- "TLS · puerto 6543" --> POOL --> PG
    API1 & API2 -. "contiene" .- SIM
    SIM -- "webhook HTTPS real<br/>(API_PUBLIC_URL)" --> LB
    STR -. "webhook HTTPS (opcional)" .-> LB
    WK -- "API HTTPS" --> RES
    GH -- "flyctl deploy" --> Fly
    GH -. "integración Git" .-> Vercel
    style STR stroke-dasharray: 5 5
```

> **Estado en la semana 1 (T3):** en Fly corre **una sola máquina `api`** (256 MB). El Worker, Redis y la segunda instancia de la API del diagrama se suman en las semanas 3 y 4, después de revisar el presupuesto (§4).

## 2. Regiones más cercanas a Bolivia (verificado)

| Servicio | ¿Tiene Sudamérica? | Región elegida | Comentario |
|---|---|---|---|
| **Fly.io** | ✅ `gru` São Paulo | `gru` | Única plataforma de cómputo de la lista con región en Sudamérica |
| **Supabase** | ✅ `sa-east-1` São Paulo | `sa-east-1` | Misma ciudad que Fly `gru`: latencia API↔BD de pocos ms |
| **Vercel** | ✅ `gru1` São Paulo (región de funciones) | CDN global + funciones en `gru1` si el plan lo permite (verificar en Hobby) | Las funciones van por defecto a `iad1` (Washington). Casi todo lo nuestro es estático o SSR liviano |
| **Render** | ❌ Oregon, Ohio, Virginia, Frankfurt, Singapur | — | Lo más cercano es Virginia/Ohio |
| **Railway** | ❌ US West, US East (Virginia), EU West (Ámsterdam), SE Asia (Singapur) | — | Lo más cercano es US East |
| **Upstash** | No confirmado en la página de precios | — | No pudimos verificar `sa-east-1`. Ver la consola |
| **Resend** | N/A (API) | — | La latencia del email no importa: es asíncrono |

**Por qué importa la región:** la latencia de red desde Bolivia a São Paulo suele ser bastante menor que a Virginia (EE. UU.). **Mídanla** desde Cochabamba en la semana 1 con el procedimiento de §10.4 y anoten el resultado aquí y en doc 10.

| Medición (mediana de 20, desde Cochabamba) | Fibra/wifi | 4G |
|---|---|---|
| RTT TCP al edge de Fly (`time_connect`) | ___ ms | ___ ms |
| Petición completa a `gru` (`time_starttransfer − time_appconnect`) | ___ ms | ___ ms |
| Región del edge (sufijo de `fly-request-id`) | ___ | ___ |
 Cada reserva, cada delta del WS y cada reconexión pagan esa latencia de ida y vuelta.

Más importante todavía: **API y BD en la misma región.** Una reserva hace 2–4 consultas. Si la API está en Virginia y la BD en São Paulo, cada consulta cruza el continente.

## 3. Free tiers y precios verificados

| Proveedor | Plan | Qué incluye (oficial) | Trampa para nuestro caso |
|---|---|---|---|
| **Vercel** | Hobby (gratis) | 100 GB de transferencia, 1M de invocaciones, 4 h de CPU activa, duración máx. de 300 s (re-verificado 26/10/2026) | **Solo uso personal no comercial.** Cobrar a visitantes = uso comercial. Sirve para el proyecto universitario. Producción necesita Pro. No está documentado si Hobby puede elegir `gru1`: hoy la web es estática y no le afecta |
| **Fly.io** | Pago por uso | **Sin free tier ni crédito mensual para organizaciones nuevas.** Prueba de 2 h de máquina o 7 días. **No hay tope de gasto.** (re-verificado 26/10/2026) | Requiere tarjeta. `gru` cuesta **1,615×** el precio de Ashburn: `shared-cpu-1x` 256 MB = **US$3,54/mes** (Ashburn US$2,19). 512 MB en `gru` ≈ US$5,96 (cálculo propio con el multiplicador; Fly no lo publica). IPv4 compartida e IPv6 gratis; IPv4 dedicada US$2/mes. Salida a Internet desde Sudamérica US$0,04/GB. Volúmenes US$0,15/GB/mes |
| **Supabase** | Free | 500 MB de BD, 5 GB de egress, **2 proyectos activos**, región São Paulo | **Se pausa tras 1 semana de inactividad.** Entrar al panel antes de la demo. Free no lista límites de conexiones directas: usar el pooler |
| **Railway** | Trial / Free / Hobby | Trial: US$5 únicos. Free: US$1/mes (0,5 GB RAM por servicio). Hobby: US$5/mes con US$5 de uso incluido | Sin región en Sudamérica. El Free de US$1 no alcanza para API + Worker + Redis 24/7 |
| **Render** | Free | 750 h/mes por workspace. Se duerme tras 15 min sin tráfico (incluye mensajes WS). Arranque de ~1 min. Postgres gratis de 1 GB que **expira a los 30 días**. Key Value en memoria (**pierde datos al reiniciar**) | Sin workers gratis. Un arranque en frío de ~1 min en plena demo es fatal |
| **Upstash Redis** | Free | 256 MB, **500K comandos/mes**, 10 GB de ancho de banda | **BullMQ consulta Redis constantemente aunque no haya jobs** (lo advierte la doc de Upstash). Hay usuarios que agotaron la cuota en reposo. **No apto** para BullMQ en el plan gratis |
| **Resend** | Free | **3.000 emails/mes, máx. 100/día**, 3 dominios, 30 días de logs | 100/día: en los ensayos de demo **no** usen emails reales masivos (usar Mailpit en local) |
| **SendGrid** | — | **Retiró el plan gratis en 2025.** Ahora es una prueba de 60 días | Descartado |
| **Simulador de pagos** | Propio | Módulo dentro de la API NestJS: no es otro servicio ni otra máquina, **sin costo extra** | Es el proveedor principal de la demo (ADR-0015) |
| **Stripe** (opcional) | Modo test | Solo si se puede abrir la cuenta de test desde Bolivia (prueba T11 de la semana 1) | Bolivia **no** figura entre los países con cuenta Stripe y el registro pide un país soportado. Nunca modo live. Ver doc 13 |

## 4. Elección final

**Problema:** queremos baja latencia para Bolivia, API + Worker + Redis **siempre encendidos** (sin arranques en frío en la demo), y un presupuesto de ≤ US$10/mes.

**Opciones:**
1. **Fly.io `gru`** (API + Worker + Redis) + Supabase `sa-east-1` + Vercel + Resend.
2. **Railway Hobby** (API + Worker + Redis, US East) + Supabase + Vercel + Resend.
3. Todo gratis: Render (API) + Upstash (Redis) + Worker local.

**Elección:** **opción 1**, con la **opción 2 como plan B** si la tarjeta o el costo de Fly dan problemas.

**Por qué:**
- Fly es la única plataforma con cómputo en São Paulo, en la **misma ciudad** que Supabase increible no .
- Redis en Fly dentro de la **red privada**: sin límites por comando (BullMQ consume en reposo), sin exponer Redis a Internet y con latencia mínima.
- Varias máquinas de la API en una línea (`fly scale count 2`): demostramos el WebSocket multi-instancia de verdad.
- La opción 3 se descarta: los arranques en frío de Render, la cuota de comandos de Upstash y un Worker en la laptop de alguien hacen la demo frágil.

**Lo que cambió respecto a lo asumido (26/10/2026):** estimamos la arquitectura completa en ~US$5–10/mes, pero con los precios reales de `gru`:

| Configuración | US$/mes aprox. |
|---|---|
| **T3 (semana 1):** 1 × api 256 MB, siempre encendida, sin IP dedicada | **~3,6** |
| Arquitectura de §1: api + worker + redis (3 × 256 MB) + volumen de 1 GB | ~10,8 |
| La misma con 2 instancias de la API (demo multi-instancia) | ~14,3 |

- **T3 entra holgada en el presupuesto.** La arquitectura completa **lo supera**, y eso hay que decidirlo antes de la semana 3 (no en T3). Opciones que conviene evaluar: la segunda instancia de la API solo durante los ensayos y la demo (`fly scale count 2` y después `1`, se paga por segundo); `auto_stop_machines = "suspend"` en las semanas sin demo; o sumar el Worker solo cuando haya jobs reales (semana 4).
- **Fly no tiene tope de gasto:** revisen el panel de facturación cada semana y configuren alertas de uso si la cuenta lo permite.

**Plan B (Railway):** misma arquitectura, región US East. Interfaz más simple y plantilla de Redis. Costo fijo de US$5 con US$5 de uso incluido. Se paga con latencia mayor desde Bolivia.

**Plan C (contingencia el día de la demo):** todo en una laptop con Docker. Los pagos usan el simulador (módulo de la API) con `API_PUBLIC_URL=http://localhost:3000`: el webhook va por HTTP a la propia API local, sin túneles ni cuentas externas. `stripe listen` solo hace falta si además se demuestra el adaptador opcional de Stripe. Debe estar ensayado.

## 5. URLs y dominio (el dominio propio es opcional)

**Por defecto se usan las URL gratuitas** que dan las plataformas, sin comprar nada:

| Servicio | URL por defecto | Para |
|---|---|---|
| Frontend | `https://<proyecto>.vercel.app` | Next.js en Vercel |
| API + WebSocket | `https://<app-api>.fly.dev` (`wss://` para el WS) | Máquinas `api` en Fly, con TLS incluido |

**Variante opcional, con dominio propio:**

| Registro | Apunta a | Para |
|---|---|---|
| `app.<dominio>` | Vercel (CNAME) | Frontend |
| `api.<dominio>` | Fly (`fly certs add api.<dominio>`) | API + WebSocket |
| TXT/MX/CNAME de Resend (SPF, DKIM, DMARC) | Resend | Enviar a cualquier destinatario y que los emails **no caigan en spam** |

- Con las URL gratuitas, el frontend y la API quedan en **sitios distintos** (`vercel.app` y `fly.dev`). No es un problema: CORS se configura con `CORS_ORIGINS` y el JWT viaja en la cabecera `Authorization`, no en cookies. Con dominio propio, los subdominios del mismo dominio permitirían cookies *same-site* en el futuro (ADR-0009).
- Cambiar de una variante a la otra es **solo configuración**: `CORS_ORIGINS`, `API_PUBLIC_URL`, `NEXT_PUBLIC_API_URL` y `NEXT_PUBLIC_WS_URL`.

### Riesgo: el email podría exigir un dominio verificado

- **Riesgo:** sin dominio propio verificado, el proveedor de email (Resend) podría permitir enviar **solo a la dirección de la cuenta** (o desde una dirección de prueba), no a cualquier destinatario. Verificarlo en su documentación actual al configurar la cuenta. El comprador de la demo no recibiría su entrada por email.
- **Mitigación:**
  - **En desarrollo:** Mailpit (doc 07 §8). No usa Resend ni requiere dominio.
  - **En la demo:** enviar solo a correos del equipo (los compradores de la demo son cuentas del equipo), **o** comprar un dominio barato y verificarlo en Resend (SPF/DKIM) antes de la semana 4.
  - En cualquier caso, la entrada se ve en "Mis entradas" aunque el email no llegue: el email no es parte de la correctitud.

## 6. Variables de entorno

| Variable | Dónde | Ejemplo / nota | Secreto |
|---|---|---|---|
| `NODE_ENV` | api, worker | `production` | No |
| `APP_ROLE` | api, worker | `api` o `worker` (mismo build, distinto arranque) | No |
| `DATABASE_URL` | api, worker | Pooler de Supabase, modo transacción (`:6543`, `?pgbouncer=true&connection_limit=10`) | ✅ |
| `DIRECT_URL` | CI (migraciones) | Pooler en modo sesión (`:5432`) para `prisma migrate deploy` | ✅ |
| `REDIS_URL` | api, worker | `redis://:<pass>@<app-redis>.internal:6379` | ✅ |
| `JWT_SECRET` | api | ≥ 32 bytes aleatorios | ✅ |
| `JWT_EXPIRES_IN` | api | `60m` | No |
| `QR_SIGNING_PRIVATE_KEY` | **solo worker** | Ed25519 en PEM | ✅ |
| `QR_SIGNING_PUBLIC_KEY` | api | Ed25519 en PEM | No |
| `PAYMENT_PROVIDERS` | api | Adaptadores habilitados, p. ej. `simulador,stripe` (valores: `simulador` \| `stripe` \| `qr`) | No |
| `PAYMENT_PROVIDER_DEFAULT` | api | `simulador`: el proveedor de los pagos nuevos (`simulador` \| `stripe` \| `qr`). Debe estar incluido en `PAYMENT_PROVIDERS`, si no la API no arranca. Cada proveedor habilitado recibe sus webhooks en `POST /webhooks/pagos/:proveedor` | No |
| `STRIPE_SECRET_KEY` | api | `sk_test_...` (**nunca** `sk_live_`; la API se niega a arrancar si detecta `live`) | ✅ |
| `STRIPE_WEBHOOK_SECRET` | api | `whsec_...` | ✅ |
| `SIMULADOR_HABILITADO` | api | `true` en local y demo: monta el módulo `SimuladorPagos`. Con un proveedor real, `false` | No |
| `API_PUBLIC_URL` | api | `https://<app-api>.fly.dev` (opcional: `https://api.<dominio>`; local: `http://localhost:3000`). El simulador envía el webhook a esta URL | No |
| `SIMULADOR_WEBHOOK_SECRET` | api | Secreto de la firma HMAC-SHA256 del simulador (`t=<ts>,v1=…` sobre `<ts>.<rawBody>`) | ✅ |
| `RESEND_API_KEY` | worker | `re_...` | ✅ |
| `CLOUDINARY_URL` | api, worker | `cloudinary://<key>:<secret>@<nube>`. Opcional: vacía = sin subida de imágenes (ADR-0019) | ✅ |
| `EMAIL_FROM` | worker | Con dominio verificado: `Entradas <entradas@<dominio>>`. Sin dominio: la dirección de prueba que permita Resend (solo envía a correos del equipo, ver §5) | No |
| `CORS_ORIGINS` | api | `https://<proyecto>.vercel.app` (opcional: `https://app.<dominio>`) | No |
| `RATE_LIMIT_RESERVAS_IP` | api | `30` reservas/min por IP; **≥ `100` en el entorno de demo** (la carrera sale de una sola IP) | No |
| `RESERVA_TTL_SEGUNDOS` | api | `300` (en tests: `5`) | No |
| `SEED_PASSWORD` | `npm run seed` (local) | Contraseña de los 4 usuarios de prueba. **No va a Fly.** El script se niega a correr con `NODE_ENV=production` o contra Supabase salvo con `--permitir-remota` | ✅ |
| `TZ_DISPLAY` | api, worker, frontend | `America/La_Paz` | No |
| `NEXT_PUBLIC_API_URL` | frontend | `https://<app-api>.fly.dev` (opcional: `https://api.<dominio>`) | No |
| `NEXT_PUBLIC_WS_URL` | frontend | `wss://<app-api>.fly.dev` (opcional: `wss://api.<dominio>`) | No |

Reglas: los secretos van en `fly secrets set` / Vercel Env / GitHub Secrets, **nunca** en el repo. Se versiona un `.env.example` sin valores. El servidor corre con `TZ=UTC`.

- **`DIRECT_URL` nunca va a Fly.** Las migraciones corren en CI **antes** de `fly deploy` (§7), no con un `release_command`. La imagen no lleva el CLI de Prisma y la API en runtime solo conoce el pooler en modo transacción.
- **`JWT_SECRET` de producción es propio**, distinto del local y del de CI. Se genera dentro del mismo comando para que no quede en pantalla ni en archivos: `fly secrets set JWT_SECRET="$(openssl rand -base64 32)"`.
- Las variables que no son secretas (`NODE_ENV`, `CORS_ORIGINS`, `API_PUBLIC_URL`...) están en la sección `[env]` de `fly.api.toml`, versionadas.

## 7. CI/CD con GitHub Actions

```mermaid
flowchart LR
    PR["Pull Request"] --> L["lint + typecheck"]
    L --> U["tests unitarios"]
    U --> I["tests de integración<br/>Postgres + Redis como<br/>service containers"]
    I --> C["test de concurrencia<br/>50 → 1 ganador"]
    C --> B["build api/worker/web"]
    B --> OK{"¿merge a main?"}
    OK -- sí --> M["prisma migrate deploy<br/>(DIRECT_URL)"]
    M --> D1["fly deploy api"]
    M --> D2["fly deploy worker"]
    OK -- sí --> D3["Vercel: deploy automático"]
    D1 --> S["smoke test<br/>GET /health"]
```

| Paso | Detalle | Por qué |
|---|---|---|
| Service containers | `postgres:16` y `redis:7` en el job | Los tests de concurrencia **deben** correr contra un Postgres real. Un mock no tiene locks |
| Test de concurrencia obligatorio | Bloquea el merge si falla | Es la propiedad central del proyecto |
| Migraciones antes del deploy | Migraciones **compatibles hacia atrás** (añadir columnas, no renombrar en un solo paso) | Durante el deploy conviven la versión vieja y la nueva |
| Deploy por rama | `main` → producción de la demo. PR → Vercel preview | — |
| Protección de rama | `main` exige PR + CI en verde + 1 revisión | Trabajo en equipo |

### 7.1 Estado actual (T2, semana 1)

El CI ya existe en `.github/workflows/ci.yml`. Es la parte del diagrama de arriba que hoy se puede correr: todavía no hay test de concurrencia, build de las apps ni deploy.

- **Disparo:** `pull_request` hacia `main` y `push` a `main`.
- **Un solo job**, llamado **`lint, typecheck y tests`**. Ese nombre es el *status check* que exige la protección de `main`. Si se renombra el job, hay que volver a elegirlo en la protección.
- **Service containers:** `postgres:16` y `redis:7`, con healthcheck. Usan las mismas credenciales que `docker-compose.yml` (`entradas`/`entradas`).
- **Node** según `.nvmrc` (22), con caché de npm.
- **Permisos mínimos** (`contents: read`). Un push nuevo al mismo PR cancela la ejecución anterior (`concurrency`).

```mermaid
flowchart LR
    I["npm ci"] --> B["build<br/>shared + db"]
    B --> M["db:deploy<br/>(migraciones)"]
    M --> K["db:check<br/>(esquema = migraciones)"]
    K --> T["typecheck"]
    T --> L["lint"]
    L --> U["npm test<br/>(unitarios)"]
    U --> E["npm run test:e2e"]
```

| Variable | Valor en CI | Nota |
|---|---|---|
| `DATABASE_URL`, `DIRECT_URL` | `postgresql://entradas:entradas@localhost:5432/entradas` | Ambas apuntan al service container. No hay `.env` en CI: dotenv no pisa estas variables |
| `REDIS_URL` | `redis://localhost:6379` | Service container |
| `JWT_SECRET` | Texto fijo de ≥ 32 bytes en el workflow | **Solo de prueba.** Nunca va un secreto real en el workflow ni en `secrets.*` para el CI |
| `JWT_EXPIRES_IN`, `NODE_ENV`, `TZ` | `60m`, `test`, `UTC` | — |

**Simularlo en local** con una BD limpia y descartable en los puertos **5433** y **6380**, para no tocar los contenedores de `docker compose`:

```bash
docker run --rm -d --name ci-pg -e POSTGRES_USER=entradas -e POSTGRES_PASSWORD=entradas -e POSTGRES_DB=entradas -e TZ=UTC -p 5433:5432 postgres:16
docker run --rm -d --name ci-redis -p 6380:6379 redis:7
export NODE_ENV=test TZ=UTC JWT_EXPIRES_IN=60m \
  DATABASE_URL=postgresql://entradas:entradas@localhost:5433/entradas \
  DIRECT_URL=postgresql://entradas:entradas@localhost:5433/entradas \
  REDIS_URL=redis://localhost:6380 \
  JWT_SECRET=ci-secreto-de-prueba-no-usar-en-produccion-0123456789
npm ci
npm run build -w @entradas/shared -w @entradas/db
npm run db:deploy -w @entradas/db && npm run db:check -w @entradas/db
npm run typecheck && npm run lint && npm test && npm run test:e2e
docker stop ci-pg ci-redis
```

Las variables exportadas ganan sobre el `.env` local, porque dotenv no pisa lo que ya está definido.

> **Protección de `main`** (se configura en GitHub, en Settings → Branches, no en el código): exige PR con **1 aprobación** y el check **`lint, typecheck y tests` en verde**, sin bypass para administradores. Evidencia: el PR **#6** (T2) pasó en verde, y el PR **#7** (un test roto a propósito) quedó en rojo con el merge bloqueado.

## 8. Desarrollo local con Docker

Servicios del entorno local (se definen en la semana 1):

| Servicio | Imagen | Para |
|---|---|---|
| postgres | `postgres:16` | BD |
| redis | `redis:7` con AOF | Cola y pub/sub |
| mailpit | `axllent/mailpit` | Ver los emails sin gastar la cuota de Resend |
| stripe-cli | `stripe/stripe-cli` | `stripe listen --forward-to localhost:3000/webhooks/pagos/stripe` |
| bull-board | dentro de la API en `/admin/colas` (protegido por rol) | Ver la cola en la demo |
| api, worker, web | Se corren con `npm run dev` fuera de Docker (más rápido para desarrollar) | — |

## 9. Observabilidad mínima

- **Logs:** JSON con `pino`, con `requestId`, `ordenId`, `eventoId` y `instancia` (`FLY_MACHINE_ID`). Se ven con `fly logs`.
- **Métricas:** endpoint `/metrics` (formato Prometheus) con:
  - `reservas_total{resultado="ok|conflicto|rate_limited"}`
  - `webhooks_total{resultado="nuevo|duplicado|firma_invalida"}`
  - `cola_jobs{cola, estado}` · `ws_conexiones{instancia}` · `http_request_duration_seconds`
- **Panel de demo:** página `/admin/demo` en el frontend que consulta `/metrics` cada 2 s y muestra contadores grandes. Grafana **no aporta lo suficiente** para el esfuerzo en 6 semanas: es opcional si sobra tiempo.

## 10. Despliegue de T3 (semana 1)

**Problema:** publicar `GET /health` en `*.fly.dev` y la web en `*.vercel.app`, con el menor costo posible y sin que el primer deploy falle por causas ajenas a Fly.

**Archivos:** `apps/api/Dockerfile` (contexto = raíz del monorepo), `.dockerignore`, `fly.api.toml` (raíz) y `apps/web/vercel.json`.

### 10.1 Imagen y máquina

- **Dockerfile multi-stage** sobre `node:22-bookworm-slim` (glibc: los binarios precompilados de argon2 se prueban sobre todo ahí). Construye en el mismo orden que el build de la raíz, **shared → db (`prisma generate` + `tsc`) → api**, y la imagen final copia solo los `dist` y las dependencias de runtime.
- **Trampa encontrada:** `npm ci --omit=dev` igual instalaba el CLI de `prisma`, `typescript` y `effect` (~270 MB). En el lockfile figuran como `devOptional` (dev en `db` y peer opcional de `@prisma/client`), y npm solo los descarta con `--omit=dev --omit=optional`. Con eso, la imagen bajó de 187 MB a **116 MB comprimida**.
- **¿Alcanzan 256 MB?** Medido en local con `docker run -m 256m`: **~89 MiB en reposo** y **165–189 MiB con 6 logins simultáneos** (argon2id de 19 MiB cada uno; RSS del proceso con pico de 214 MiB). **Alcanza para T3, pero con poco margen.** Por eso `fly.api.toml` agrega `swap_size_mb = 512` (un pico se vuelve lentitud, no un OOM kill) y `--max-old-space-size=180`. Si en Fly el uso en reposo pasa de ~180 MB (cuando lleguen Socket.IO y BullMQ), se sube con `fly scale memory 512` (≈ US$6/mes).
- **Health check:** `GET /health` cada 15 s, con 2 s de timeout y 20 s de gracia. No consulta la BD a propósito: si Supabase falla, Fly no reinicia la máquina en bucle.
- **Concurrencia del proxy:** Fly limita por defecto a 25 conexiones por máquina. Se subió a `soft_limit = 200`/`hard_limit = 250` peticiones para que la carrera de 50 llegue entera a la API.
- **CORS:** `CORS_ORIGINS` (lista separada por comas) en `[env]`. Sin la variable no se permite ningún origen externo.

### 10.2 Paso 0: Supabase migrada y probada antes del primer `fly deploy` (puerta de T6)

La API hace `$connect` al arrancar: si `DATABASE_URL` está mal, la máquina entra en bucle de reinicios y no se sabe si el problema es Fly o Supabase. Por eso, **antes** de desplegar:

1. Crear `.env.supabase` en la raíz (está en `.gitignore`) con `SUPABASE_DATABASE_URL` (pooler `:6543`, modo transacción) y `SUPABASE_DIRECT_URL` (pooler `:5432`, modo sesión). **El `.env` local no se toca.**
2. Migrar desde local en un subshell. `dotenv` no pisa variables que ya existen en el entorno, así que `DIRECT_URL` apunta a Supabase solo dentro del paréntesis:
   ```bash
   ( set -a; . ./.env.supabase; set +a
     export DIRECT_URL="$SUPABASE_DIRECT_URL"
     npm run db:deploy -w @entradas/db && npm run db:check -w @entradas/db )
   ```
3. Correr la prueba de T6 (una consulta, una `$transaction` y un `$queryRaw` contra el pooler), con `DATABASE_URL="$SUPABASE_DATABASE_URL"` de la misma forma, y anotar el resultado en doc 11 §3.

### 10.3 Comandos (los corre el equipo, en este orden)

```bash
# 1. Vercel primero: su URL va en CORS_ORIGINS
#    Dashboard → Add New Project → importar el repo → Root Directory: apps/web
#    Variables (Production y Preview):
#      NEXT_PUBLIC_API_URL=https://entradas-api.fly.dev
#      NEXT_PUBLIC_WS_URL=wss://entradas-api.fly.dev
#    Deploy → anotar https://<proyecto>.vercel.app y ponerla en CORS_ORIGINS de fly.api.toml

# 2. Fly (NO usar fly launch: reescribe fly.toml)
fly auth login
fly apps create entradas-api
fly secrets set DATABASE_URL='<pooler :6543 de Supabase>' -a entradas-api --stage
fly secrets set JWT_SECRET="$(openssl rand -base64 32)" -a entradas-api --stage
fly secrets list -a entradas-api        # solo DATABASE_URL y JWT_SECRET (sin DIRECT_URL)
fly deploy -c fly.api.toml --ha=false   # --ha=false: 1 máquina (por defecto crea 2)

# 3. Verificar costo y salud
fly scale show -a entradas-api          # 1 × shared-cpu-1x 256 MB en gru
fly ips list -a entradas-api            # IPv4 "shared" + IPv6; si hay IPv4 dedicada: fly ips release <ip>
fly checks list -a entradas-api
curl -i https://entradas-api.fly.dev/health
curl -i -X OPTIONS https://entradas-api.fly.dev/health \
  -H "Origin: https://<proyecto>.vercel.app" -H "Access-Control-Request-Method: GET"
```

### 10.4 Medir el RTT desde Cochabamba

Lo mide un integrante que esté en Cochabamba, una vez con fibra/wifi y otra con 4G:

```bash
for i in $(seq 20); do
  curl -so /dev/null -w "%{time_connect} %{time_appconnect} %{time_starttransfer}\n" \
    https://entradas-api.fly.dev/health
done
curl -sI https://entradas-api.fly.dev/health | grep -i fly-request-id
```

- `time_connect` es el handshake TCP, ≈ **1 RTT hasta el edge de Fly**. Fly usa IPs *anycast*: la conexión entra por el edge más cercano, que puede no ser `gru`. El sufijo de `fly-request-id` dice cuál fue.
- `time_starttransfer − time_appconnect` es el tiempo de una petición completa: edge → máquina en `gru` → respuesta. Es lo que paga cada reserva.
- Anotar la **mediana** (y el p90) en la tabla de §2 y en doc 10.

## 11. Fuentes (consultadas el 16/10/2026; Fly y Vercel re-verificados el 26/10/2026)

- Stripe, países soportados: <https://stripe.com/global>
- Render, regiones: <https://render.com/docs/regions> · free: <https://render.com/docs/free>
- Railway, regiones: <https://docs.railway.com/reference/regions> · planes: <https://docs.railway.com/reference/pricing/plans>
- Fly.io, regiones: <https://fly.io/docs/reference/regions/> · precios: <https://fly.io/docs/about/pricing/> · precios por región (multiplicador de `gru`): <https://fly.io/pricing.md> · configuración de `fly.toml`: <https://fly.io/docs/reference/configuration/>
- Supabase, precios: <https://supabase.com/pricing> · regiones: <https://supabase.com/docs/guides/platform/regions>
- Upstash, precios Redis: <https://upstash.com/pricing/redis> · BullMQ en Upstash: <https://upstash.com/docs/redis/integrations/bullmq>
- Resend, precios: <https://resend.com/pricing>
- Vercel, límites: <https://vercel.com/docs/limits> · Hobby (actualizada el 14/09/2026): <https://vercel.com/docs/plans/hobby> · uso de funciones: <https://vercel.com/docs/functions/usage-and-pricing> · uso justo: <https://vercel.com/docs/limits/fair-use-guidelines> · regiones: <https://vercel.com/docs/regions>
- SendGrid, retiro del plan gratis: <https://www.twilio.com/en-us/changelog/sendgrid-free-plan>
- Consumo de BullMQ en Upstash (foro de Fly): <https://community.fly.io/t/pay-as-you-go-pricing-for-redis-databases/16253>

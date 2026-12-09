# ShoesProject

Tienda de venta de **fardos de zapatillas** (venta al por mayor).

```
shoesproject/
├── backend/    Quarkus 3.26 · Java 21 · Gradle · PostgreSQL · Flyway · JWT
└── frontend/   Angular 21 (standalone + signals) · Tailwind 4
```

## Plataforma multiempresa (SaaS)

Un solo backend y una sola base de datos atienden a muchas empresas (tiendas). Cada registro lleva `company_id` y
Hibernate filtra solo (`@Filter` automático en `shared/tenant`): una empresa nunca ve datos de otra.

| Quién | Entra con | Qué hace |
|-------|-----------|----------|
| **Superadmin** (dueño de la plataforma) | `superadmin@shoesproject.pe / super123` (`SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`) | Crea empresas con su admin, planes, renueva o suspende suscripciones; administra roles y menú |
| **Admin de una empresa** | el correo que le dio el superadmin | Todo lo de su empresa: ventas, caja, compras, SUNAT, usuarios, sucursales y datos de su tienda |
| **Cliente final** | sin cuenta | Compra en la tienda de la empresa: `/t/{slug}` (el frontend manda la cabecera `X-Store`) |

Al vencer el plan o al suspenderla, los usuarios de la empresa no pueden entrar y su tienda se oculta.
Los datos existentes quedaron en la empresa demo **ShoesProject** (`/t/shoesproject`, admin@shoesproject.pe / admin123).

## Backend

Arquitectura por módulos, cada uno con `application` (dto, mapper), `domain` (entities, repositories, services) e `infrastructure/web` (controllers):

| Módulo      | Qué hace                                                                 |
|-------------|--------------------------------------------------------------------------|
| `catalog`   | Categorías y fardos (código, calidad PRIMERA/SEGUNDA/MIXTO, peso, pares, precio, stock) |
| `customers` | Clientes (DNI / RUC)                                                     |
| `sales`     | Ventas con comprobante (boleta B###, factura F### solo a RUC, nota de venta) y correlativo por serie; precio negociado por línea, IGV desglosado, pagos mixtos al emitir y comprobante imprimible (A4 / ticket 80 mm). Descuenta stock al registrar y lo devuelve al cancelar |
| `security`  | Login JWT, usuarios con varios roles, y **accesos por rol** al menú (mismo modelo que el sistema UNMSM: `users`, `user_roles`, `roles`, `role_modules`, `modules`, `parent_modules`) |
| `store`     | Tienda en línea: pedidos web, reservas (48 h), consultas, seguimiento y asistente (chatbot) |
| `purchasing`| Proveedores, compras al contado o al crédito **en cuotas** (calendario mensual, quincenal o semanal, editable), pagos que se aplican a la cuota más antigua y calendario de cuotas por pagar |
| `inventory` | **Control por lotes** opcional por fardo (cada compra crea un lote con código y vencimiento; las salidas toman solas el lote que vence antes o el más antiguo, y se guarda a quién se vendió), **stock por sucursal** (`branch_stock`; `bales.stock` es el total), traslados entre sucursales, kardex valorizado (costo promedio ponderado), saldo inicial, ajustes, inventario valorizado y utilidad |
| `cash`      | Caja: apertura, cobros/pagos en efectivo, gastos e ingresos, arqueo por denominación y cierre |
| `accounting`| Asientos automáticos por detrás (PCGE) y **SUNAT del mes según el régimen de la empresa**: Nuevo RUS (cuota S/ 20 o S/ 50, Form. 1611), RER (IGV + 1.5 %), MYPE (IGV + 1 %, o 1.5 % pasadas las 300 UIT) y General (IGV + 1.5 %), con casillas, pasos y avisos de topes |
| `shared`    | `ApiResponse`, `PageResponse`, excepciones, manejador de errores y webhooks (n8n) |

### Contabilidad automática (régimen MYPE/General, IGV 18 %)

| Operación | Asiento |
|-----------|---------|
| Venta (precio con IGV) | 1212 / 40111 + 70111 |
| Costo de venta (kardex) | 6911 / 2011 |
| Cobro | 1011 (efectivo) o 1041 (banco, Yape…) / 1212 |
| Compra con factura | 6011 + 40111 / 4212 · destino 2011 / 6111 |
| Pago a proveedor | 4212 / 1011 o 1041 |
| Gasto de caja | 6xxx / 10 · destino 94 o 95 / 7911 |
| Merma / sobrante de inventario | 6591 / 2011 · 2011 / 7591 |
| Faltante / sobrante de caja | 6592 / 1011 · 1011 / 7592 |
| Saldo inicial del kardex | 2011 / 5011 |

Las anulaciones (pedido cancelado, compra anulada, cobro o pago anulado) generan un **asiento de extorno**; nada se borra.
El fondo inicial de caja y el capital de arranque se registran una vez con un asiento manual (ej. 1011 / 5011).

El esquema lo maneja **Flyway** (`src/main/resources/db/migration`); Hibernate solo valida.

### Levantar

```bash
# 1. Crear la base (una vez)
psql -U postgres -c "CREATE DATABASE shoesproject"

# 2. Generar llaves JWT (una vez; quedan fuera de git)
cd backend && ./generate-jwt-keys.sh

# 3. Arrancar en modo dev (JAVA_HOME -> JDK 21)
./gradlew quarkusDev
```

Variables opcionales: `STORE_LEGAL_NAME`, `STORE_RUC` (salen en el comprobante impreso), `DB_HOST`, `DB_PORT` (5432), `DB_NAME` (shoesproject), `DB_USERNAME`, `DB_PASSWORD`,
`ADMIN_EMAIL`, `ADMIN_PASSWORD`.

Al primer arranque se crea el usuario **admin@shoesproject.pe / admin123** (cámbialo con las variables).

- Swagger UI: http://localhost:8080/q/swagger-ui
- Health: http://localhost:8080/q/health

Tests (H2 en memoria, no necesitan PostgreSQL): `./gradlew test`

### Endpoints principales

| Método | Ruta                          | Acceso           |
|--------|-------------------------------|------------------|
| POST   | `/api/v1/auth/login`          | público          |
| GET    | `/api/v1/auth/me`             | autenticado      |
| GET    | `/api/v1/bales`, `/categories`| público (vitrina)|
| POST/PUT/DELETE | `/api/v1/bales`, `/categories` | ADMIN |
| *      | `/api/v1/customers`           | ADMIN, VENDEDOR  |
| GET/POST | `/api/v1/orders`            | ADMIN, VENDEDOR  |
| PATCH  | `/api/v1/orders/{id}/status`  | ADMIN, VENDEDOR  |
| GET / POST, PUT | `/api/v1/document-series` | ADMIN, VENDEDOR (lectura) / ADMIN |
| GET    | `/api/v1/payables/schedule`   | ADMIN (cuotas a proveedores pendientes) |
| GET    | `/api/v1/stock`, `/stock/all`  | ADMIN, VENDEDOR (su sucursal) / ADMIN (todas) |
| GET/POST | `/api/v1/stock/transfers`   | ADMIN (traslados entre sucursales) |
| GET    | `/api/v1/lots`, `/lots/{id}/trace` | ADMIN (lotes y a quién se vendió) |
| PUT    | `/api/v1/company/tax-regime`  | ADMIN |

Sucursal: el panel manda la cabecera `X-Branch`. El ADMIN puede elegir cualquier sucursal de su empresa; el vendedor trabaja siempre en la suya. Ventas, compras, caja, series y reservas guardan su sucursal; SUNAT y cuentas por pagar son de toda la empresa (un RUC).
| GET    | `/api/v1/auth/menu`           | autenticado (menú según sus roles) |
| PUT    | `/api/v1/auth/password`       | autenticado      |
| *      | `/api/v1/users`, `/roles`, `/roles/{id}/modules`, `/menu/groups`, `/menu/options` | ADMIN |

### Accesos

El menú del panel sale de la BD: cada **opción** (`modules`) es una ruta del panel dentro de un **grupo**
(`parent_modules`), y cada **rol** tiene asignadas sus opciones (`role_modules`). El frontend solo muestra y deja
abrir las rutas asignadas a los roles del usuario. Se administra desde *Administración → Roles y accesos*.
Los permisos de la API siguen validándose con `@RolesAllowed` por código de rol. Por eso, si creas un rol nuevo,
solo podrá llamar a los endpoints que acepten ese código o que sean públicos.

## Frontend

```bash
cd frontend
npm install        # .npmrc ya trae legacy-peer-deps (bug de npm 10.9 con vitest)
npm start          # http://localhost:4200  (proxy /api -> :8080)
```

```
src/app/
├── core/            models.ts, api.service.ts, auth/ (servicio, interceptor JWT, guards)
└── domains/
    ├── store/       vitrina pública del catálogo
    ├── auth/        login
    └── admin/       panel: resumen, pedidos, clientes, fardos, categorías (solo ADMIN)
```

## Integración con n8n (webhooks)

El backend envía un `POST` JSON a n8n cada vez que ocurre algo importante. Solo envía después de confirmar la operación,
en segundo plano y con hasta 3 reintentos; si n8n está caído, la venta igual se registra.

| Evento                  | Cuándo                                                 |
|-------------------------|--------------------------------------------------------|
| `order.created`         | Pedido nuevo (panel o web; ver `data.order.channel`)   |
| `order.status_changed`  | Cambio de estado (`data.previousStatus` → `data.order.status`) |
| `reservation.created` / `.converted` / `.cancelled` / `.expired` | Ciclo de vida de una reserva |
| `inquiry.created` / `inquiry.answered` | Consulta nueva / respondida            |
| `webhook.ping`          | Prueba manual                                          |

**Configurar** (variables de entorno del backend):

```bash
N8N_WEBHOOK_URL=https://tu-n8n.com/webhook/shoesproject   # vacío = desactivado
N8N_WEBHOOK_SECRET=un-secreto-largo                         # opcional, firma HMAC
N8N_WEBHOOK_EVENTS=*                                        # o: order.created,reservation.created
```

**En n8n:** crea un nodo *Webhook* (método POST, path `shoesproject`) y luego un nodo *Switch* sobre
`{{$json.body.event}}` para separar cada evento. Desde ahí puedes, por ejemplo:
- `order.created` con `channel = WEB` → avisar al vendedor por Telegram o WhatsApp con `data.customer.phone`.
- `reservation.created` → recordarle al cliente que su reserva vence (`data.expiresAt`).
- `inquiry.created` → enviar la consulta por correo o guardarla en Google Sheets.

**Probar:** `POST /api/v1/webhooks/test` (ADMIN) envía un `webhook.ping`, y `GET /api/v1/webhooks` muestra la configuración.

Cuerpo de ejemplo:

```json
{
  "id": "5b0c…", "event": "order.created", "occurredAt": "2026-11-17T17:20:00",
  "data": {
    "order": { "code": "PED-000003", "status": "PENDIENTE", "channel": "WEB", "total": 950.00, "items": [ … ] },
    "customer": { "fullName": "…", "documentNumber": "…", "phone": "987…", "email": null, "address": null }
  }
}
```

**Validar la firma (opcional):** n8n recibe la cabecera `X-ShoesProject-Signature: sha256=<hex>`, que es el
HMAC-SHA256 del cuerpo con tu secreto. Compárala en un nodo *Code* para rechazar llamadas que no vengan del backend.
Otras cabeceras: `X-ShoesProject-Event`, `X-ShoesProject-Delivery` (id único, sirve para ignorar duplicados).

Para la otra dirección (n8n → tienda), n8n puede usar los endpoints públicos `POST /api/v1/store/chat` (asistente),
`GET /api/v1/bales` (catálogo) y `GET /api/v1/store/track` (seguimiento), por ejemplo para responder en WhatsApp.

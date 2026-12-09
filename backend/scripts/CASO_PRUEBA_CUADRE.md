# Caso de prueba de cuadre

Un mes en miniatura, con números redondos, para comprobar que inventario, caja, cobros, pagos, listas de precios y
contabilidad cuadran entre sí. Lo registra `caso_prueba_cuadre.py` por la API (las mismas reglas que la app) y al final
compara 62 resultados contra los reportes del sistema.

```bash
# backend levantado; BORRA los datos de la empresa del usuario (Pase a producción → Todo) antes de empezar
python3 backend/scripts/caso_prueba_cuadre.py
API=http://localhost:8081/api/v1 EMAIL=admin@miempresa.pe PASSWORD=... python3 backend/scripts/caso_prueba_cuadre.py
```

Empresa en régimen MYPE/RER/General (precios de venta con IGV 18% incluido). Todo ocurre hoy, en la sucursal principal,
salvo el traslado a «CP Sucursal 2».

## 1. Datos maestros

| Qué | Datos |
|---|---|
| Producto **A** `CP-A` | precio base S/ 236 (IGV incl.), sin lotes |
| Producto **B** `CP-B` | precio base S/ 118, con lotes |
| Kardex | abierto en 0 unidades: todo el stock entra por compras y ajustes |
| Proveedores | **S1** crédito 30 días · **S2** contado |
| Clientes | **C1** con DNI (boletas) · **C2** con RUC (facturas) |
| Lista de precios | «CP Lista mayorista», vigente desde hoy: **A a S/ 212.40**; B no está en la lista (usa el base) |

## 2. Operaciones, en orden

| # | Operación | Detalle | Efectivo | Otros medios |
|---|---|---|---:|---:|
| 1 | Apertura de caja | | +500 | |
| 2 | Compra P1 contado (boleta) | A 10 × 100 = 1,000 | −300 | −700 transferencia |
| 3 | Compra P2 crédito (factura) | A 10 × 120 = 1,200 + IGV 216 = **1,416**, 2 cuotas de 708 | | |
| 4 | Compra P3 crédito (boleta) | B 20 × 50 = 1,000 en lotes CP-L1 (vence en 1 año) y CP-L2 (vence en 6 meses) | | −200 Yape (adelanto) |
| 5 | Ingreso por sobrante | B +2 a 50, lote CP-L3 | | |
| 6 | Salida por merma | A −1 al costo promedio 110 | | |
| 7 | Traslado | A 4 unidades a CP Sucursal 2 (no mueve kardex ni total) | | |
| 8 | Boleta B001-00000001 contado | A 3 × 236 = **708** (base 600 + IGV 108) | +708 | |
| 9 | Factura F001-00000001 crédito | A 5 × **212.40 (lista)** = **1,062** (base 900 + IGV 162), 2 cuotas de 531 | | |
| 10 | Nota de venta NV01-00000001 | B 4 × 118 = 472 (base 400 + IGV 72), sale del lote CP-L2 (vence antes) | | +472 Yape |
| 11 | Boleta B001-00000002 y anulación | B 2 × 118 = 236 cobrado en efectivo → se anula el cobro → se cancela la venta (el stock vuelve al lote) | +236 −236 | |
| 12 | Cobro cuota 1 de la factura | | +531 | |
| 13 | Pago cuota 1 de P2 | | | −708 transferencia |
| 14 | Pago a cuenta de P3 | | −300 | |
| 15 | Ingreso de caja | venta de cajas vacías | +100 | |
| 16 | Gasto de caja | movilidad | −80 | |
| 17 | Arqueo y cierre | se cuentan **1,150**; el sistema espera **1,159** → **faltante 9** | | |

## 3. Resultados esperados

### Inventario y kardex (promedio ponderado)

| Producto | Movimientos | Stock | Costo promedio | Valor |
|---|---|---:|---:|---:|
| A | +10 a 100, +10 a 120 (prom. 110), −1 merma, −3, −5 ventas | **11** (principal 7 + Sucursal 2: 4) | 110 | **1,210** |
| B | +20 a 50, +2 sobrante, −4, −2 venta, +2 devolución por anulación | **18** (lotes: L1 10, L2 6, L3 2) | 50 | **900** |
| **Total inventario** | | | | **2,110** |

### Caja (solo efectivo)

| | Monto |
|---|---:|
| Apertura | 500 |
| + Entradas (708 + 236 + 531 + 100) | 1,575 |
| − Salidas (300 + 236 + 300 + 80) | 916 |
| **= Esperado** | **1,159** |
| Contado en arqueo | 1,150 |
| **Diferencia** | **−9 (faltante)** |

### Cuentas por cobrar y por pagar

| | Total | Pagado | Saldo |
|---|---:|---:|---:|
| Factura de C2 | 1,062 | 531 | **531** ← total por cobrar |
| Compra P1 (S2) | 1,000 | 1,000 | 0 (PAGADA) |
| Compra P2 (S1) | 1,416 | 708 | 708 |
| Compra P3 (S1) | 1,000 | 500 | 500 |
| **Total por pagar** | | | **1,208** |

### Contabilidad (asientos automáticos)

| Cuenta | Saldo esperado | Cuadra con |
|---|---:|---|
| Balance de comprobación | Debe = Haber | — |
| 1011 Caja | 650 | efectivo neto 1,575 − 916 − faltante 9 (la apertura de caja no genera asiento) |
| 1041 Bancos | −1,136 | 472 − 700 − 200 − 708 |
| 1212 Clientes | 531 | cuentas por cobrar |
| 4212 Proveedores | 1,208 | cuentas por pagar |
| 2011 Mercaderías | 2,110 | inventario valorizado del kardex |
| Ventas netas (70111) | 1,900 | 600 + 900 + 400 (la boleta anulada se extorna) |
| Costo de ventas (6911) | 1,080 | 330 + 550 + 200 (+100 − 100 de la anulada) |
| Utilidad bruta | 820 | |

## 4. Dónde verlo en la app

| Pantalla | Qué revisar |
|---|---|
| Productos → Kardex valorizado | las 6 líneas de A y de B y su saldo |
| Productos → Lotes | CP-L1 10, CP-L2 6, CP-L3 2 |
| Productos → Ajuste de inventario / Pasar a otra sucursal | AJU (sobrante y merma) y TRA (4 de A) |
| Vender → Pedidos | B001-1, F001-1, NV01-1 y B001-2 cancelada |
| Vender → Cuentas por cobrar | C2 con 531 y su segunda cuota |
| Compras → Compras / Cuentas por pagar | P1 pagada; S1 con 1,208 en cuotas |
| Caja y SUNAT → Caja / Reporte de cajas | turno cerrado: esperado 1,159, contado 1,150, faltante 9 |
| Caja y SUNAT → Contabilidad | balance de comprobación, mayor y estado de resultados de hoy |
| Vender → Listas de precios | «CP Lista mayorista» con A a 212.40 |

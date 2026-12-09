#!/usr/bin/env python3
"""
Caso de prueba de cuadre: deja la empresa en cero (Pase a producción → «Todo») y registra por la API, con las mismas
reglas que la app, un mes en miniatura con números redondos. Al final comprueba que TODO cuadra: stock por sucursal y por
lote, kardex (costo promedio), caja (esperado vs. arqueo), cuentas por cobrar y por pagar, lista de precios, correlativos
y contabilidad (balance de comprobación, mayor de caja, bancos, clientes, proveedores, mercaderías, ventas y costo).

Uso (backend levantado; borra los datos de la empresa del usuario):
    python3 backend/scripts/caso_prueba_cuadre.py
    API=http://localhost:8081/api/v1 python3 backend/scripts/caso_prueba_cuadre.py
Variables: API (http://localhost:8080/api/v1), EMAIL (admin@shoesproject.pe), PASSWORD (admin123).
Sale con código 1 si algo no cuadra. El detalle del escenario y de lo esperado está en backend/scripts/CASO_PRUEBA_CUADRE.md.
"""
import os
import sys
from datetime import date, timedelta
from decimal import Decimal as D

import requests

API = os.environ.get("API", "http://localhost:8080/api/v1")
EMAIL = os.environ.get("EMAIL", "admin@shoesproject.pe")
PASSWORD = os.environ.get("PASSWORD", "admin123")

TODAY = date.today()
S = requests.Session()
TOKEN = None
BRANCH = None
checks: list[tuple[str, object, object, bool]] = []


# ----------------------------------------------------------------------------------------------------------- utilidades
def call(method, path, body=None, branch=None, expect=(200, 201)):
    headers = {"Authorization": f"Bearer {TOKEN}"} if TOKEN else {}
    if branch or BRANCH:
        headers["X-Branch"] = str(branch or BRANCH)
    r = S.request(method, API + path, json=body, headers=headers, timeout=60)
    if r.status_code not in expect:
        try:
            msg = r.json().get("message")
        except ValueError:
            msg = r.text[:300]
        sys.exit(f"\n✗ {method} {path} → {r.status_code}: {msg}\n  cuerpo: {body}")
    try:
        return r.json().get("data")
    except ValueError:
        return None


def money(x) -> D:
    return D(str(x if x is not None else 0)).quantize(D("0.01"))


def check(name, expected, actual):
    if isinstance(expected, (int, float, D)) and not isinstance(expected, bool):
        ok = actual is not None and abs(money(expected) - money(actual)) <= D("0.01")
    else:
        ok = expected == actual
    checks.append((name, expected, actual, ok))


def step(text):
    print(f"  • {text}")


def section(text):
    print(f"\n== {text}")


def ruc(base10: str) -> str:
    """RUC válido (dígito verificador SUNAT módulo 11) a partir de sus 10 primeros dígitos."""
    w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
    c = 11 - sum(int(d) * k for d, k in zip(base10, w)) % 11
    return base10 + str({10: 0, 11: 1}.get(c, c))


# -------------------------------------------------------------------------------------------------------------- inicio
section("0. Sesión y limpieza (Pase a producción → Todo)")
TOKEN = call("POST", "/auth/login", {"email": EMAIL, "password": PASSWORD})["token"]
company = call("GET", "/company")
step(f"Empresa: {company['tradeName']} (régimen {company['taxRegime']})")
if company["taxRegime"] == "NRUS":
    sys.exit("La empresa está en NRUS (sin IGV ni facturas); este caso usa régimen MYPE/RER/GENERAL.")
res = call("POST", "/company/reset-data", {"scope": "ALL", "confirmName": company["tradeName"], "password": PASSWORD})
step(f"Borrados {res['totalRows']} registros de prueba anteriores")

branches = call("GET", "/company/branches")
main = next(b for b in branches if b["isMain"])
BRANCH = main["id"]
b2 = next((b for b in branches if b["name"] == "CP Sucursal 2"), None)
if not b2:
    b2 = call("POST", "/company/branches", {"name": "CP Sucursal 2", "address": "Jr. Gamarra 100", "isMain": False, "active": True})
step(f"Sucursales: {main['name']} (#{main['id']}) y {b2['name']} (#{b2['id']})")

pm = {m["name"]: m["id"] for m in call("GET", "/payment-methods?active=true")}
EF, TR, YAPE = pm["Efectivo"], pm["Transferencia"], pm["Yape"]

# ------------------------------------------------------------------------------------------------------------ maestros
section("1. Maestros: categoría, productos, kardex, proveedores, clientes, lista de precios")
cat = call("POST", "/categories", {"name": "CASO PRUEBA", "description": "Caso de prueba de cuadre"})
A = call("POST", "/bales", {"code": "CP-A", "name": "Fardo zapatillas A (caso prueba)", "categoryId": cat["id"],
                            "grade": "PRIMERA", "price": 236, "stock": 0})
B = call("POST", "/bales", {"code": "CP-B", "name": "Fardo zapatillas B con lotes (caso prueba)", "categoryId": cat["id"],
                            "grade": "SEGUNDA", "price": 118, "stock": 0, "lotControl": True})
step("Producto A: precio base S/ 236 (IGV incl.) · Producto B: S/ 118, con lotes")
for bale, cost in ((A, 100), (B, 50)):
    call("POST", "/inventory/opening", {"baleId": bale["id"], "unitCost": cost})
step("Kardex abierto en 0 unidades (todo el stock entra por compras y ajustes)")

S1 = call("POST", "/suppliers", {"documentNumber": ruc("2060000001"), "name": "CP Proveedor Crédito SAC", "creditDays": 30})
S2 = call("POST", "/suppliers", {"documentNumber": ruc("2060000002"), "name": "CP Proveedor Contado EIRL", "creditDays": 0})
C1 = call("POST", "/customers", {"fullName": "CP Cliente Boleta", "documentNumber": "40000001"})
C2 = call("POST", "/customers", {"fullName": "CP Cliente Factura SAC", "documentNumber": ruc("2070000001")})
step("Proveedores: S1 (crédito 30 días), S2 (contado) · Clientes: C1 (DNI), C2 (RUC)")

pl = call("POST", "/price-lists", {"name": "CP Lista mayorista", "startDate": str(TODAY), "active": True})
call("PUT", f"/price-lists/{pl['id']}/prices", {"prices": [{"baleId": A["id"], "price": 212.40}]})
step("Lista «CP Lista mayorista» vigente desde hoy: A a S/ 212.40 (B sin precio en lista → usa el base)")

# ------------------------------------------------------------------------------------------------- caja y compras
section("2. Caja y compras")
call("POST", "/cash/open", {"openingAmount": 500, "notes": "Caso de prueba"})
step("Caja abierta con S/ 500")

P1 = call("POST", "/purchases", {
    "supplierId": S2["id"], "documentType": "BOLETA", "documentNumber": "B001-101", "issueDate": str(TODAY),
    "paymentCondition": "CONTADO", "items": [{"baleId": A["id"], "quantity": 10, "unitCost": 100}],
    "payments": [{"paymentMethodId": EF, "amount": 300}, {"paymentMethodId": TR, "amount": 700, "reference": "CP-TR-001"}]})
step(f"{P1['code']} contado (boleta, sin IGV): A 10 × 100 = 1,000 → efectivo 300 + transferencia 700")

P2 = call("POST", "/purchases", {
    "supplierId": S1["id"], "documentType": "FACTURA", "documentNumber": "F001-201", "issueDate": str(TODAY),
    "paymentCondition": "CREDITO", "items": [{"baleId": A["id"], "quantity": 10, "unitCost": 120}],
    "installments": [{"dueDate": str(TODAY + timedelta(days=30)), "amount": 708},
                     {"dueDate": str(TODAY + timedelta(days=60)), "amount": 708}]})
step(f"{P2['code']} crédito (factura): A 10 × 120 = 1,200 + IGV 216 = 1,416 en 2 cuotas de 708")

P3 = call("POST", "/purchases", {
    "supplierId": S1["id"], "documentType": "BOLETA", "documentNumber": "B001-301", "issueDate": str(TODAY),
    "paymentCondition": "CREDITO",
    "items": [{"baleId": B["id"], "quantity": 20, "unitCost": 50, "lots": [
        {"code": "CP-L1", "quantity": 10, "expiresAt": str(TODAY + timedelta(days=365))},
        {"code": "CP-L2", "quantity": 10, "expiresAt": str(TODAY + timedelta(days=180))}]}],
    "payments": [{"paymentMethodId": YAPE, "amount": 200, "reference": "CP-YP-001"}]})
step(f"{P3['code']} crédito (boleta): B 20 × 50 = 1,000 en lotes CP-L1 y CP-L2 (vence antes) · adelanto Yape 200")

# ------------------------------------------------------------------------------------------------ ajustes y traslado
section("3. Ingresos y salidas de inventario, traslado")
call("POST", "/stock-adjustments", {"direction": "E", "reason": "SOBRANTE", "notes": "Conteo físico",
                                    "items": [{"baleId": B["id"], "quantity": 2, "unitCost": 50,
                                               "lots": [{"code": "CP-L3", "quantity": 2, "expiresAt": str(TODAY + timedelta(days=365))}]}]})
step("Ingreso por sobrante: B +2 a 50 (lote CP-L3)")
call("POST", "/stock-adjustments", {"direction": "S", "reason": "MERMA", "notes": "Par dañado",
                                    "items": [{"baleId": A["id"], "quantity": 1}]})
step("Salida por merma: A −1 al costo promedio (110)")
call("POST", "/stock/transfers", {"fromBranchId": main["id"], "toBranchId": b2["id"], "notes": "Caso de prueba",
                                  "items": [{"baleId": A["id"], "quantity": 4}]})
step("Traslado: A 4 unidades a CP Sucursal 2 (no cambia el kardex ni el total)")

# --------------------------------------------------------------------------------------------------------------- ventas
section("4. Ventas")
V1 = call("POST", "/orders", {"customerId": C1["id"], "documentType": "BOLETA",
                              "items": [{"baleId": A["id"], "quantity": 3, "unitPrice": 236}],
                              "payments": [{"paymentMethodId": EF, "amount": 708}]})
step(f"{V1['documentCode']} contado: A 3 × 236 = 708 en efectivo")
V2 = call("POST", "/orders", {"customerId": C2["id"], "documentType": "FACTURA", "paymentCondition": "CREDITO",
                              "items": [{"baleId": A["id"], "quantity": 5}],
                              "installments": [{"dueDate": str(TODAY + timedelta(days=30)), "amount": 531},
                                               {"dueDate": str(TODAY + timedelta(days=60)), "amount": 531}]})
step(f"{V2['documentCode']} crédito: A 5 al precio de lista (212.40) = 1,062 en 2 cuotas de 531")
V3 = call("POST", "/orders", {"customerId": C1["id"], "documentType": "NOTA_VENTA",
                              "items": [{"baleId": B["id"], "quantity": 4, "unitPrice": 118}],
                              "payments": [{"paymentMethodId": YAPE, "amount": 472, "reference": "CP-YP-002"}]})
step(f"{V3['documentCode']} contado: B 4 × 118 = 472 por Yape (sale del lote que vence antes)")
V4 = call("POST", "/orders", {"customerId": C1["id"], "documentType": "BOLETA",
                              "items": [{"baleId": B["id"], "quantity": 2, "unitPrice": 118}],
                              "payments": [{"paymentMethodId": EF, "amount": 236}]})
receipt = call("GET", f"/receivables/orders/{V4['id']}/receipts")[0]
call("POST", f"/receivables/receipts/{receipt['id']}/void")
call("PATCH", f"/orders/{V4['id']}/status", {"status": "CANCELADO"})
step(f"{V4['documentCode']} B 2 × 118 = 236 en efectivo → se anula el cobro y se cancela la venta (vuelve el stock)")

# ------------------------------------------------------------------------------------------ cobros, pagos y caja
section("5. Cobros, pagos a proveedores, ingresos y gastos de caja")
call("POST", f"/receivables/orders/{V2['id']}/receipts", {"receiptDate": str(TODAY), "amount": 531, "paymentMethodId": EF})
step("Cobro cuota 1 de la factura: 531 en efectivo")
call("POST", f"/purchases/{P2['id']}/payments/split",
     {"paymentDate": str(TODAY), "payments": [{"paymentMethodId": TR, "amount": 708, "reference": "CP-TR-002"}]})
step("Pago cuota 1 de la compra a crédito: 708 por transferencia")
call("POST", f"/purchases/{P3['id']}/payments/split",
     {"paymentDate": str(TODAY), "payments": [{"paymentMethodId": EF, "amount": 300}]})
step("Pago a cuenta de la compra con lotes: 300 en efectivo")
call("POST", "/cash/movements", {"type": "INGRESO", "method": "EFECTIVO", "amount": 100, "description": "Venta de cajas vacías"})
call("POST", "/cash/movements", {"type": "GASTO", "method": "EFECTIVO", "amount": 80, "description": "Movilidad"})
step("Ingreso de caja 100 · Gasto de caja 80")
current = call("GET", "/cash/current")
check("Caja: efectivo esperado antes del arqueo", 1159, current["currentCash"])
closed = call("POST", "/cash/close", {"countedCash": 1150, "countDetail": "100x11;50x1", "notes": "Faltan 9 soles"})
step("Arqueo: se cuentan 1,150 (esperado 1,159) → faltante de 9")

# ======================================================================================================= verificaciones
section("6. Verificaciones")

# --- Stock y kardex
a, b = call("GET", f"/bales/{A['id']}"), call("GET", f"/bales/{B['id']}")
check("Stock total A", 11, a["stock"])
check("Stock total B", 18, b["stock"])
stock_all = call("GET", "/stock/all")
def st(bale_id, branch_id):
    return sum(r["stock"] for r in stock_all if r["baleId"] == bale_id and r["branchId"] == branch_id)
check("Stock A en sucursal principal", 7, st(A["id"], main["id"]))
check("Stock A en CP Sucursal 2", 4, st(A["id"], b2["id"]))
check("Stock B en sucursal principal", 18, st(B["id"], main["id"]))
check("Σ stock por sucursal = stock total (A)", a["stock"], st(A["id"], main["id"]) + st(A["id"], b2["id"]))

for bale, qty, total, avg in ((A, 11, 1210, 110), (B, 18, 900, 50)):
    k = call("GET", f"/inventory/kardex/{bale['id']}")
    check(f"Kardex {bale['code']}: cantidad final", qty, k["finalQty"])
    check(f"Kardex {bale['code']}: valor final", total, k["finalTotal"])
    check(f"Kardex {bale['code']}: costo promedio", avg, k["finalUnitCost"])
    check(f"Kardex {bale['code']} = stock físico", k["finalQty"], (a if bale is A else b)["stock"])
    # recalcula el promedio ponderado línea por línea (trazabilidad del kardex)
    q, v, ok = D(0), D(0), True
    for ln in k["lines"]:
        if ln.get("inQty"):
            q += D(str(ln["inQty"])); v += money(ln["inTotal"])
        if ln.get("outQty"):
            q -= D(str(ln["outQty"])); v -= money(ln["outTotal"])
        ok &= q == D(str(ln["balanceQty"])) and abs(v - money(ln["balanceTotal"])) <= D("0.01")
    check(f"Kardex {bale['code']}: cada saldo = saldo anterior ± movimiento ({len(k['lines'])} líneas)", True, ok)
    check(f"Kardex {bale['code']}: tipos de movimiento", {
        "CP-A": ["SALDO_INICIAL", "COMPRA", "COMPRA", "AJUSTE_SALIDA", "VENTA", "VENTA"],
        "CP-B": ["SALDO_INICIAL", "COMPRA", "AJUSTE_ENTRADA", "VENTA", "VENTA", "DEVOLUCION_VENTA"]}[bale["code"]],
        [ln["type"] for ln in k["lines"]])

lots = call("GET", f"/lots?baleId={B['id']}")
by_code = {l["code"]: l for l in lots}
lot_stock = lambda c: (by_code.get(c) or {}).get("stock")
check("Lote CP-L1 (vence después)", 10, lot_stock("CP-L1"))
check("Lote CP-L2 (vence antes: 10 − 4 vendidas)", 6, lot_stock("CP-L2"))
check("Lote CP-L3 (sobrante)", 2, lot_stock("CP-L3"))
check("Σ stock por lote = stock B", 18, sum(l.get("stock") or 0 for l in lots))

val = call("GET", "/inventory/valuation")
check("Inventario valorizado (kardex)", 2110, val["totalCost"])

# --- Lista de precios
eff = call("GET", f"/price-lists/effective?baleId={A['id']}")
check("Precio vigente A (lista)", 212.40, eff["price"])
check("Precio vigente A: origen", "PRODUCTO", eff["source"])
check("Precio vigente B (sin lista → base)", 118, call("GET", f"/price-lists/effective?baleId={B['id']}")["price"])
v2 = call("GET", f"/orders/{V2['id']}")
check("Factura: precio de lista aplicado", 212.40, v2["items"][0]["unitPrice"])

# --- Ventas y correlativos
v1, v3, v4 = (call("GET", f"/orders/{o['id']}") for o in (V1, V3, V4))
check("Boleta 1: correlativo", "B001-00000001", v1["documentCode"])
check("Boleta 1: total / IGV", (708, 108), (float(v1["total"]), float(v1["igv"])))
check("Factura: correlativo", "F001-00000001", v2["documentCode"])
check("Factura: total / IGV", (1062, 162), (float(v2["total"]), float(v2["igv"])))
check("Factura: saldo por cobrar", 531, v2["balance"])
check("Nota de venta: correlativo", "NV01-00000001", v3["documentCode"])
check("Nota de venta: pagada", 0, v3["balance"])
check("Venta anulada: estado", "CANCELADO", v4["status"])
check("Venta anulada: pagado", 0, v4["paid"])

# --- Cuentas por cobrar
rec = call("GET", "/receivables")
check("Cuentas por cobrar: total", 531, rec["totalDue"])
led = call("GET", f"/receivables/ledger?customerId={C2['id']}")
check("Estado de cuenta cliente factura: saldo", 531, led["closingBalance"])
check("Estado de cuenta cliente factura: cuadra con el sistema", True, led["balanced"])

# --- Cuentas por pagar
p1, p2, p3 = (call("GET", f"/purchases/{p['id']}") for p in (P1, P2, P3))
check("Compra contado: estado", "PAGADA", p1["status"])
check("Compra factura: total / IGV", (1416, 216), (float(p2["total"]), float(p2["igv"])))
check("Compra factura: saldo", 708, p2["balance"])
check("Compra con lotes: saldo (1,000 − 200 − 300)", 500, p3["balance"])
pay = call("GET", "/payables")
check("Cuentas por pagar: total", 1208, pay["totalDue"])
pled = call("GET", f"/payables/ledger?supplierId={S1['id']}")
check("Estado de cuenta proveedor crédito: saldo", 1208, pled["closingBalance"])
check("Estado de cuenta proveedor crédito: cuadra con el sistema", True, pled["balanced"])

# --- Caja
check("Caja: efectivo esperado", 1159, closed["expectedCash"])
check("Caja: contado en arqueo", 1150, closed["countedCash"])
check("Caja: diferencia (faltante)", -9, closed["difference"])
check("Caja: entradas en efectivo (708 + 236 + 531 + 100)", 1575, closed["cashIn"])
check("Caja: salidas en efectivo (300 + 236 + 300 + 80)", 916, closed["cashOut"])
check("Caja: apertura + entradas − salidas = esperado", closed["expectedCash"],
      money(closed["openingAmount"]) + money(closed["cashIn"]) - money(closed["cashOut"]))

# --- Contabilidad
tb = call("GET", f"/accounting/trial-balance?from={TODAY}&to={TODAY}&level=5")
check("Balance de comprobación cuadrado (Debe = Haber)", True, tb["balanced"])
def ledger(code):
    return money(call("GET", f"/accounting/ledger/{code}?from={TODAY}&to={TODAY}")["closingBalance"])
check("Mayor 1011 Caja = efectivo neto − faltante (1,575 − 916 − 9)", 650, ledger("1011"))
check("Mayor 1041 Bancos = 472 − 700 − 200 − 708", -1136, ledger("1041"))
check("Mayor 1212 Clientes = cuentas por cobrar", 531, ledger("1212"))
check("Mayor 4212 Proveedores = cuentas por pagar", 1208, abs(ledger("4212")))
check("Mayor 2011 Mercaderías = inventario valorizado", 2110, ledger("2011"))
inc = call("GET", f"/accounting/income-statement?from={TODAY}&to={TODAY}")
check("Ventas netas (600 + 900 + 400)", 1900, inc["sales"])
check("Costo de ventas (330 + 550 + 200)", 1080, abs(money(inc["costOfSales"])))
check("Utilidad bruta", 820, inc["grossProfit"])

# ============================================================================================================ resumen
section("Resultado")
width = max(len(c[0]) for c in checks)
for name, exp, act, ok in checks:
    print(f"  {'✓' if ok else '✗'} {name.ljust(width)}  esperado {exp}  ·  sistema {act}")
bad = [c for c in checks if not c[3]]
print(f"\n{len(checks) - len(bad)}/{len(checks)} comprobaciones cuadran.")
sys.exit(1 if bad else 0)

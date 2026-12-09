#!/usr/bin/env python3
"""
Datos de demostración (100+ por lista) para ver cómo se ven las pantallas del panel.

Todo se registra por la API (con las mismas reglas que la app: stock, lotes, kardex, asientos, caja); al final las
ventas se reparten en los últimos ~6 meses con SQL para que haya cuotas vencidas, antigüedad de saldos e historial.

Uso (con el backend en dev en :8080 y la base local):
    python3 backend/scripts/seed_demo.py            # agrega los datos (todo lo de demo empieza con «DEMO» / «D-»)
Variables: API (http://localhost:8080/api/v1), EMAIL, PASSWORD, PSQL, PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE.
"""
import os
import random
import string
import subprocess
import sys
from datetime import date, datetime, time, timedelta

import requests

API = os.environ.get("API", "http://localhost:8080/api/v1")
EMAIL = os.environ.get("EMAIL", "admin@shoesproject.pe")
PASSWORD = os.environ.get("PASSWORD", "admin123")
STORE = os.environ.get("STORE", "shoesproject")
PSQL = os.environ.get("PSQL", "/Library/PostgreSQL/17/bin/psql")
PG = dict(PGHOST=os.environ.get("PGHOST", "localhost"), PGPORT=os.environ.get("PGPORT", "5433"),
          PGUSER=os.environ.get("PGUSER", "postgres"), PGPASSWORD=os.environ.get("PGPASSWORD", "12345678"),
          PGDATABASE=os.environ.get("PGDATABASE", "shoesproject"))

rnd = random.Random(2026)
TODAY = date.today()
S = requests.Session()
stats: dict[str, int] = {}
errors: dict[str, int] = {}


def bump(key, ok=True):
    d = stats if ok else errors
    d[key] = d.get(key, 0) + 1


def call(method, path, body=None, store=False, files=None, quiet=False):
    headers = {"X-Store": STORE} if store else {"Authorization": f"Bearer {TOKEN}", "X-Branch": str(BRANCH)}
    r = S.request(method, API + path, json=body, headers=headers, files=files, timeout=60)
    if r.status_code >= 400:
        if not quiet:
            msg = r.json().get("message") if r.headers.get("content-type", "").startswith("application/json") else r.text[:200]
            print(f"  ! {method} {path} -> {r.status_code}: {msg}", file=sys.stderr)
        return None
    try:
        return r.json().get("data")
    except ValueError:
        return None


def sql(q):
    env = {**os.environ, **PG}
    out = subprocess.run([PSQL, "-At", "-v", "ON_ERROR_STOP=1", "-c", q], env=env, capture_output=True, text=True)
    if out.returncode:
        raise RuntimeError(out.stderr)
    return out.stdout.strip()


# ---------------------------------------------------------------- datos de apoyo

NAMES = ["Juan", "María", "José", "Rosa", "Luis", "Carmen", "Jorge", "Ana", "Carlos", "Lucía", "Miguel", "Elena", "Pedro",
         "Sofía", "Raúl", "Patricia", "Víctor", "Gloria", "Andrés", "Isabel", "Fernando", "Teresa", "Diego", "Julia", "Óscar",
         "Silvia", "Héctor", "Milagros", "Walter", "Yolanda", "Edwin", "Flor", "Renzo", "Karina", "Hugo", "Nancy"]
SURNAMES = ["Quispe", "Flores", "Huamán", "Mamani", "Rojas", "García", "Sánchez", "Torres", "Ramírez", "Chávez", "Vargas",
            "Castillo", "Mendoza", "Ccori", "Condori", "Paredes", "Gutiérrez", "Salazar", "Ríos", "Vega", "Cruz", "Apaza",
            "Delgado", "Herrera", "Cárdenas", "Espinoza", "Rivera", "Soto", "Medina", "Aguilar", "Tapia", "Choque"]
CITIES = ["Lima", "Arequipa", "Trujillo", "Chiclayo", "Piura", "Cusco", "Huancayo", "Juliaca", "Tacna", "Ica", "Puno", "Ayacucho"]
DISTRICTS = ["La Victoria", "Gamarra", "San Juan de Lurigancho", "Comas", "Ate", "Los Olivos", "Villa El Salvador",
             "Cercado", "Breña", "San Martín de Porres", "Independencia", "Surquillo"]
SUPPLIER_WORDS = ["Importaciones", "Distribuidora", "Comercial", "Inversiones", "Corporación", "Negociaciones", "Grupo"]
SUPPLIER_TAILS = ["del Pacífico", "Andina", "Sur", "Norte", "Global", "Express", "Lima Trade", "Oriente", "Unión",
                  "Los Andes", "Santa Rosa", "San Pedro", "Miraflores", "Huallaga", "Titicaca", "Callao Import"]
SHOES = ["Zapatillas urbanas", "Zapatillas running", "Botines", "Sandalias", "Zapatos de vestir", "Zapatillas niño",
         "Botas de trabajo", "Mocasines", "Zapatillas de fútbol", "Chimpunes", "Pantuflas", "Zapatos escolares",
         "Tacones", "Ballerinas", "Zapatillas basket", "Botas de lluvia"]
ORIGINS = ["EE. UU.", "Corea", "Canadá", "Japón", "Europa", "China", "Chile"]
TOPICS = ["¿Tienen talla 40 en este fardo?", "¿Hacen envíos a provincia?", "¿Cuántos pares trae aproximadamente?",
          "¿Puedo separar y pagar mañana?", "¿Aceptan Yape?", "¿Tienen fardos de primera para niños?",
          "¿Cuál es el precio por mayor si llevo 3?", "¿Qué marcas suelen venir?", "¿Están abiertos el domingo?",
          "Quiero saber si el fardo está completo y en buen estado."]
EXPENSES = ["Pasajes y movilidad", "Bolsas y embalaje", "Almuerzo del personal", "Luz del local", "Agua", "Internet",
            "Limpieza", "Útiles de oficina", "Flete de mercadería", "Estiba y carga", "Publicidad en redes", "Reparaciones"]
INCOMES = ["Venta de cajas vacías", "Devolución de proveedor", "Reembolso de flete", "Aporte del dueño", "Alquiler de espacio"]


def person():
    return f"{rnd.choice(NAMES)} {rnd.choice(SURNAMES)} {rnd.choice(SURNAMES)}"


def ruc(prefix="20"):
    while True:
        base = prefix + "".join(rnd.choice(string.digits) for _ in range(8))
        s = sum(int(d) * w for d, w in zip(base, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]))
        c = 11 - s % 11
        c = 0 if c == 10 else 1 if c == 11 else c
        return base + str(c)


def dni():
    return str(rnd.randint(40_000_000, 79_999_999))


def phone():
    return "9" + "".join(rnd.choice(string.digits) for _ in range(8))


op_seq = rnd.randint(100000, 800000)


def op():
    global op_seq
    op_seq += rnd.randint(1, 50)
    return f"D{op_seq}"


# ---------------------------------------------------------------- inicio

TOKEN = None
BRANCH = 1


def login():
    global TOKEN
    r = S.post(API + "/auth/login", json={"email": EMAIL, "password": PASSWORD}, timeout=30)
    r.raise_for_status()
    TOKEN = r.json()["data"]["token"]


def main():
    global BRANCH
    login()
    BRANCH = int(sql("select id from branches where is_main order by id limit 1") or 1)
    if sql("select count(*) from orders where notes = 'DEMO'") != "0":
        print("Ya hay ventas de demo. Restaura el respaldo antes de volver a correr.")
        return
    resume = sql("select count(*) from bales where code like 'D-%'") != "0"
    # El plan limita usuarios y sucursales: para la demo se sube el límite del plan de la empresa
    sql("update plans set max_users = greatest(max_users, 150), max_branches = greatest(max_branches, 3) "
        "where id = (select plan_id from companies order by id limit 1)")

    methods = call("GET", "/payment-methods?active=true") or []
    by_kind = {}
    for m in methods:
        by_kind.setdefault(m["kind"], []).append(m)
    non_cash = [m for m in methods if m["kind"] != "EFECTIVO"]
    cash_m = (by_kind.get("EFECTIVO") or [None])[0]

    # Caja abierta (los cobros en efectivo la necesitan)
    if not call("GET", "/cash/current", quiet=True):
        call("POST", "/cash/open", {"openingAmount": 300, "notes": "DEMO apertura"})

    # ---- categorías
    cats = []
    for name in ([] if resume else SHOES):
        c = call("POST", "/categories", {"name": f"DEMO {name}", "description": f"Fardos de {name.lower()}", "active": True})
        if c:
            cats.append(c)
            bump("categorías")
    print(f"categorías: {len(cats)}")

    # ---- productos (fardos)
    bales = []
    if resume:  # retoma una corrida anterior: reutiliza los productos, proveedores y clientes de demo
        for row in sql("select id, price, lot_control, active from bales where code like 'D-%' order by id").splitlines():
            bid, price, lot, act = row.split("|")
            bales.append({"id": int(bid), "_price": float(price), "_lot": lot == "t", "active": act == "t", "_stock": 0})
    for i in ([] if resume else range(1, 121)):
        cat = rnd.choice(cats)
        grade = rnd.choices(["PRIMERA", "SEGUNDA", "MIXTO"], [5, 3, 2])[0]
        price = round(rnd.choice([350, 480, 590, 750, 890, 1200, 1450, 1850, 2200, 2600]) * rnd.uniform(0.9, 1.1))
        lot = rnd.random() < 0.4
        code = f"D-{i:04d}"
        origin = rnd.choice(ORIGINS)
        weight = rnd.choice([25, 30, 45, 50, 100])
        pairs = rnd.choice([20, 30, 40, 50, 60, 80])
        b = call("POST", "/bales", {
            "code": code, "name": f"{cat['name'].replace('DEMO ', '')} {grade.lower()} {rnd.choice(ORIGINS)} #{i}",
            "categoryId": cat["id"], "grade": grade, "origin": origin, "weightKg": weight, "pairsApprox": pairs,
            **store_details(cat["name"], grade, origin, pairs, weight),
            "price": price, "stock": 0, "imageUrl": f"https://picsum.photos/seed/{code}/480/360",
            "active": rnd.random() > 0.06, "lotControl": lot,
            "taxAffectationCode": rnd.choices(["10", "20", "30"], [8, 1, 1])[0], "barcode": f"775{rnd.randint(10**9, 10**10 - 1)}",
        })
        if b:
            b["_price"] = price
            b["_lot"] = lot
            b["_stock"] = 0
            bales.append(b)
            bump("productos")
    print(f"productos: {len(bales)}")

    # ---- proveedores
    suppliers = []
    if resume:
        for row in sql("select id, credit_days, active from suppliers where name like 'DEMO %' order by id").splitlines():
            sid, cd, act = row.split("|")
            suppliers.append({"id": int(sid), "creditDays": int(cd), "active": act == "t"})
    for i in ([] if resume else range(110)):
        name = f"DEMO {rnd.choice(SUPPLIER_WORDS)} {rnd.choice(SUPPLIER_TAILS)} {rnd.choice(['S.A.C.', 'E.I.R.L.', 'S.R.L.', 'S.A.'])}"
        s = call("POST", "/suppliers", {
            "documentNumber": ruc("20") if rnd.random() < 0.85 else dni(), "name": f"{name} {i + 1}", "contactName": person(),
            "phone": phone(), "email": f"ventas{i + 1}@demo-proveedor.pe", "address": f"Av. {rnd.choice(SURNAMES)} {rnd.randint(100, 2500)}, {rnd.choice(CITIES)}",
            "creditDays": rnd.choice([0, 0, 15, 30, 30, 45, 60]), "active": rnd.random() > 0.07,
        }, quiet=True)
        if s:
            suppliers.append(s)
            bump("proveedores")
    print(f"proveedores: {len(suppliers)}")

    # ---- clientes
    customers = []
    if resume:
        for row in sql("select id, document_number, active from customers where full_name like 'DEMO %' order by id").splitlines():
            cid, doc, act = row.split("|")
            customers.append({"id": int(cid), "documentNumber": doc, "active": act == "t"})
    for i in ([] if resume else range(140)):
        is_ruc = rnd.random() < 0.18
        name = f"DEMO {rnd.choice(SUPPLIER_WORDS)} {rnd.choice(SURNAMES)} S.A.C." if is_ruc and rnd.random() < 0.6 else f"DEMO {person()}"
        c = call("POST", "/customers", {
            "fullName": name, "documentNumber": ruc(rnd.choice(["10", "20"])) if is_ruc else dni(), "phone": phone(),
            "email": f"cliente{i + 1}@demo.pe" if rnd.random() < 0.6 else None,
            "address": f"Jr. {rnd.choice(SURNAMES)} {rnd.randint(100, 999)}, {rnd.choice(DISTRICTS)}", "active": rnd.random() > 0.05,
        }, quiet=True)
        if c:
            customers.append(c)
            bump("clientes")
    print(f"clientes: {len(customers)}")
    active_customers = [c for c in customers if c.get("active")]

    # ---- saldo inicial en el kardex (cero unidades), fechado antes de la primera compra
    for b in bales:
        if sql(f"select count(*) from inventory_movements where bale_id = {b['id']}") == "0":
            call("POST", "/inventory/opening", {"baleId": b["id"], "unitCost": round(b["_price"] * 0.5, 2)})
    ids = ",".join(str(b["id"]) for b in bales)
    sql(f"update inventory_movements set movement_date = now() - interval '200 days', created_at = now() - interval '200 days' "
        f"where type = 'SALDO_INICIAL' and bale_id in ({ids})")

    # ---- compras (dan el stock, los lotes y el kardex), repartidas en los últimos 6 meses
    active_suppliers = [s for s in suppliers if s.get("active")]
    purchases = []
    days = sorted(rnd.randint(1, 185) for _ in range(125))[::-1]
    lot_seq = 0
    for n, ago in enumerate(days):
        sup = rnd.choice(active_suppliers)
        issue = TODAY - timedelta(days=ago)
        lines = []
        for b in rnd.sample(bales, rnd.randint(1, 4)):
            qty = rnd.randint(6, 24)
            item = {"baleId": b["id"], "quantity": qty, "unitCost": round(b["_price"] * rnd.uniform(0.45, 0.6), 2)}
            if b["_lot"]:
                lot_seq += 1
                exp = issue + timedelta(days=rnd.randint(60, 420))
                if rnd.random() < 0.3:  # dos lotes en la misma línea
                    a = qty // 2
                    item["lots"] = [{"code": f"DL{lot_seq:05d}A", "quantity": a, "expiresAt": exp.isoformat()},
                                    {"code": f"DL{lot_seq:05d}B", "quantity": qty - a, "expiresAt": (exp + timedelta(days=90)).isoformat()}]
                else:
                    item["lots"] = [{"code": f"DL{lot_seq:05d}", "quantity": qty, "expiresAt": exp.isoformat()}]
            lines.append((b, qty, item))
        credit = sup.get("creditDays", 0) > 0 or rnd.random() < 0.3
        body = {
            "supplierId": sup["id"], "documentType": rnd.choices(["FACTURA", "BOLETA", "GUIA_REMISION"], [7, 2, 1])[0],
            "documentNumber": f"F{rnd.randint(1, 9):03d}-{rnd.randint(1000, 99999)}", "issueDate": issue.isoformat(),
            "paymentCondition": "CREDITO",
            "dueDate": (issue + timedelta(days=sup.get("creditDays") or rnd.choice([15, 30, 45]))).isoformat(),
            "notes": "DEMO", "items": [x[2] for x in lines],
        }
        p = call("POST", "/purchases", body)
        if not p:
            bump("compras", False)
            continue
        for b, qty, _ in lines:
            b["_stock"] += qty
        purchases.append(p)
        bump("compras")
        # Contado: se paga todo el mismo día con una o dos formas de pago
        if not credit:
            pay_purchase(p, issue, non_cash)
    print(f"compras: {len(purchases)}")

    # Pagos a proveedores al crédito: abonos parciales o totales de lo que deben
    pay = call("GET", "/payables") or {"suppliers": []}
    for s in pay["suppliers"]:
        if rnd.random() < 0.55:
            total = s["total"]
            amount = round(total if rnd.random() < 0.35 else total * rnd.uniform(0.2, 0.7), 2)
            lines = split_payment(amount, non_cash)
            r = call("POST", f"/suppliers/{s['supplierId']}/payments", {"paymentDate": TODAY.isoformat(), "payments": lines, "notes": "DEMO"})
            bump("pagos a proveedores", bool(r))

    # ---- listas de precios
    for k, (name, factor, start, end) in enumerate([
        ("DEMO Precio mayorista", 0.88, -120, None), ("DEMO Campaña escolar", 0.92, -300, -200),
        ("DEMO Fiestas patrias", 0.9, -150, -130), ("DEMO Black Friday", 0.8, -25, -20),
        ("DEMO Navidad", 0.95, -5, 25), ("DEMO Clientes frecuentes", 0.9, -60, None),
        ("DEMO Liquidación", 0.7, -40, -10), ("DEMO Provincia", 1.05, -90, None),
        ("DEMO Precio tienda web", 0.97, -30, None), ("DEMO Verano 2027", 0.93, 20, 80),
        ("DEMO Feria Gamarra", 0.85, -200, -195), ("DEMO Día de la madre", 0.9, -215, -205)]):
        pl = call("POST", "/price-lists", {"name": name, "startDate": (TODAY + timedelta(days=start)).isoformat(),
                                            "endDate": (TODAY + timedelta(days=end)).isoformat() if end is not None else None,
                                            "notes": "DEMO", "active": k != 7})
        if pl:
            prices = [{"baleId": b["id"], "price": round(b["_price"] * factor * rnd.uniform(0.97, 1.03), 2)}
                      for b in rnd.sample(bales, rnd.randint(40, 110))]
            call("PUT", f"/price-lists/{pl['id']}/prices", {"prices": prices})
            bump("listas de precios")

    # ---- ventas (se registran hoy y luego se reparten en el tiempo)
    orders = []
    sellable = lambda: [b for b in bales if b.get("active") and b["_stock"] >= 2]
    for n in range(170):
        pool = sellable()
        if not pool:
            break
        cust = rnd.choice(active_customers)
        items, total = [], 0.0
        for b in rnd.sample(pool, min(len(pool), rnd.randint(1, 3))):
            qty = rnd.randint(1, min(3, b["_stock"] - 1))
            price = round(b["_price"] * rnd.choice([1, 1, 1, 0.95, 0.9]), 2)
            items.append({"baleId": b["id"], "quantity": qty, "unitPrice": price})
            total += qty * price
        total = round(total, 2)
        ruc_customer = len(cust["documentNumber"]) == 11
        doc = "FACTURA" if ruc_customer and rnd.random() < 0.7 else rnd.choices(["BOLETA", "NOTA_VENTA"], [6, 4])[0]
        credit = rnd.random() < 0.45
        body = {"customerId": cust["id"], "notes": "DEMO", "items": items, "documentType": doc,
                "paymentCondition": "CREDITO" if credit else "CONTADO"}
        if credit:
            initial = round(total * rnd.choice([0, 0, 0.2, 0.3, 0.5]), 2)
            rest = round(total - initial, 2)
            k = rnd.choice([1, 1, 2, 3, 4])
            each = round(rest / k, 2)
            first = rnd.choice([7, 15, 30])
            body["installments"] = [{"dueDate": (TODAY + timedelta(days=first + 30 * j)).isoformat(),
                                     "amount": each if j < k - 1 else round(rest - each * (k - 1), 2)} for j in range(k)]
            body["dueDate"] = body["installments"][0]["dueDate"]
            if initial > 0:
                body["payments"] = [method_line(initial, non_cash, cash_m)]
        else:
            body["payments"] = split_payment(total, non_cash, cash_m)
        o = call("POST", "/orders", body)
        if not o:
            bump("ventas", False)
            continue
        for it in items:
            next(b for b in bales if b["id"] == it["baleId"])["_stock"] -= it["quantity"]
        orders.append(o)
        bump("ventas")
    print(f"ventas: {len(orders)}")

    # Algunas anuladas
    for o in rnd.sample(orders, min(6, len(orders))):
        r = call("PATCH", f"/orders/{o['id']}/status", {"status": "CANCELADO"}, quiet=True) \
            or call("PUT", f"/orders/{o['id']}/status", {"status": "CANCELADO"}, quiet=True)
        bump("ventas anuladas", bool(r))

    backdate_orders(orders)
    seed_details()
    seed_gallery()
    seed_cash_history()

    # Cobros a clientes que deben (abonos)
    rec = call("GET", "/receivables") or {"customers": []}
    for c in rec["customers"]:
        if rnd.random() < 0.45:
            amount = round(c["total"] * rnd.uniform(0.15, 0.8), 2)
            if amount >= 0.01:
                r = call("POST", f"/receivables/customers/{c['customerId']}/receipts",
                         {"receiptDate": TODAY.isoformat(), "payments": split_payment(amount, non_cash), "notes": "DEMO"})
                bump("cobros", bool(r))

    # ---- movimientos de caja
    for n in range(110):
        gasto = rnd.random() < 0.75
        m = rnd.choice([cash_m] * 3 + non_cash[:2]) if cash_m else rnd.choice(non_cash)
        r = call("POST", "/cash/movements", {
            "type": "GASTO" if gasto else "INGRESO", "method": m["kind"] if m["kind"] in ("EFECTIVO", "YAPE_PLIN", "TRANSFERENCIA", "TARJETA") else "EFECTIVO",
            "amount": round(rnd.uniform(3, 180) if gasto else rnd.uniform(10, 250), 2),
            "description": "DEMO " + (rnd.choice(EXPENSES) if gasto else rnd.choice(INCOMES)),
            "reference": op() if m["kind"] != "EFECTIVO" else None, "destination": rnd.choice(["94", "95"]) if gasto else None,
        }, quiet=True)
        bump("movimientos de caja", bool(r))

    # ---- sucursales y traslados
    branches = call("GET", "/company/branches") or []
    for name in ["DEMO Sucursal Gamarra", "DEMO Sucursal Arequipa"]:
        if len(branches) < 3 and not any(b["name"] == name for b in branches):
            nb = call("POST", "/company/branches", {"name": name, "address": f"Av. {rnd.choice(SURNAMES)} {rnd.randint(100, 900)}",
                                                   "phone": phone(), "isMain": False, "active": True})
            if nb:
                branches.append(nb)
    others = [b for b in branches if b["id"] != BRANCH]
    for n in range(110):
        if not others:
            break
        pool = [b for b in bales if not b["_lot"] and b["_stock"] >= 3]
        if not pool:
            break
        items = []
        for b in rnd.sample(pool, min(len(pool), rnd.randint(1, 2))):
            q = rnd.randint(1, 2)
            items.append({"baleId": b["id"], "quantity": q})
            b["_stock"] -= q
        r = call("POST", "/stock/transfers", {"fromBranchId": BRANCH, "toBranchId": rnd.choice(others)["id"], "notes": "DEMO", "items": items}, quiet=True)
        bump("traslados", bool(r))

    # ---- tienda: reservas y consultas
    for n in range(110):
        pool = [b for b in bales if b.get("active") and b["_stock"] >= 2]
        b = rnd.choice(pool)
        doc = dni()
        r = call("POST", "/store/reservations", {"baleId": b["id"], "quantity": 1, "notes": "DEMO", "customer": {
            "fullName": "DEMO " + person(), "documentNumber": doc, "phone": phone(), "email": f"r{doc}@demo.pe",
            "address": rnd.choice(DISTRICTS)}}, store=True, quiet=True)
        if r:
            b["_stock"] -= 1
        bump("reservas", bool(r))
    res = call("GET", "/reservations") or []
    res = res if isinstance(res, list) else res.get("content", [])
    for x in rnd.sample(res, min(15, len(res))):
        call("POST", f"/reservations/{x['id']}/cancel", {}, quiet=True)

    for n in range(110):
        b = rnd.choice(bales)
        name = person()
        r = call("POST", "/store/inquiries", {"name": "DEMO " + name, "email": f"consulta{n}@demo.pe", "phone": phone(),
                                              "baleId": b["id"] if rnd.random() < 0.7 else None, "message": rnd.choice(TOPICS)},
                 store=True, quiet=True)
        bump("consultas", bool(r))
    inq = call("GET", "/inquiries") or []
    inq = inq if isinstance(inq, list) else inq.get("content", [])
    for x in rnd.sample(inq, min(45, len(inq))):
        call("PUT", f"/inquiries/{x['id']}/answer", {"answer": "Hola, sí tenemos disponible. Te esperamos en tienda."}, quiet=True)
    for x in rnd.sample(inq, min(20, len(inq))):
        call("POST", f"/inquiries/{x['id']}/close", {}, quiet=True)

    # ---- usuarios
    roles = call("GET", "/roles") or []
    seller = next((r for r in roles if r.get("code") == "VENDEDOR"), roles[-1] if roles else None)
    for n in range(100):
        name = person()
        r = call("POST", "/users", {
            "email": f"demo.usuario{n + 1:03d}@shoesproject.pe", "fullName": "DEMO " + name,
            "password": "Dm!" + "".join(rnd.choice(string.ascii_letters + string.digits) for _ in range(14)),
            "active": rnd.random() > 0.1, "roleIds": [seller["id"]] if seller else [],
            "branchId": rnd.choice([b["id"] for b in branches]) if branches else None,
        }, quiet=True)
        bump("usuarios", bool(r))

    print("\nCreado:")
    for k, v in stats.items():
        print(f"  {k}: {v}")
    if errors:
        print("Rechazado por la API:")
        for k, v in errors.items():
            print(f"  {k}: {v}")


def method_line(amount, non_cash, cash_m=None):
    m = rnd.choice(non_cash + ([cash_m] * 2 if cash_m else []))
    line = {"paymentMethodId": m["id"], "amount": round(amount, 2)}
    if m.get("requiresReference"):
        line["reference"] = op()
    return line


def split_payment(amount, non_cash, cash_m=None):
    """Una o dos formas de pago que suman el monto."""
    amount = round(amount, 2)
    if amount < 2 or rnd.random() < 0.7:
        return [method_line(amount, non_cash, cash_m)]
    a = round(amount * rnd.uniform(0.3, 0.7), 2)
    first = method_line(a, non_cash, cash_m)
    second = method_line(round(amount - a, 2), non_cash)
    if second["paymentMethodId"] == first["paymentMethodId"] and "reference" not in second:
        second = method_line(round(amount - a, 2), [m for m in non_cash if m.get("requiresReference")] or non_cash)
    return [first, second]


def pay_purchase(p, day, non_cash):
    r = call("POST", f"/purchases/{p['id']}/payments", {"paymentDate": day.isoformat(), "amount": p["total"],
                                                        "paymentMethodId": (m := rnd.choice(non_cash))["id"],
                                                        "reference": op() if m.get("requiresReference") else None, "notes": "DEMO"}, quiet=True)
    bump("compras pagadas al contado", bool(r))


def backdate_orders(orders):
    """Reparte las ventas en los últimos ~170 días (la más antigua primero), con sus cuotas, cobros, kardex y asientos."""
    if not orders:
        return
    n = len(orders)
    offsets = sorted((rnd.randint(0, 170) for _ in range(n)), reverse=True)
    stmts = []
    for o, d in zip(sorted(orders, key=lambda x: x["id"]), offsets):
        if d == 0:
            continue
        oid, code = o["id"], o["code"]
        stmts.append(f"""
          update orders set issue_date = issue_date - {d}, due_date = due_date - {d},
                 created_at = created_at - interval '{d} days' where id = {oid};
          update order_installments set due_date = due_date - {d} where order_id = {oid};
          update journal_entries set entry_date = entry_date - {d}, period = to_char(entry_date - {d}, 'YYYYMM')
                 where source_ref in ('{code}') or source_ref in (select code from customer_receipts where order_id = {oid});
          update customer_receipts set receipt_date = receipt_date - {d}, created_at = created_at - interval '{d} days' where order_id = {oid};
          update inventory_movements set movement_date = movement_date - interval '{d} days' where order_id = {oid};""")
    for i in range(0, len(stmts), 40):
        sql("begin;" + "".join(stmts[i:i + 40]) + "commit;")
    print(f"ventas repartidas en el tiempo: {len(stmts)}")


# ---- ficha de la tienda: todo sale del fardo
BRANDS = ["Nike", "Adidas", "Puma", "Reebok", "New Balance", "Skechers", "Vans", "Converse", "Fila", "Asics",
          "Under Armour", "Timberland", "Caterpillar", "Clarks", "Steve Madden", "Crocs"]
COLORS = ["negro", "blanco", "gris", "azul marino", "rojo", "beige", "marrón", "rosado", "verde oliva", "multicolor"]
GENDERS = {"niño": "NINOS", "nino": "NINOS", "escolar": "NINOS", "ballerina": "MUJER", "tacon": "MUJER", "tacón": "MUJER",
           "sandalia": "MUJER", "bota de trabajo": "HOMBRE", "vestir": "HOMBRE", "botin": "UNISEX", "botín": "UNISEX"}
GRADE_TEXT = {
    "PRIMERA": "Calidad primera: pares seleccionados, sin uso o casi nuevos, listos para vitrina.",
    "SEGUNDA": "Calidad segunda: uso leve y buen estado general; algunos pares pueden necesitar limpieza.",
    "MIXTO": "Mixto: surtido de primera y segunda, la opción más económica para empezar.",
}


def store_details(category, grade, origin, pairs, weight, rng=None):
    """Marcas, tallas, género, colores, descripción y puntos de «Acerca de este fardo» coherentes con el fardo."""
    r = rng or rnd
    cat = category.replace("DEMO ", "").lower()
    gender = next((g for k, g in GENDERS.items() if k in cat), r.choice(["UNISEX", "MIXTO", "HOMBRE", "MUJER"]))
    lo, hi = {"NINOS": (24, 34), "MUJER": (35, 40), "HOMBRE": (39, 45)}.get(gender, (35, 43))
    lo += r.randint(0, 1)
    brands = ", ".join(r.sample(BRANDS, r.randint(3, 5)))
    colors = ", ".join(r.sample(COLORS, r.randint(2, 4)))
    pairs_txt = f"Aprox. {pairs} pares por fardo ({weight} kg), clasificados a mano." if pairs else "Pares clasificados a mano."
    highlights = "\n".join([
        GRADE_TEXT[grade],
        f"Marcas que suelen venir: {brands}.",
        f"Tallas de la {lo} a la {hi}; colores frecuentes: {colors}.",
        pairs_txt,
        f"Importación directa desde {origin}: fardo sellado de origen.",
        "Ideal para reventa en tienda, feria o redes sociales.",
    ])
    description = (f"Fardo de {cat} calidad {grade.lower()} importado de {origin}. "
                   f"Trae modelos de {brands.split(', ')[0]} y otras marcas reconocidas, en tallas {lo}–{hi}. "
                   "El contenido exacto varía en cada fardo; pídenos fotos o video antes de comprar.")
    return {"brands": brands, "sizeRange": f"{lo} – {hi}", "gender": gender, "colors": colors,
            "highlights": highlights, "description": description}


def q(v):
    return "null" if v is None else "'" + str(v).replace("'", "''") + "'"


def seed_details():
    """Completa la ficha de tienda de los fardos demo que aún no la tienen."""
    rows = sql("select b.id, c.name, b.grade, coalesce(b.origin, 'EE. UU.'), coalesce(b.pairs_approx, 0), coalesce(b.weight_kg, 0) "
               "from bales b join categories c on c.id = b.category_id where b.code like 'D-%' and b.highlights is null").splitlines()
    stmts = []
    for row in rows:
        bid, cat, grade, origin, pairs, weight = row.split("|")
        d = store_details(cat, grade, origin, int(pairs), float(weight), random.Random(int(bid)))
        stmts.append(f"update bales set brands = {q(d['brands'])}, size_range = {q(d['sizeRange'])}, gender = {q(d['gender'])}, "
                     f"colors = {q(d['colors'])}, highlights = {q(d['highlights'])}, description = {q(d['description'])} where id = {bid};")
    for i in range(0, len(stmts), 50):
        sql("begin;" + "".join(stmts[i:i + 50]) + "commit;")
    print(f"fichas de tienda completadas: {len(stmts)}")


GALLERY_SQL = """
insert into bale_images (company_id, bale_id, position, url, active, created_at)
select b.company_id, b.id, g.n, 'https://picsum.photos/seed/' || b.code || '-' || g.n || '/800/800', true, now()
from bales b cross join generate_series(1, 2 + (b.id % 4)) as g(n)
where b.code like 'D-%' and b.image_url is not null
  and (select count(*) from bale_images i where i.bale_id = b.id) = 1;
"""


def seed_gallery():
    """Varias fotos por fardo demo (la vitrina muestra la galería en la tarjeta y en la ficha)."""
    sql(GALLERY_SQL)
    print("galería de fotos de los fardos demo lista")


# ---------------------------------------------------------------- historial de cajas (turnos cerrados)

CASHIERS = ["admin@shoesproject.pe", "demo.usuario001@shoesproject.pe", "demo.usuario002@shoesproject.pe",
            "demo.usuario003@shoesproject.pe"]
DAY_EXPENSES = [("DEMO Movilidad", "6311", 8, 40), ("DEMO Útiles de oficina", "6599", 10, 60), ("DEMO Limpieza", "6599", 10, 45),
                ("DEMO Flete de mercadería", "6311", 40, 220), ("DEMO Refrigerio del personal", "6599", 15, 60),
                ("DEMO Bolsas y embalaje", "6599", 12, 80), ("DEMO Recarga de celular", "6599", 10, 30)]
DAY_INCOMES = [("DEMO Venta de cajas vacías", "7599", 5, 40), ("DEMO Reembolso de flete", "7599", 20, 90)]
SALE_METHODS = ["EFECTIVO"] * 5 + ["YAPE_PLIN"] * 4 + ["TARJETA"] * 2 + ["TRANSFERENCIA"] * 2 + ["DEPOSITO"]
CASH_NOTE = "DEMO cierre histórico"


def count_detail(amount, rnd):
    """Reparte el efectivo contado en billetes y monedas (mismo formato que el arqueo de la app: 200x3;0.5x2)."""
    cents = int(round(amount * 100))
    parts = []
    for d in [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1]:
        dc = int(round(d * 100))
        n = cents // dc
        if d >= 100 and n > 0 and rnd.random() < 0.5:
            n = max(0, n - rnd.randint(0, n))  # no siempre hay billetes grandes
        if n:
            parts.append(f"{d:g}x{n}")
            cents -= n * dc
    return ";".join(parts)


def seed_cash_history(days=45):
    """Turnos de caja ya cerrados en días pasados, por sucursal, con ventas, gastos, ingresos y arqueo
    (la mayoría cuadra; algunos con faltante o sobrante) para ver el reporte de cajas por día."""
    if sql(f"select count(*) from cash_sessions where notes = '{CASH_NOTE}'") != "0":
        print("historial de cajas: ya existe")
        return
    company = sql("select id from companies order by id limit 1")
    branches = [int(x) for x in sql(f"select id from branches where company_id = {company} and active order by is_main desc, id").split()]
    rnd = random.Random(2026)
    sale_no = 0
    created = 0
    for back in range(days, 0, -1):
        day = TODAY - timedelta(days=back)
        if day.weekday() == 6:  # domingo cerrado
            continue
        for bi, branch in enumerate(branches):
            if bi > 0 and rnd.random() < 0.15:  # a veces la sucursal no abre
                continue
            opened = datetime.combine(day, time(8, 30)) + timedelta(minutes=rnd.randint(0, 75))
            closed = datetime.combine(day, time(19, 0)) + timedelta(minutes=rnd.randint(0, 120))
            opening = rnd.choice([100, 150, 200, 300, 500])
            cashier = CASHIERS[(bi + back) % len(CASHIERS)]
            span = int((closed - opened).total_seconds() // 60) - 10
            moves = []

            def add(kind, direction, method, amount, desc, account=None, ref=None, active=True):
                at = opened + timedelta(minutes=rnd.randint(5, span))
                moves.append((at, kind, direction, method, round(amount, 2), desc, ref, account, active))

            for _ in range(rnd.randint(4, 14) if bi == 0 else rnd.randint(2, 8)):
                sale_no += 1
                who = f"{rnd.choice(NAMES)} {rnd.choice(['Quispe', 'Mamani', 'Flores', 'Huamán', 'Rojas', 'Torres', 'Díaz'])}"
                method = rnd.choice(SALE_METHODS)
                amount = rnd.choice([rnd.uniform(120, 600), rnd.uniform(600, 1800), rnd.uniform(1800, 3200)])
                add("COBRO", "I", method, amount, f"Cobro venta mostrador CH-{sale_no:05d} · {who}",
                    ref=None if method == "EFECTIVO" else f"OP{rnd.randint(100000, 999999)}")
            for _ in range(rnd.randint(1, 4)):
                desc, acc, lo, hi = rnd.choice(DAY_EXPENSES)
                add("GASTO", "E", "EFECTIVO" if rnd.random() < 0.8 else "YAPE_PLIN", rnd.uniform(lo, hi), desc, acc)
            if rnd.random() < 0.35:
                desc, acc, lo, hi = rnd.choice(DAY_INCOMES)
                add("INGRESO", "I", "EFECTIVO", rnd.uniform(lo, hi), desc, acc)
            if rnd.random() < 0.2:
                add("PAGO_PROVEEDOR", "E", rnd.choice(["EFECTIVO", "TRANSFERENCIA"]), rnd.uniform(150, 900),
                    "DEMO Pago a proveedor · adelanto de fardos")
            # De vez en cuando se anula un cobro (queda el original inactivo y su contrapartida)
            if rnd.random() < 0.12:
                cobros = [i for i, m in enumerate(moves) if m[1] == "COBRO"]
                i = rnd.choice(cobros)
                at, kind, direction, method, amount, desc, ref, account, _ = moves[i]
                moves[i] = (at, kind, direction, method, amount, desc, ref, account, False)
                moves.append((at + timedelta(minutes=3), "ANULACION", "E", method, amount, "Anulación · " + desc, ref, None, True))

            cash_in = sum(m[4] for m in moves if m[3] == "EFECTIVO" and m[2] == "I")
            cash_out = sum(m[4] for m in moves if m[3] == "EFECTIVO" and m[2] == "E")
            expected = round(opening + cash_in - cash_out, 2)
            r = rnd.random()
            diff = 0.0 if r < 0.68 else round(-rnd.choice([rnd.uniform(0.1, 5), rnd.uniform(5, 60)]), 2) if r < 0.9 \
                else round(rnd.uniform(0.1, 20), 2)
            counted = round(expected + diff, 2)
            note = CASH_NOTE + ("" if diff == 0 else " · faltante en el arqueo" if diff < 0 else " · sobrante en el arqueo")
            values = ",".join(
                f"({q(m[0])}, {q(m[1])}, {q(m[2])}, {q(m[3])}, {m[4]}, {q(m[5])}, {q(m[6])}, {q(m[7])}, {q(cashier)}, {str(m[8]).lower()}, {q(m[0])})"
                for m in sorted(moves))
            sql(f"""begin;
with s as (
  insert into cash_sessions (code, opened_at, opened_by, opening_amount, closed_at, closed_by, expected_cash, counted_cash,
                             difference, count_detail, status, notes, active, created_at, updated_at, company_id, branch_id)
  values ('TMP-' || substr(md5(random()::text), 1, 20), {q(opened)}, {q(cashier)}, {opening}, {q(closed)}, {q(cashier)}, {expected}, {counted},
          {round(counted - expected, 2)}, {q(count_detail(counted, rnd))}, 'CERRADA', {q(note)}, true, {q(opened)}, {q(closed)},
          {company}, {branch})
  returning id)
insert into cash_movements (session_id, movement_date, type, direction, method, amount, description, reference, account_code,
                            created_by, active, created_at, company_id)
select s.id, v.at::timestamp, v.type, v.dir, v.method, v.amount, v.descr, v.ref, v.acc, v.cby, v.act, v.cat::timestamp, {company}
from s, (values {values}) as v(at, type, dir, method, amount, descr, ref, acc, cby, act, cat);
update cash_sessions set code = 'CAJ-' || lpad(id::text, 6, '0') where code like 'TMP-%';
commit;""")
            created += 1
    print(f"historial de cajas: {created} turnos cerrados en {days} días")


if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "cajas":
    seed_cash_history()
    sys.exit(0)

if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] in ("gallery", "details"):
    seed_details()
    seed_gallery()
    sys.exit(0)

if __name__ == "__main__":
    main()

package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/**
 * El recorrido de la exposición, paso a paso y en orden, sobre una empresa nueva:
 * plataforma → tienda web → venta con boleta → compra en cuotas → lotes → sucursales → SUNAT → suspender.
 * Si este test pasa, la demo no debería mostrar errores.
 */
@QuarkusTest
class DemoTourTest {

    private static String login(String email, String password) {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void fullPresentationTour() {
        LocalDate today = LocalDate.now();

        // ---- 1. Superadmin: da de alta una tienda con el plan Pro
        String sa = login("superadmin@shoesproject.pe", "super123");
        given().auth().oauth2(sa).get("/api/v1/platform/summary").then().statusCode(200);
        int planPro = given().auth().oauth2(sa).get("/api/v1/platform/plans")
                .then().statusCode(200).extract().path("data.find { it.code == 'PRO' }.id");
        given().auth().oauth2(sa).contentType(ContentType.JSON)
                .body("{\"tradeName\":\"Zapatillas Demo\",\"slug\":\"zapatillas-demo\",\"planId\":" + planPro + ",\"months\":12,"
                        + "\"adminName\":\"Dueña Demo\",\"adminEmail\":\"demo@zapatillas.pe\",\"adminPassword\":\"demo1234\"}")
                .post("/api/v1/platform/companies")
                .then().statusCode(200).body("data.operational", is(true));

        // ---- 2. La dueña entra a su panel: menú, empresa e inicio
        String t = login("demo@zapatillas.pe", "demo1234");
        given().auth().oauth2(t).get("/api/v1/auth/menu").then().statusCode(200)
                .body("data.title", hasItems("Vender", "Productos", "Compras", "Caja y SUNAT", "Configuración"));
        given().auth().oauth2(t).get("/api/v1/company").then().statusCode(200).body("data.tradeName", is("Zapatillas Demo"));
        given().auth().oauth2(t).get("/api/v1/receivables").then().statusCode(200);
        given().auth().oauth2(t).get("/api/v1/payables/schedule").then().statusCode(200);
        given().auth().oauth2(t).get("/api/v1/lots?onlyWithStock=true").then().statusCode(200);

        // ---- 3. Productos: categoría, fardo normal y fardo con lotes; saldo inicial del kardex
        int cat = given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"name\":\"Deportivas\"}")
                .post("/api/v1/categories").then().statusCode(201).extract().path("data.id");
        int fardo = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"code\":\"FD-100\",\"name\":\"Fardo deportivo primera\",\"categoryId\":" + cat
                        + ",\"grade\":\"PRIMERA\",\"price\":1850,\"stock\":10}")
                .post("/api/v1/bales").then().statusCode(201).extract().path("data.id");
        int fardoLotes = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"code\":\"FD-200\",\"name\":\"Fardo urbano con lotes\",\"categoryId\":" + cat
                        + ",\"grade\":\"SEGUNDA\",\"price\":1200,\"stock\":0,\"lotControl\":true}")
                .post("/api/v1/bales").then().statusCode(201).extract().path("data.id");
        for (int id : new int[]{fardo, fardoLotes}) {
            given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"baleId\":" + id + ",\"unitCost\":1000}")
                    .post("/api/v1/inventory/opening").then().statusCode(200);
        }

        // ---- 4. Tienda web del cliente: ve los fardos y hace un pedido
        given().header("X-Store", "zapatillas-demo").get("/api/v1/store/info").then().statusCode(200)
                .body("data.name", is("Zapatillas Demo"));
        given().header("X-Store", "zapatillas-demo").get("/api/v1/bales?active=true").then().statusCode(200)
                .body("data.content.size()", is(2));
        String webOrder = given().header("X-Store", "zapatillas-demo").contentType(ContentType.JSON)
                .body("{\"customer\":{\"fullName\":\"Cliente Web\",\"documentNumber\":\"45678912\",\"phone\":\"987654321\"},"
                        + "\"items\":[{\"baleId\":" + fardo + ",\"quantity\":1}]}")
                .post("/api/v1/store/orders").then().statusCode(201).extract().path("data.code");
        given().header("X-Store", "zapatillas-demo").get("/api/v1/store/track?code=" + webOrder + "&key=45678912")
                .then().statusCode(200);

        // ---- 5. Caja y venta con boleta, pagada en efectivo
        given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"openingAmount\":100}")
                .post("/api/v1/cash/open").then().statusCode(200);
        int cliente = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"fullName\":\"María López\",\"documentNumber\":\"41234567\",\"phone\":\"999888777\"}")
                .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");
        int venta = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"customerId\":" + cliente + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":" + fardo
                        + ",\"quantity\":2,\"unitPrice\":1800}],\"payments\":[{\"method\":\"EFECTIVO\",\"amount\":3600}]}")
                .post("/api/v1/orders").then().statusCode(201)
                .body("data.documentCode", startsWith("B001-"))
                .body("data.total", is(3600.0f))
                .extract().path("data.id");
        given().auth().oauth2(t).get("/api/v1/orders/" + venta).then().statusCode(200).body("data.balance", is(0.0f));
        given().auth().oauth2(t).get("/api/v1/cash/current").then().statusCode(200).body("data.currentCash", is(3700.0f));

        // ---- 6. Compra al crédito en 3 cuotas y pago de la primera
        int prov = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20123456786\",\"name\":\"Importadora Demo SAC\",\"phone\":\"014445555\",\"creditDays\":30}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        int compra = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"supplierId\":" + prov + ",\"documentType\":\"FACTURA\",\"documentNumber\":\"F001-555\",\"issueDate\":\"" + today
                        + "\",\"paymentCondition\":\"CREDITO\",\"items\":[{\"baleId\":" + fardo + ",\"quantity\":3,\"unitCost\":1000}],"
                        + "\"installments\":[{\"dueDate\":\"" + today.plusMonths(1) + "\",\"amount\":1180},"
                        + "{\"dueDate\":\"" + today.plusMonths(2) + "\",\"amount\":1180},"
                        + "{\"dueDate\":\"" + today.plusMonths(3) + "\",\"amount\":1180}]}")
                .post("/api/v1/purchases").then().statusCode(201)
                .body("data.total", is(3540.0f))
                .body("data.installments.size()", is(3))
                .extract().path("data.id");
        given().auth().oauth2(t).get("/api/v1/payables/schedule").then().body("data.size()", is(3));
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"paymentDate\":\"" + today + "\",\"amount\":1180,\"method\":\"TRANSFERENCIA\",\"reference\":\"OP-1\"}")
                .post("/api/v1/purchases/" + compra + "/payments").then().statusCode(200)
                .body("data.installments[0].status", is("PAGADA"));
        given().auth().oauth2(t).get("/api/v1/payables/schedule").then().body("data.size()", is(2));

        // ---- 7. Lotes: dos compras con lote y vencimiento; la venta sale sola del que vence antes
        for (String[] lot : new String[][]{{"LOTE-ENERO", "90"}, {"LOTE-FEBRERO", "20"}}) {
            given().auth().oauth2(t).contentType(ContentType.JSON)
                    .body("{\"supplierId\":" + prov + ",\"documentType\":\"FACTURA\",\"issueDate\":\"" + today
                            + "\",\"paymentCondition\":\"CONTADO\",\"paymentMethod\":\"TRANSFERENCIA\",\"items\":[{\"baleId\":" + fardoLotes
                            + ",\"quantity\":2,\"unitCost\":800,\"lotCode\":\"" + lot[0] + "\",\"expiresAt\":\"" + today.plusDays(Long.parseLong(lot[1])) + "\"}]}")
                    .post("/api/v1/purchases").then().statusCode(201);
        }
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"customerId\":" + cliente + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":" + fardoLotes + ",\"quantity\":1}]}")
                .post("/api/v1/orders").then().statusCode(201);
        int lotFeb = given().auth().oauth2(t).get("/api/v1/lots?baleId=" + fardoLotes).then().statusCode(200)
                .body("data.find { it.code == 'LOTE-FEBRERO' }.stock", is(1))
                .body("data.find { it.code == 'LOTE-FEBRERO' }.status", is("POR_VENCER"))
                .body("data.find { it.code == 'LOTE-ENERO' }.stock", is(2))
                .extract().path("data.find { it.code == 'LOTE-FEBRERO' }.id");
        given().auth().oauth2(t).get("/api/v1/lots/" + lotFeb + "/trace").then().statusCode(200)
                .body("data[0].who", is("María López"));

        // ---- 8. Sucursales: abrir una, pasarle fardos y vender ahí con su serie
        int main = given().auth().oauth2(t).get("/api/v1/company/branches").then().statusCode(200)
                .extract().path("data.find { it.isMain }.id");
        int norte = given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"name\":\"Tienda Norte\"}")
                .post("/api/v1/company/branches").then().statusCode(200).extract().path("data.id");
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"fromBranchId\":" + main + ",\"toBranchId\":" + norte + ",\"items\":[{\"baleId\":" + fardo + ",\"quantity\":2},"
                        + "{\"baleId\":" + fardoLotes + ",\"quantity\":1}]}")
                .post("/api/v1/stock/transfers").then().statusCode(201).body("data.totalUnits", is(3));
        given().auth().oauth2(t).header("X-Branch", norte).get("/api/v1/cash/current").then().statusCode(200);
        given().auth().oauth2(t).header("X-Branch", norte).contentType(ContentType.JSON)
                .body("{\"customerId\":" + cliente + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":" + fardo + ",\"quantity\":1}],"
                        + "\"payments\":[{\"method\":\"YAPE_PLIN\",\"amount\":1850}]}")
                .post("/api/v1/orders").then().statusCode(201).body("data.documentCode", startsWith("B002-"));
        given().auth().oauth2(t).header("X-Branch", norte).get("/api/v1/stock").then().statusCode(200)
                .body("data.find { it.baleId == " + fardo + " }.stock", is(1));
        given().auth().oauth2(t).header("X-Branch", norte).get("/api/v1/orders").then().statusCode(200)
                .body("data.content.size()", is(1));

        // ---- 9. SUNAT del mes según el régimen
        int y = today.getYear(), m = today.getMonthValue();
        given().auth().oauth2(t).get("/api/v1/sunat/monthly?year=" + y + "&month=" + m).then().statusCode(200)
                .body("data.regime", is("MYPE"))
                .body("data.form", is("621"))
                .body("data.totalToPay", greaterThan(0))
                .body("data.steps.size()", greaterThan(3));
        for (String regime : new String[]{"NRUS", "RER", "GENERAL", "MYPE"}) {
            given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"taxRegime\":\"" + regime + "\"}")
                    .put("/api/v1/company/tax-regime").then().statusCode(200);
            given().auth().oauth2(t).get("/api/v1/sunat/monthly?year=" + y + "&month=" + m).then().statusCode(200)
                    .body("data.regime", is(regime));
        }

        // ---- 10. Cierre de caja
        given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"countedCash\":3700}")
                .post("/api/v1/cash/close").then().statusCode(200).body("data.difference", is(0.0f));

        // ---- 11. Superadmin suspende la tienda: ya no entra; la reactiva
        int companyId = given().auth().oauth2(sa).get("/api/v1/platform/companies")
                .then().extract().path("data.find { it.slug == 'zapatillas-demo' }.id");
        given().auth().oauth2(sa).contentType(ContentType.JSON).body("{}")
                .post("/api/v1/platform/companies/" + companyId + "/suspend").then().statusCode(200);
        given().contentType(ContentType.JSON).body("{\"email\":\"demo@zapatillas.pe\",\"password\":\"demo1234\"}")
                .post("/api/v1/auth/login").then().statusCode(401);
        given().auth().oauth2(sa).contentType(ContentType.JSON).body("{}")
                .post("/api/v1/platform/companies/" + companyId + "/activate").then().statusCode(200);
        login("demo@zapatillas.pe", "demo1234");
    }
}

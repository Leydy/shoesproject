package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Compras con varios pagos, formas de pago configurables, n.° de operación único y afectación IGV por línea. */
@QuarkusTest
class PurchasePaymentsTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    private int methodId(String token, String name) {
        List<Map<String, Object>> list = given().auth().oauth2(token).get("/api/v1/payment-methods")
                .then().statusCode(200).extract().path("data");
        return list.stream().filter(m -> name.equals(m.get("name"))).map(m -> (Integer) m.get("id")).findFirst().orElseThrow();
    }

    @Test
    void cashPurchasePaidWithSeveralMethodsAndUniqueOperationNumbers() {
        String token = login();
        String today = LocalDate.now().toString();
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":3,\"unitCost\":50}").post("/api/v1/inventory/opening");

        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20555666773\",\"name\":\"Pagos Mixtos SAC\",\"creditDays\":0}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        int plin = methodId(token, "Plin");
        int yape = methodId(token, "Yape");
        int transfer = methodId(token, "Transferencia");

        // Nota de venta (sin IGV) por 100: Plin 20 + Transferencia 20 + Yape 60
        String base = "{\"supplierId\":" + supplierId + ",\"documentType\":\"NOTA_VENTA\",\"issueDate\":\"" + today
                + "\",\"paymentCondition\":\"CONTADO\",\"items\":[{\"baleId\":3,\"quantity\":2,\"unitCost\":50}],\"payments\":[";

        // Si los pagos no suman el total, se rechaza
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "{\"paymentMethodId\":" + yape + ",\"amount\":60,\"reference\":\"OP-1\"}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("suman"));

        // Forma que pide n.° de operación sin él: se rechaza
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "{\"paymentMethodId\":" + yape + ",\"amount\":100}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("operación"));

        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "{\"paymentMethodId\":" + plin + ",\"amount\":20,\"reference\":\"PL-777\"},"
                        + "{\"paymentMethodId\":" + transfer + ",\"amount\":20,\"reference\":\"TR-777\"},"
                        + "{\"paymentMethodId\":" + yape + ",\"amount\":60,\"reference\":\"YP-777\"}]}")
                .post("/api/v1/purchases").then().statusCode(201)
                .body("data.status", is("PAGADA"))
                .body("data.payments.size()", is(3))
                .body("data.payments.paymentMethodName", hasItems("Plin", "Transferencia", "Yape"));

        // El n.° de operación ya existe con esa forma de pago
        given().auth().oauth2(token).get("/api/v1/payment-methods/check-reference?methodId=" + yape + "&reference=yp-777")
                .then().statusCode(200).body("data.exists", is(true)).body("data.message", containsString("Pagos Mixtos SAC"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "{\"paymentMethodId\":" + yape + ",\"amount\":100,\"reference\":\"YP-777\"}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("ya se registró"));
        // Repetido dentro de la misma compra
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "{\"paymentMethodId\":" + plin + ",\"amount\":50,\"reference\":\"X-1\"},"
                        + "{\"paymentMethodId\":" + plin + ",\"amount\":50,\"reference\":\"x-1\"}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("repetido"));
    }

    @Test
    void igvDependsOnEachLineTaxAffectation() {
        String token = login();
        given().auth().oauth2(token).get("/api/v1/tax-affectations?active=true")
                .then().statusCode(200).body("data.code", hasItems("10", "20", "30", "40"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":1,\"unitCost\":80}").post("/api/v1/inventory/opening");
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":2,\"unitCost\":80}").post("/api/v1/inventory/opening");

        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20444333228\",\"name\":\"Afectaciones SAC\",\"creditDays\":30}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");

        // Factura: 100 gravado (IGV 18) + 100 exonerado (sin IGV) = 218, al crédito
        String body = "{\"supplierId\":" + supplierId + ",\"documentType\":\"FACTURA\",\"documentNumber\":\"F001-9090\",\"issueDate\":\""
                + LocalDate.now() + "\",\"paymentCondition\":\"CREDITO\",\"items\":["
                + "{\"baleId\":1,\"quantity\":1,\"unitCost\":100,\"taxAffectationCode\":\"10\"},"
                + "{\"baleId\":2,\"quantity\":1,\"unitCost\":100,\"taxAffectationCode\":\"20\"}]}";
        given().auth().oauth2(token).contentType(ContentType.JSON).body(body)
                .post("/api/v1/purchases").then().statusCode(201)
                .body("data.igv", is(18.0f))
                .body("data.total", is(218.0f))
                .body("data.taxSummary.taxed", is(100.0f))
                .body("data.taxSummary.exempt", is(100.0f));

        // Una afectación gratuita (retiro) no se puede comprar
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(body.replace("F001-9090", "F001-9091").replace("\"20\"}", "\"21\"}"))
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("onerosas"));
    }

    @Test
    void paymentMethodsMaintenance() {
        String token = login();
        int id = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"name\":\"Transferencia BBVA\",\"kind\":\"TRANSFERENCIA\",\"requiresReference\":true}")
                .post("/api/v1/payment-methods").then().statusCode(201).extract().path("data.id");
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"name\":\"transferencia bbva\",\"kind\":\"DEPOSITO\"}")
                .post("/api/v1/payment-methods").then().statusCode(409);
        given().auth().oauth2(token).delete("/api/v1/payment-methods/" + id).then().statusCode(200);
    }

    @Test
    void creditWithDownPayment() {
        String token = login();
        for (int bale : new int[] {1, 2}) {
            given().auth().oauth2(token).contentType(ContentType.JSON)
                    .body("{\"baleId\":" + bale + ",\"unitCost\":80}").post("/api/v1/inventory/opening");
        }
        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20777888995\",\"name\":\"Adelantos SAC\",\"creditDays\":30}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        List<Map<String, Object>> methods = given().auth().oauth2(token).get("/api/v1/payment-methods")
                .then().statusCode(200).extract().path("data");
        Object yape = methods.stream().filter(m -> "Yape".equals(m.get("name"))).findFirst().orElseThrow().get("id");

        LocalDate today = LocalDate.now();
        String base = "{\"supplierId\":" + supplierId + ",\"documentType\":\"BOLETA\",\"issueDate\":\"" + today
                + "\",\"paymentCondition\":\"CREDITO\",\"items\":[{\"baleId\":1,\"quantity\":2,\"unitCost\":100}],";

        // 200 al crédito: adelanto 50 por Yape y el saldo (150) en 2 cuotas
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":50,\"reference\":\"ADV-001\"}],"
                        + "\"installments\":[{\"dueDate\":\"" + today.plusDays(30) + "\",\"amount\":75},"
                        + "{\"dueDate\":\"" + today.plusDays(60) + "\",\"amount\":75}]}")
                .post("/api/v1/purchases").then().statusCode(201)
                .body("data.total", is(200.0f))
                .body("data.paid", is(50.0f))
                .body("data.balance", is(150.0f))
                .body("data.installments.size()", is(3))
                .body("data.installments[0].status", is("PAGADA"))
                .body("data.installments[1].balance", is(75.0f))
                .body("data.dueDate", is(today.plusDays(30).toString()));

        // Sin calendario: el saldo queda en una sola cuota al vencimiento
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "\"dueDate\":\"" + today.plusDays(15) + "\",\"payments\":[{\"paymentMethodId\":" + yape
                        + ",\"amount\":20,\"reference\":\"ADV-002\"}]}")
                .post("/api/v1/purchases").then().statusCode(201)
                .body("data.installments.size()", is(2))
                .body("data.installments[1].amount", is(180.0f));

        // Cuotas que no cubren el saldo, o un adelanto igual al total, se rechazan
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":50,\"reference\":\"ADV-003\"}],"
                        + "\"installments\":[{\"dueDate\":\"" + today.plusDays(30) + "\",\"amount\":200}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("saldo"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":200,\"reference\":\"ADV-004\"}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("menor al total"));
    }

    @Test
    void purchaseLinesSplitIntoLots() {
        String token = login();
        for (int bale : new int[] {1, 2}) {
            given().auth().oauth2(token).contentType(ContentType.JSON)
                    .body("{\"baleId\":" + bale + ",\"unitCost\":80}").post("/api/v1/inventory/opening");
        }
        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20888999001\",\"name\":\"Lotes SAC\",\"creditDays\":0}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        List<String> codes = given().auth().oauth2(token).get("/api/v1/lots/next-codes?count=2")
                .then().statusCode(200).body("data.size()", is(2)).extract().path("data");

        LocalDate today = LocalDate.now();
        String head = "{\"supplierId\":" + supplierId + ",\"documentType\":\"NOTA_VENTA\",\"issueDate\":\"" + today
                + "\",\"paymentCondition\":\"CREDITO\",\"items\":[";
        // 5 unidades: 3 en el lote propuesto y 2 en uno sin código (se genera el siguiente correlativo)
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(head + "{\"baleId\":2,\"quantity\":5,\"unitCost\":40,\"lots\":["
                        + "{\"code\":\"" + codes.get(0) + "\",\"quantity\":3,\"expiresAt\":\"" + today.plusMonths(6) + "\"},"
                        + "{\"quantity\":2}]}]}")
                .post("/api/v1/purchases").then().log().ifValidationFails().statusCode(201)
                .body("data.items[0].lots.size()", is(2))
                .body("data.items[0].lots[0].code", is(codes.get(0)))
                .body("data.items[0].lots[0].quantity", is(3))
                .body("data.items[0].lots[1].code", is(codes.get(1)));
        given().auth().oauth2(token).get("/api/v1/lots/check-code?code=" + codes.get(0).toLowerCase())
                .then().statusCode(200).body("data", is(true));

        // Lotes que no suman la línea, o un código ya usado, se rechazan
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(head + "{\"baleId\":2,\"quantity\":5,\"unitCost\":40,\"lots\":[{\"code\":\"X-1\",\"quantity\":4}]}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("suman 4"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(head + "{\"baleId\":1,\"quantity\":1,\"unitCost\":40,\"lots\":[{\"code\":\"" + codes.get(0) + "\",\"quantity\":1}]}]}")
                .post("/api/v1/purchases").then().statusCode(409).body("message", containsString("ya existe"));
    }

    @Test
    void purchasesPageFiltersAndStats() {
        String token = login();
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":1,\"unitCost\":80}").post("/api/v1/inventory/opening");
        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20666555440\",\"name\":\"Filtros Unicos SAC\",\"creditDays\":15}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        LocalDate today = LocalDate.now();
        for (String doc : new String[] {"F009-1", "F009-2"}) {
            given().auth().oauth2(token).contentType(ContentType.JSON)
                    .body("{\"supplierId\":" + supplierId + ",\"documentType\":\"FACTURA\",\"documentNumber\":\"" + doc
                            + "\",\"issueDate\":\"" + today + "\",\"paymentCondition\":\"CREDITO\",\"dueDate\":\""
                            + today.plusDays(3) + "\",\"items\":[{\"baleId\":1,\"quantity\":1,\"unitCost\":100,"
                            + "\"lots\":[{\"code\":\"FLT-" + doc.substring(5) + "\",\"quantity\":1}]}]}")
                    .post("/api/v1/purchases").then().statusCode(201);
        }
        given().auth().oauth2(token).get("/api/v1/purchases/page?supplierId=" + supplierId + "&size=1&sort=total&dir=asc")
                .then().statusCode(200)
                .body("data.totalElements", is(2)).body("data.totalPages", is(2)).body("data.content.size()", is(1))
                .body("data.sumTotal", is(236.0f)).body("data.sumBalance", is(236.0f));
        given().auth().oauth2(token).get("/api/v1/purchases/page?q=filtros unicos&due=SOON&balance=WITH&documentType=FACTURA")
                .then().statusCode(200).body("data.totalElements", is(2));
        given().auth().oauth2(token).get("/api/v1/purchases/page?lot=flt-2")
                .then().statusCode(200).body("data.totalElements", is(1)).body("data.content[0].documentNumber", is("F009-2"));
        given().auth().oauth2(token).get("/api/v1/purchases/page?supplierId=" + supplierId + "&due=OVERDUE")
                .then().statusCode(200).body("data.totalElements", is(0));
        given().auth().oauth2(token).get("/api/v1/purchases/page?minTotal=500")
                .then().statusCode(200).body("data.content.findAll { it.supplierId == " + supplierId + " }.size()", is(0));
        given().auth().oauth2(token).get("/api/v1/purchases/stats")
                .then().statusCode(200).body("data.soonCount", greaterThanOrEqualTo(2));
    }

    @Test
    void supplierPaidWithSeveralMethodsAndLedgerBalances() {
        String token = login();
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":1,\"unitCost\":80}").post("/api/v1/inventory/opening");
        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20555444339\",\"name\":\"Estado Cuenta SAC\",\"creditDays\":30}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        List<Map<String, Object>> methods = given().auth().oauth2(token).get("/api/v1/payment-methods")
                .then().statusCode(200).extract().path("data");
        Object yape = methods.stream().filter(m -> "Yape".equals(m.get("name"))).findFirst().orElseThrow().get("id");
        Object plin = methods.stream().filter(m -> "Plin".equals(m.get("name"))).findFirst().orElseThrow().get("id");

        LocalDate today = LocalDate.now();
        // Dos compras de 100 (boleta, sin IGV): la primera en 2 cuotas de 50, la segunda en una sola
        String head = "{\"supplierId\":" + supplierId + ",\"documentType\":\"BOLETA\",\"issueDate\":\"" + today
                + "\",\"paymentCondition\":\"CREDITO\",\"items\":[{\"baleId\":1,\"quantity\":1,\"unitCost\":100}]";
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(head + ",\"installments\":[{\"dueDate\":\"" + today + "\",\"amount\":50},{\"dueDate\":\""
                        + today.plusDays(30) + "\",\"amount\":50}]}")
                .post("/api/v1/purchases").then().statusCode(201);
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(head + ",\"dueDate\":\"" + today.plusDays(15) + "\"}")
                .post("/api/v1/purchases").then().statusCode(201);

        // 120 = Yape 30 + Plin 90: cubre la cuota 1 (50), la compra 2 (vence antes, 100) parcialmente…
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"paymentDate\":\"" + today + "\",\"payments\":["
                        + "{\"paymentMethodId\":" + yape + ",\"amount\":30,\"reference\":\"EC-Y1\"},"
                        + "{\"paymentMethodId\":" + plin + ",\"amount\":90,\"reference\":\"EC-P1\"}]}")
                .post("/api/v1/suppliers/" + supplierId + "/payments").then().statusCode(201)
                .body("data.paid", is(120.0f))
                .body("data.balance", is(80.0f))
                // Plin se reparte entre las dos compras: dos pagos con el mismo n.° de operación
                .body("data.payments.size()", is(3));

        // Más que la deuda, o un n.° de operación ya usado, se rechaza
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"paymentDate\":\"" + today + "\",\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":81,\"reference\":\"EC-Y9\"}]}")
                .post("/api/v1/suppliers/" + supplierId + "/payments").then().statusCode(409).body("message", containsString("supera"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"paymentDate\":\"" + today + "\",\"payments\":[{\"paymentMethodId\":" + plin + ",\"amount\":10,\"reference\":\"ec-p1\"}]}")
                .post("/api/v1/suppliers/" + supplierId + "/payments").then().statusCode(409).body("message", containsString("ya se registró"));

        // Estado de cuenta: 200 de deudas, 120 de pagos, saldo 80 y cuadra con el sistema
        given().auth().oauth2(token).get("/api/v1/payables/ledger?supplierId=" + supplierId)
                .then().statusCode(200)
                .body("data.totalDebts", is(200.0f))
                .body("data.totalPayments", is(120.0f))
                .body("data.closingBalance", is(80.0f))
                .body("data.systemBalance", is(80.0f))
                .body("data.balanced", is(true))
                .body("data.debts.size()", is(3))
                .body("data.debts[0].status", is("PAGADA"))
                // La cuota 1 (50) se pagó con Yape 30 + Plin 20
                .body("data.debts[0].payments.method", contains("Yape", "Plin"))
                .body("data.debts[0].payments.amount", contains(30.0f, 20.0f))
                .body("data.payments.size()", is(3));
        given().auth().oauth2(token).get("/api/v1/payables")
                .then().statusCode(200)
                .body("data.suppliers.find { it.supplierId == " + supplierId + " }.pendingInstallments", is(2));

        // Una sola compra pagada con dos formas a la vez (todo o nada): Yape 10 + Plin 15
        List<Map<String, Object>> open = given().auth().oauth2(token).get("/api/v1/payables/schedule")
                .then().statusCode(200).extract().path("data");
        Object purchaseId = open.stream().filter(c -> ((Number) c.get("supplierId")).intValue() == supplierId)
                .findFirst().orElseThrow().get("purchaseId");
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"paymentDate\":\"" + today + "\",\"payments\":["
                        + "{\"paymentMethodId\":" + yape + ",\"amount\":10,\"reference\":\"EC-Y2\"},"
                        + "{\"paymentMethodId\":" + plin + ",\"amount\":15,\"reference\":\"EC-P1\"}]}")
                .post("/api/v1/purchases/" + purchaseId + "/payments/split").then().statusCode(409)
                .body("message", containsString("ya se registró"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"paymentDate\":\"" + today + "\",\"payments\":["
                        + "{\"paymentMethodId\":" + yape + ",\"amount\":10,\"reference\":\"EC-Y2\"},"
                        + "{\"paymentMethodId\":" + plin + ",\"amount\":15,\"reference\":\"EC-P2\"}]}")
                .post("/api/v1/purchases/" + purchaseId + "/payments/split").then().statusCode(200)
                .body("data.payments.findAll { it.active && (it.reference == 'EC-Y2' || it.reference == 'EC-P2') }.size()", is(2));
        given().auth().oauth2(token).get("/api/v1/payables/ledger?supplierId=" + supplierId)
                .then().statusCode(200).body("data.closingBalance", is(55.0f)).body("data.balanced", is(true));
    }
}

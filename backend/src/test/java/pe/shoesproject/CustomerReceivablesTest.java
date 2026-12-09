package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Cuentas por cobrar por cliente: calendario de cuotas, cobro con varias formas de pago y estado de cuenta. */
@QuarkusTest
class CustomerReceivablesTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    @Test
    void collectFromCustomerWithSeveralMethods() {
        String token = login();
        LocalDate today = LocalDate.now();
        int yape = given().auth().oauth2(token).get("/api/v1/payment-methods?active=true").then().statusCode(200)
                .extract().path("data.find { it.kind == 'YAPE_PLIN' && it.requiresReference }.id");
        int cash = given().auth().oauth2(token).get("/api/v1/payment-methods?active=true").then().statusCode(200)
                .extract().path("data.find { it.kind == 'EFECTIVO' }.id");
        int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente Cobranza\",\"documentNumber\":\"70998877\"}")
                .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");

        // 300 al crédito en 3 cuotas de 100
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"NOTA_VENTA\",\"paymentCondition\":\"CREDITO\","
                        + "\"items\":[{\"baleId\":1,\"quantity\":3,\"unitPrice\":100}],\"dueDate\":\"" + today.plusMonths(1) + "\","
                        + "\"installments\":[{\"dueDate\":\"" + today.plusMonths(1) + "\",\"amount\":100},"
                        + "{\"dueDate\":\"" + today.plusMonths(2) + "\",\"amount\":100},"
                        + "{\"dueDate\":\"" + today.plusMonths(3) + "\",\"amount\":100}]}")
                .post("/api/v1/orders").then().log().ifValidationFails().statusCode(201);

        given().auth().oauth2(token).get("/api/v1/receivables").then().statusCode(200)
                .body("data.customers.find { it.customerId == " + customerId + " }.pendingInstallments", is(3))
                .body("data.customers.find { it.customerId == " + customerId + " }.nextDueDate", is(today.plusMonths(1).toString()));
        given().auth().oauth2(token).get("/api/v1/receivables/schedule").then().statusCode(200)
                .body("data.findAll { it.customerId == " + customerId + " }.size()", is(3));

        // Supera la deuda: no
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"receiptDate\":\"" + today + "\",\"payments\":[{\"paymentMethodId\":" + cash + ",\"amount\":301}]}")
                .post("/api/v1/receivables/customers/" + customerId + "/receipts").then().statusCode(409);

        // 150 = 100 Yape + 50 Yape (otra operación): cuota 1 pagada y la 2 con 50
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"receiptDate\":\"" + today + "\",\"payments\":["
                        + "{\"paymentMethodId\":" + yape + ",\"amount\":100,\"reference\":\"OPC-901\"},"
                        + "{\"paymentMethodId\":" + yape + ",\"amount\":50,\"reference\":\"OPC-902\"}]}")
                .post("/api/v1/receivables/customers/" + customerId + "/receipts").then().log().ifValidationFails().statusCode(200)
                .body("data.collected", is(150.0f)).body("data.balance", is(150.0f)).body("data.receipts.size()", is(2));

        given().auth().oauth2(token).get("/api/v1/receivables/ledger?customerId=" + customerId).then().statusCode(200)
                .body("data.debts.size()", is(3))
                .body("data.debts[0].status", is("PAGADA"))
                .body("data.debts[0].payments[0].reference", is("OPC-901"))
                .body("data.debts[1].status", is("PARCIAL"))
                .body("data.totalDebts", is(300.0f)).body("data.totalReceipts", is(150.0f))
                .body("data.closingBalance", is(150.0f)).body("data.balanced", is(true));
    }
}

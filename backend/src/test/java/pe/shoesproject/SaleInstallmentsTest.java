package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Venta al crédito con pago inicial (forma de pago configurada) y calendario de cuotas, como en compras. */
@QuarkusTest
class SaleInstallmentsTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    @Test
    void creditSaleWithInstallments() {
        String token = login();
        LocalDate today = LocalDate.now();
        int yape = given().auth().oauth2(token).get("/api/v1/payment-methods?active=true").then().statusCode(200)
                .extract().path("data.find { it.kind == 'YAPE_PLIN' && it.requiresReference }.id");
        int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente Cuotas\",\"documentNumber\":\"70112233\"}")
                .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");
        String base = "{\"customerId\":" + customerId + ",\"documentType\":\"NOTA_VENTA\",\"paymentCondition\":\"CREDITO\","
                + "\"items\":[{\"baleId\":1,\"quantity\":2,\"unitPrice\":100}],";

        // Yape sin n.° de operación: no
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":50}]}")
                .post("/api/v1/orders").then().statusCode(409).body("message", containsString("n.° de operación"));
        // Cuotas que no suman el saldo: no
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":50,\"reference\":\"OPV-777\"}],"
                        + "\"installments\":[{\"dueDate\":\"" + today.plusMonths(1) + "\",\"amount\":100}]}")
                .post("/api/v1/orders").then().statusCode(409).body("message", containsString("saldo"));

        // 200 = 50 hoy (Yape) + 3 cuotas de 50
        int orderId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "\"dueDate\":\"" + today.plusMonths(1) + "\","
                        + "\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":50,\"reference\":\"OPV-777\"}],"
                        + "\"installments\":[{\"dueDate\":\"" + today.plusMonths(1) + "\",\"amount\":50},"
                        + "{\"dueDate\":\"" + today.plusMonths(2) + "\",\"amount\":50},"
                        + "{\"dueDate\":\"" + today.plusMonths(3) + "\",\"amount\":50}]}")
                .post("/api/v1/orders").then().log().ifValidationFails().statusCode(201)
                .body("data.paid", is(50.0f)).body("data.balance", is(150.0f))
                .body("data.installments.size()", is(4))
                .body("data.installments[0].status", is("PAGADA"))
                .body("data.installments[1].status", is("PENDIENTE"))
                .body("data.dueDate", is(today.plusMonths(1).toString()))
                .extract().path("data.id");

        // El mismo n.° de operación de Yape no se puede volver a usar
        given().auth().oauth2(token).get("/api/v1/payment-methods/check-reference?methodId=" + yape + "&reference=opv-777")
                .then().statusCode(200).body("data.exists", is(true));

        // Cobrar 60: cuota 2 pagada, cuota 3 parcial; el vencimiento pasa a la cuota 3
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"receiptDate\":\"" + today + "\",\"amount\":60,\"paymentMethodId\":" + yape + ",\"reference\":\"OPV-778\"}")
                .post("/api/v1/receivables/orders/" + orderId + "/receipts").then().log().ifValidationFails().statusCode(200)
                .body("data.installments[1].status", is("PAGADA"))
                .body("data.installments[2].status", is("PARCIAL"))
                .body("data.installments[2].balance", is(40.0f))
                .body("data.dueDate", is(today.plusMonths(2).toString()));
    
        // Afectación por línea: una gravada y una exonerada; precios asignados del más caro al más barato
        given().auth().oauth2(token).get("/api/v1/price-lists/options?baleId=1").then().statusCode(200)
                .body("data.source", hasItem("BASE"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"NOTA_VENTA\",\"items\":["
                        + "{\"baleId\":1,\"quantity\":1,\"unitPrice\":118,\"taxAffectationCode\":\"10\"},"
                        + "{\"baleId\":2,\"quantity\":1,\"unitPrice\":50,\"taxAffectationCode\":\"20\"}],"
                        + "\"payments\":[{\"paymentMethodId\":" + yape + ",\"amount\":168,\"reference\":\"OPV-779\"}]}")
                .post("/api/v1/orders").then().log().ifValidationFails().statusCode(201)
                .body("data.igv", is(18.0f)).body("data.exempt", is(50.0f)).body("data.taxable", is(150.0f))
                .body("data.items.find { it.baleId == 2 }.igv", comparesEqualTo(0))
                .body("data.items.find { it.baleId == 2 }.taxAffectationCode", is("20"));
    }

}

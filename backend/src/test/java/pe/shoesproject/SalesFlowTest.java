package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Flujo básico sobre H2: login, catálogo público, cliente, pedido, stock y cancelación. */
@QuarkusTest
class SalesFlowTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void catalogIsPublicButWritesNeedToken() {
        given().header("X-Store", "shoesproject").get("/api/v1/bales?active=true")
                .then().statusCode(200)
                .body("data.content.size()", greaterThanOrEqualTo(3));

        given().contentType(ContentType.JSON).body("{\"name\":\"X\"}")
                .post("/api/v1/categories")
                .then().statusCode(401);
    }

    @Test
    void wrongPasswordIsRejected() {
        given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"nope\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(401).body("success", is(false));
    }

    @Test
    void orderDiscountsStockAndCancelRestoresIt() {
        String token = login();

        int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente Prueba\",\"documentNumber\":\"12345678\"}")
                .post("/api/v1/customers")
                .then().statusCode(201)
                .extract().path("data.id");

        int stockBefore = given().header("X-Store", "shoesproject").get("/api/v1/bales/1").then().extract().path("data.stock");

        int orderId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"items\":[{\"baleId\":1,\"quantity\":2}]}")
                .post("/api/v1/orders")
                .then().statusCode(201)
                .body("data.code", startsWith("PED-"))
                .body("data.status", is("PENDIENTE"))
                .body("data.total", is(3700.0f))
                .extract().path("data.id");

        given().header("X-Store", "shoesproject").get("/api/v1/bales/1").then().body("data.stock", is(stockBefore - 2));

        // Más stock del disponible -> 409
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"items\":[{\"baleId\":1,\"quantity\":999}]}")
                .post("/api/v1/orders")
                .then().statusCode(409);

        // Transición inválida -> 409
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"status\":\"ENTREGADO\"}")
                .patch("/api/v1/orders/" + orderId + "/status")
                .then().statusCode(409);

        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"status\":\"CANCELADO\"}")
                .patch("/api/v1/orders/" + orderId + "/status")
                .then().statusCode(200).body("data.status", is("CANCELADO"));

        given().header("X-Store", "shoesproject").get("/api/v1/bales/1").then().body("data.stock", is(stockBefore));
    }

    @Test
    void saleWithDocumentDiscountAndPayment() {
        String token = login();

        int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente Boleta\",\"documentNumber\":\"87654321\"}")
                .post("/api/v1/customers")
                .then().statusCode(201)
                .extract().path("data.id");

        // Factura a un cliente con DNI -> 409
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"FACTURA\",\"items\":[{\"baleId\":1,\"quantity\":1}]}")
                .post("/api/v1/orders")
                .then().statusCode(409).body("message", containsString("RUC"));

        // Pagos mayores al total -> 409
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":1,\"quantity\":1,\"unitPrice\":1800}],"
                        + "\"payments\":[{\"method\":\"TRANSFERENCIA\",\"amount\":1900}]}")
                .post("/api/v1/orders")
                .then().statusCode(409);

        // Boleta con precio negociado (lista 1850) y pago completo por transferencia
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":1,\"quantity\":1,\"unitPrice\":1800}],"
                        + "\"payments\":[{\"method\":\"TRANSFERENCIA\",\"amount\":1000,\"reference\":\"OP-1\"},{\"method\":\"YAPE_PLIN\",\"amount\":800}]}")
                .post("/api/v1/orders")
                .then().statusCode(201)
                .body("data.documentType", is("BOLETA"))
                .body("data.documentCode", matchesPattern("B001-\\d{8}"))
                .body("data.total", is(1800.0f))
                .body("data.discount", is(50.0f))
                .body("data.taxable", is(1525.42f))
                .body("data.igv", is(274.58f))
                .body("data.paid", is(1800.0f))
                .body("data.status", is("PAGADO"))
                .body("data.items[0].listPrice", is(1850.0f));

        given().auth().oauth2(token).get("/api/v1/document-series")
                .then().statusCode(200)
                .body("data.find { it.series == 'B001' }.lastNumber", greaterThanOrEqualTo(1));
    }
}

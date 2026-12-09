package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Control por lotes: cada compra crea su lote, la venta sale sola del que vence antes y se sabe a quién se vendió. */
@QuarkusTest
class LotsTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    private int purchase(String token, int supplierId, int baleId, int qty, String lot, LocalDate expires) {
        return given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"supplierId\":" + supplierId + ",\"documentType\":\"NOTA_VENTA\",\"issueDate\":\"" + LocalDate.now()
                        + "\",\"paymentCondition\":\"CONTADO\",\"paymentMethod\":\"TRANSFERENCIA\",\"items\":[{\"baleId\":" + baleId
                        + ",\"quantity\":" + qty + ",\"unitCost\":100,\"lotCode\":\"" + lot + "\",\"expiresAt\":\"" + expires + "\"}]}")
                .post("/api/v1/purchases")
                .then().statusCode(201)
                .body("data.items[0].lotCode", is(lot))
                .extract().path("data.id");
    }

    @Test
    void salesTakeFromTheLotThatExpiresFirst() {
        String token = login();
        LocalDate today = LocalDate.now();

        // Fardo con control por lotes y 2 en stock (quedan en «SIN-LOTE»)
        int baleId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"LOTE-T1\",\"name\":\"Fardo con lotes\",\"categoryId\":1,\"grade\":\"PRIMERA\","
                        + "\"price\":500,\"stock\":2,\"lotControl\":true}")
                .post("/api/v1/bales")
                .then().statusCode(201).body("data.lotControl", is(true)).extract().path("data.id");
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":" + baleId + ",\"unitCost\":100}").post("/api/v1/inventory/opening")
                .then().statusCode(200);
        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20999888772\",\"name\":\"Proveedor Lotes SAC\",\"creditDays\":0}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");

        purchase(token, supplierId, baleId, 3, "L-A", today.plusDays(60));
        purchase(token, supplierId, baleId, 2, "L-B", today.plusDays(10));

        given().auth().oauth2(token).get("/api/v1/lots?baleId=" + baleId)
                .then().statusCode(200)
                .body("data.size()", is(3))
                .body("data.find { it.code == 'L-B' }.status", is("POR_VENCER"))
                .body("data.find { it.code == 'SIN-LOTE' }.stock", is(2));

        // Venta de 3: salen solos 2 del L-B (vence antes) y 1 del L-A
        int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente Lotes\",\"documentNumber\":\"77889900\"}")
                .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");
        int orderId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":" + baleId + ",\"quantity\":3}]}")
                .post("/api/v1/orders")
                .then().statusCode(201).extract().path("data.id");

        int lotB = given().auth().oauth2(token).get("/api/v1/lots?baleId=" + baleId)
                .then()
                .body("data.find { it.code == 'L-B' }.stock", is(0))
                .body("data.find { it.code == 'L-B' }.status", is("AGOTADO"))
                .body("data.find { it.code == 'L-A' }.stock", is(2))
                .body("data.find { it.code == 'SIN-LOTE' }.stock", is(2))
                .extract().path("data.find { it.code == 'L-B' }.id");

        // Se sabe a quién se vendió el lote
        given().auth().oauth2(token).get("/api/v1/lots/" + lotB + "/trace")
                .then().statusCode(200)
                .body("data[0].type", is("VENTA"))
                .body("data[0].who", is("Cliente Lotes"))
                .body("data[0].quantity", is(2));

        given().auth().oauth2(token).contentType(ContentType.JSON).body("{\"status\":\"CANCELADO\"}")
                .patch("/api/v1/orders/" + orderId + "/status").then().statusCode(200);

        // Al cancelar, cada fardo vuelve a su mismo lote
        given().auth().oauth2(token).get("/api/v1/lots?baleId=" + baleId)
                .then()
                .body("data.find { it.code == 'L-B' }.stock", is(2))
                .body("data.find { it.code == 'L-A' }.stock", is(3));

        given().auth().oauth2(token).get("/api/v1/stock")
                .then().body("data.find { it.baleId == " + baleId + " }.stock", is(7));
    }
}

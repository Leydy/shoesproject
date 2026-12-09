package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Venta eligiendo el lote (el resto sale solo, primero el que vence antes), código de barras y reportes por lote. */
@QuarkusTest
class SalesLotsBarcodeTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    private void purchase(String token, int supplierId, int baleId, int qty, int cost, String lot, LocalDate expires) {
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"supplierId\":" + supplierId + ",\"documentType\":\"NOTA_VENTA\",\"issueDate\":\"" + LocalDate.now()
                        + "\",\"paymentCondition\":\"CONTADO\",\"paymentMethod\":\"TRANSFERENCIA\",\"items\":[{\"baleId\":" + baleId
                        + ",\"quantity\":" + qty + ",\"unitCost\":" + cost + ",\"lotCode\":\"" + lot + "\",\"expiresAt\":\"" + expires + "\"}]}")
                .post("/api/v1/purchases").then().log().ifValidationFails().statusCode(201);
    }

    @Test
    void sellPickingLotsAndScanning() {
        String token = login();
        LocalDate today = LocalDate.now();
        int baleId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"BC-T1\",\"name\":\"Fardo con barras\",\"categoryId\":1,\"grade\":\"PRIMERA\","
                        + "\"price\":250,\"stock\":0,\"lotControl\":true,\"barcode\":\"7751234500017\"}")
                .post("/api/v1/bales").then().statusCode(201).body("data.barcode", is("7751234500017")).extract().path("data.id");
        // El mismo código de barras no puede repetirse
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"BC-T2\",\"name\":\"Otro\",\"categoryId\":1,\"grade\":\"PRIMERA\",\"price\":10,\"stock\":0,\"barcode\":\"7751234500017\"}")
                .post("/api/v1/bales").then().statusCode(409).body("message", containsString("código de barras"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":" + baleId + ",\"unitCost\":0}").post("/api/v1/inventory/opening").then().statusCode(200);
        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20999888721\",\"name\":\"Proveedor Barras SAC\",\"creditDays\":0}")
                .post("/api/v1/suppliers").then().log().ifValidationFails().statusCode(201).extract().path("data.id");
        purchase(token, supplierId, baleId, 3, 80, "BC-A", today.plusDays(90));
        purchase(token, supplierId, baleId, 2, 100, "BC-B", today.plusDays(10));

        // Escanear: por código de barras y por código de lote
        given().auth().oauth2(token).get("/api/v1/bales/scan/7751234500017").then().statusCode(200)
                .body("data.bale.id", is(baleId)).body("data.matchedBy", is("BARCODE"));
        int lotA = given().auth().oauth2(token).get("/api/v1/bales/scan/bc-a").then().statusCode(200)
                .body("data.matchedBy", is("LOT")).body("data.lotCode", is("BC-A")).extract().path("data.lotId");
        given().auth().oauth2(token).get("/api/v1/bales/scan/NO-EXISTE-123").then().statusCode(404);

        // Lotes para vender: primero el que vence antes
        given().auth().oauth2(token).get("/api/v1/lots/for-sale?baleId=" + baleId).then().statusCode(200)
                .body("data.code", contains("BC-B", "BC-A")).body("data[0].first", is(true)).body("data[0].stock", is(2));

        int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente Barras\",\"documentNumber\":\"77889911\"}")
                .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");
        // Pedir más de lo que tiene el lote: no se puede
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":" + baleId
                        + ",\"quantity\":4,\"unitPrice\":200,\"lots\":[{\"lotId\":" + lotA + ",\"quantity\":4}]}]}")
                .post("/api/v1/orders").then().statusCode(409).body("message", containsString("BC-A"));
        // 3 unidades: 1 del lote elegido (BC-A) y 2 solas del que vence antes (BC-B)
        int orderId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"customerId\":" + customerId + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":" + baleId
                        + ",\"quantity\":3,\"unitPrice\":236,\"lots\":[{\"lotId\":" + lotA + ",\"quantity\":1}]}]}")
                .post("/api/v1/orders").then().log().ifValidationFails().statusCode(201)
                .body("data.items[0].lots.find { it.code == 'BC-A' }.quantity", is(1))
                .body("data.items[0].lots.find { it.code == 'BC-B' }.quantity", is(2))
                .extract().path("data.id");
        given().auth().oauth2(token).get("/api/v1/orders/" + orderId).then().statusCode(200)
                .body("data.items[0].lots.size()", is(2));

        // Kardex: la salida dice de qué lotes
        given().auth().oauth2(token).get("/api/v1/inventory/kardex/" + baleId).then().statusCode(200)
                .body("data.lines.find { it.type == 'VENTA' }.lots", allOf(containsString("BC-A ×1"), containsString("BC-B ×2")));

        // Utilidad: ventas sin IGV (236 / 1.18 = 200 por unidad); lote A costó 80 → gana 120
        given().auth().oauth2(token).get("/api/v1/inventory/profit-report").then().statusCode(200)
                .body("data.byProduct.find { it.baleId == " + baleId + " }.quantity", is(3))
                .body("data.byProduct.find { it.baleId == " + baleId + " }.sales", is(600.0f))
                .body("data.byLot.find { it.lotCode == 'BC-A' }.quantity", is(1))
                .body("data.byLot.find { it.lotCode == 'BC-A' }.profit", is(120.0f))
                .body("data.byLot.find { it.lotCode == 'BC-B' }.profit", is(200.0f));

        // Inventario por lote: queda 2 del A (vale 160) y el B se agotó
        given().auth().oauth2(token).get("/api/v1/inventory/lots").then().statusCode(200)
                .body("data.find { it.lotCode == 'BC-A' }.stock", is(2))
                .body("data.find { it.lotCode == 'BC-A' }.value", is(160.0f))
                .body("data.find { it.lotCode == 'BC-A' }.sold", is(1))
                .body("data.findAll { it.lotCode == 'BC-B' }.size()", is(0));
    }
}

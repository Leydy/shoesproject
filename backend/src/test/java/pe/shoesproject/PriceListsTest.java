package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Listas de precios con vigencia: costos traídos de las compras (producto y lote) y precio vigente por fecha. */
@QuarkusTest
class PriceListsTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    private void purchase(String token, int supplierId, int baleId, int qty, int cost, String lot) {
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"supplierId\":" + supplierId + ",\"documentType\":\"NOTA_VENTA\",\"issueDate\":\"" + LocalDate.now()
                        + "\",\"paymentCondition\":\"CONTADO\",\"paymentMethod\":\"TRANSFERENCIA\",\"items\":[{\"baleId\":" + baleId
                        + ",\"quantity\":" + qty + ",\"unitCost\":" + cost + ",\"lotCode\":\"" + lot + "\"}]}")
                .post("/api/v1/purchases").then().log().ifValidationFails().statusCode(201);
    }

    @Test
    void pricesPerProductAndLotWithCostsFromPurchases() {
        String token = login();
        LocalDate today = LocalDate.now();
        int baleId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"LP-T1\",\"name\":\"Fardo lista precios\",\"categoryId\":1,\"grade\":\"PRIMERA\","
                        + "\"price\":300,\"stock\":0,\"lotControl\":true}")
                .post("/api/v1/bales").then().statusCode(201).extract().path("data.id");
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":" + baleId + ",\"unitCost\":0}").post("/api/v1/inventory/opening").then().statusCode(200);
        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20999888713\",\"name\":\"Proveedor Precios SAC\",\"creditDays\":0}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        purchase(token, supplierId, baleId, 2, 80, "LP-A");
        purchase(token, supplierId, baleId, 2, 100, "LP-B");

        // Fechas al revés: no se acepta
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"name\":\"Mal\",\"startDate\":\"" + today + "\",\"endDate\":\"" + today.minusDays(1) + "\"}")
                .post("/api/v1/price-lists").then().statusCode(409);

        int listId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"name\":\"Campaña diciembre\",\"startDate\":\"" + today.minusDays(1) + "\",\"endDate\":\"" + today.plusDays(30) + "\"}")
                .post("/api/v1/price-lists").then().statusCode(200)
                .body("data.status", is("VIGENTE")).body("data.code", startsWith("LP-")).extract().path("data.id");

        // La grilla trae el último costo, el promedio y el costo de cada lote
        String row = "data.rows.find { it.baleId == " + baleId + " }";
        given().auth().oauth2(token).get("/api/v1/price-lists/" + listId + "/grid").then().statusCode(200)
                .body(row + ".lastCost", is(100.0f))
                .body(row + ".avgCost", is(90.0f))
                .body(row + ".purchasedQty", is(4))
                .body(row + ".price", nullValue())
                .body(row + ".lots.find { it.code == 'LP-A' }.unitCost", is(80.0f))
                .body(row + ".lots.find { it.code == 'LP-A' }.stock", is(2));
        int lotA = given().auth().oauth2(token).get("/api/v1/price-lists/" + listId + "/grid")
                .then().extract().path(row + ".lots.find { it.code == 'LP-A' }.lotId");

        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"prices\":[{\"baleId\":" + baleId + ",\"price\":150},{\"baleId\":" + baleId + ",\"lotId\":" + lotA + ",\"price\":120}]}")
                .put("/api/v1/price-lists/" + listId + "/prices").then().statusCode(200)
                .body("data.saved", is(2))
                .body("data.grid." + row.substring(5) + ".price", is(150.0f));

        // Precio vigente: el lote tiene su propio precio, el otro lote usa el del producto
        given().auth().oauth2(token).get("/api/v1/price-lists/effective?baleId=" + baleId + "&lotId=" + lotA)
                .then().statusCode(200).body("data.price", is(120.0f)).body("data.source", is("LOTE"));
        given().auth().oauth2(token).get("/api/v1/price-lists/effective?baleId=" + baleId)
                .then().body("data.price", is(150.0f)).body("data.source", is("PRODUCTO"));
        // La tienda web muestra el más caro del detalle de las listas vigentes (150), aunque el base sea 300; el más barato es 120
        given().auth().oauth2(token).get("/api/v1/bales/" + baleId)
                .then().statusCode(200).body("data.price", is(300.0f))
                .body("data.storePrice", is(150.0f)).body("data.minPrice", is(120.0f));

        // Fuera de la vigencia rige el precio base del producto
        given().auth().oauth2(token).get("/api/v1/price-lists/effective?baleId=" + baleId + "&date=" + today.plusDays(60))
                .then().body("data.price", is(300.0f)).body("data.source", is("BASE"));

        // Copiar a una lista nueva (otro rango) y ver que se cruza con la primera
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"name\":\"Enero\",\"startDate\":\"" + today.plusDays(20) + "\",\"copyFromId\":" + listId + "}")
                .post("/api/v1/price-lists").then().statusCode(200)
                .body("data.status", is("PROGRAMADA")).body("data.products", is(1)).body("data.lots", is(1))
                .body("data.overlapsWith.size()", greaterThanOrEqualTo(1));

        // Vaciar el precio del lote lo quita
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"prices\":[{\"baleId\":" + baleId + ",\"lotId\":" + lotA + ",\"price\":null}]}")
                .put("/api/v1/price-lists/" + listId + "/prices").then().statusCode(200).body("data.removed", is(1));
    }
}

package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Ajuste de inventario: ingresos con lotes (como compras) y salidas eligiendo lotes (como ventas), sin pagos. */
@QuarkusTest
class InventoryAdjustmentsTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void entriesWithLotsAndExitsByLot() {
        String token = login();
        String expires = LocalDate.now().plusDays(90).toString();

        // Fardo sin lotes con 5 en stock y kardex abierto a S/ 100
        int baleId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"AJU-T1\",\"name\":\"Fardo ajuste\",\"categoryId\":1,\"grade\":\"PRIMERA\",\"price\":500,\"stock\":5}")
                .post("/api/v1/bales").then().statusCode(201).extract().path("data.id");
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":" + baleId + ",\"unitCost\":100}").post("/api/v1/inventory/opening")
                .then().statusCode(200);

        // Motivo de otro tipo: rechazado
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"direction\":\"E\",\"reason\":\"MERMA\",\"items\":[{\"baleId\":" + baleId + ",\"quantity\":1}]}")
                .post("/api/v1/stock-adjustments").then().statusCode(409);

        // Ingreso de 3 a S/ 160 en dos lotes (uno automático): el fardo pasa a controlarse por lotes
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"direction\":\"E\",\"reason\":\"SOBRANTE\",\"notes\":\"conteo\",\"items\":[{\"baleId\":" + baleId
                        + ",\"quantity\":3,\"unitCost\":160,\"lots\":[{\"code\":\"AJ-LOTE-1\",\"quantity\":2,\"expiresAt\":\"" + expires
                        + "\"},{\"code\":\"\",\"quantity\":1}]}]}")
                .post("/api/v1/stock-adjustments")
                .then().statusCode(201)
                .body("data.code", startsWith("AJU-"))
                .body("data.totalUnits", is(3))
                .body("data.totalCost", is(480.0f))
                .body("data.items[0].lots", containsString("AJ-LOTE-1 ×2"));
        given().auth().oauth2(token).get("/api/v1/bales/" + baleId)
                .then().statusCode(200).body("data.stock", is(8)).body("data.lotControl", is(true));
        // Costo promedio: (5×100 + 3×160) / 8 = 122.50
        given().auth().oauth2(token).get("/api/v1/inventory/kardex/" + baleId)
                .then().statusCode(200)
                .body("data.lines.find { it.type == 'AJUSTE_ENTRADA' }.inQty", is(3))
                .body("data.finalUnitCost", is(122.5f));

        // Salida de 3 eligiendo 2 del AJ-LOTE-1 (el resto sale solo)
        List<Integer> lotIds = given().auth().oauth2(token).get("/api/v1/lots/for-sale?baleId=" + baleId)
                .then().statusCode(200).extract().path("data.findAll { it.code == 'AJ-LOTE-1' }.lotId");
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"direction\":\"S\",\"reason\":\"MERMA\",\"items\":[{\"baleId\":" + baleId
                        + ",\"quantity\":3,\"picks\":[{\"lotId\":" + lotIds.get(0) + ",\"quantity\":2}]}]}")
                .post("/api/v1/stock-adjustments")
                .then().statusCode(201)
                .body("data.direction", is("S"))
                .body("data.totalCost", is(367.5f))
                .body("data.items[0].lots", containsString("AJ-LOTE-1 ×2"));
        given().auth().oauth2(token).get("/api/v1/bales/" + baleId).then().body("data.stock", is(5));

        // No se puede sacar más de lo que hay
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"direction\":\"S\",\"reason\":\"ROBO\",\"items\":[{\"baleId\":" + baleId + ",\"quantity\":6}]}")
                .post("/api/v1/stock-adjustments").then().statusCode(409).body("message", containsString("solo hay 5"));

        // Listado, filtro e indicadores
        given().auth().oauth2(token).get("/api/v1/stock-adjustments?q=AJU-T1&direction=S")
                .then().statusCode(200).body("data.totalElements", is(1)).body("data.content[0].reasonLabel", is("Merma / deterioro"));
        given().auth().oauth2(token).get("/api/v1/stock-adjustments/stats")
                .then().statusCode(200).body("data.ins", greaterThanOrEqualTo(1)).body("data.outs", greaterThanOrEqualTo(1));
    }
}

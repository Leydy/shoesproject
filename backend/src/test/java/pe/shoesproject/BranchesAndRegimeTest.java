package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Sucursales con stock, series y caja propias; traslados; y SUNAT según el régimen de la empresa. */
@QuarkusTest
class BranchesAndRegimeTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void branchHasItsOwnStockSeriesAndCash() {
        String token = login();

        int mainId = given().auth().oauth2(token).get("/api/v1/company/branches")
                .then().statusCode(200).extract().path("data.find { it.isMain }.id");

        // Sucursal nueva: nace con sus propias series
        int branchId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"name\":\"Sucursal Norte\"}")
                .post("/api/v1/company/branches")
                .then().statusCode(200).extract().path("data.id");
        given().auth().oauth2(token).get("/api/v1/document-series")
                .then().body("data.findAll { it.branchId == " + branchId + " }.series", hasItems("B002", "F002", "NV02"));

        // La sucursal nueva no tiene stock: vender ahí falla y avisa dónde hay
        int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente Sucursal\",\"documentNumber\":\"44556677\"}")
                .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");
        String sale = "{\"customerId\":" + customerId + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":3,\"quantity\":1}]}";
        given().auth().oauth2(token).header("X-Branch", branchId).contentType(ContentType.JSON).body(sale)
                .post("/api/v1/orders")
                .then().statusCode(409).body("message", containsString("Sucursal Norte"));

        int totalBefore = given().header("X-Store", "shoesproject").get("/api/v1/bales/3").then().extract().path("data.stock");

        // Traslado de 1 fardo desde la principal
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"fromBranchId\":" + mainId + ",\"toBranchId\":" + branchId + ",\"items\":[{\"baleId\":3,\"quantity\":1}]}")
                .post("/api/v1/stock/transfers")
                .then().statusCode(201).body("data.code", startsWith("TRA-")).body("data.totalUnits", is(1));
        given().auth().oauth2(token).header("X-Branch", branchId).get("/api/v1/stock")
                .then().body("data.find { it.baleId == 3 }.stock", is(1));
        // El total de la empresa no cambia con un traslado
        given().header("X-Store", "shoesproject").get("/api/v1/bales/3").then().body("data.stock", is(totalBefore));

        // Ahora sí vende en la sucursal, con su serie B002
        given().auth().oauth2(token).header("X-Branch", branchId).contentType(ContentType.JSON).body(sale)
                .post("/api/v1/orders")
                .then().statusCode(201).body("data.documentCode", startsWith("B002-"));
        given().auth().oauth2(token).header("X-Branch", branchId).get("/api/v1/stock")
                .then().body("data.find { it.baleId == 3 }.stock", is(0));

        // Cada sucursal tiene su caja
        given().auth().oauth2(token).header("X-Branch", branchId).contentType(ContentType.JSON)
                .body("{\"openingAmount\":50}").post("/api/v1/cash/open")
                .then().statusCode(200).body("data.branchName", is("Sucursal Norte"));
        given().auth().oauth2(token).header("X-Branch", branchId).get("/api/v1/cash/current")
                .then().body("data.openingAmount", is(50.0f));
    }

    @Test
    void sunatFollowsTheCompanyRegime() {
        String token = login();
        int year = LocalDate.now().getYear();
        int month = LocalDate.now().getMonthValue();
        try {
            given().auth().oauth2(token).contentType(ContentType.JSON).body("{\"taxRegime\":\"NRUS\"}")
                    .put("/api/v1/company/tax-regime").then().statusCode(200);

            given().auth().oauth2(token).get("/api/v1/sunat/monthly?year=" + year + "&month=" + month)
                    .then().statusCode(200)
                    .body("data.form", is("1611"))
                    .body("data.paysIgv", is(false))
                    .body("data.nrusQuota", anyOf(is(20), is(50)))
                    .body("data.steps.size()", greaterThan(2));

            // En el Nuevo RUS no se emiten facturas
            int customerId = given().auth().oauth2(token).contentType(ContentType.JSON)
                    .body("{\"fullName\":\"Empresa Cliente SAC\",\"documentNumber\":\"20555666777\"}")
                    .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");
            given().auth().oauth2(token).contentType(ContentType.JSON)
                    .body("{\"customerId\":" + customerId + ",\"documentType\":\"FACTURA\",\"items\":[{\"baleId\":1,\"quantity\":1}]}")
                    .post("/api/v1/orders")
                    .then().statusCode(409).body("message", containsString("Nuevo RUS"));
        } finally {
            given().auth().oauth2(token).contentType(ContentType.JSON).body("{\"taxRegime\":\"MYPE\"}")
                    .put("/api/v1/company/tax-regime").then().statusCode(200);
        }
        given().auth().oauth2(token).get("/api/v1/sunat/monthly?year=" + year + "&month=" + month)
                .then().statusCode(200)
                .body("data.form", is("621"))
                .body("data.boxes.code", hasItems("100", "107", "301"));
    }
}

package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Reporte de cajas por día: turnos del día con su arqueo y el resumen del mes. */
@QuarkusTest
class CashReportTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    @Test
    void dayReportShowsHowEachSessionClosed() {
        String token = login();
        LocalDate today = LocalDate.now();

        // Un día sin cajas
        given().auth().oauth2(token).get("/api/v1/cash/report?date=2001-02-03").then().statusCode(200)
                .body("data.sessions", is(0)).body("data.difference", is(0))
                .body("data.month.size()", is(28));

        // Turno de hoy: abrir (si no hay), registrar un gasto y cerrar con S/ 1 de faltante
        Object current = given().auth().oauth2(token).get("/api/v1/cash/current").then().extract().path("data");
        if (current == null) {
            given().auth().oauth2(token).contentType(ContentType.JSON).body("{\"openingAmount\":200}")
                    .post("/api/v1/cash/open").then().statusCode(200);
        }
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"type\":\"GASTO\",\"method\":\"EFECTIVO\",\"amount\":15,\"description\":\"Movilidad reporte\",\"destination\":\"94\"}")
                .post("/api/v1/cash/movements").then().statusCode(200);
        float expected = given().auth().oauth2(token).get("/api/v1/cash/current").then().extract().path("data.currentCash");
        String code = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"countedCash\":" + (expected - 1) + ",\"countDetail\":\"100x1;1x1\"}")
                .post("/api/v1/cash/close").then().statusCode(200).extract().path("data.code");

        given().auth().oauth2(token).get("/api/v1/cash/report?date=" + today).then().statusCode(200)
                .body("data.date", is(today.toString()))
                .body("data.closed", greaterThanOrEqualTo(1))
                .body("data.sessionList.find { it.code == '" + code + "' }.difference", is(-1.0f))
                .body("data.sessionList.find { it.code == '" + code + "' }.countDetail", is("100x1;1x1"))
                .body("data.sessionList.find { it.code == '" + code + "' }.movements.description", hasItem("Movilidad reporte"))
                .body("data.outcome", greaterThanOrEqualTo(15.0f))
                .body("data.month.find { it.date == '" + today + "' }.sessions", greaterThanOrEqualTo(1));
    }
}

package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;
import pe.shoesproject.shared.validation.PeruDocuments;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Proveedores: validación de RUC/DNI, verificación de duplicados y lista paginada con filtros. */
@QuarkusTest
class SuppliersTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void rucCheckDigit() {
        assertTrue(PeruDocuments.isValidRuc("20605678905"));
        assertTrue(PeruDocuments.isValidRuc("10456789019"));
        assertFalse(PeruDocuments.isValidRuc("20605678904"));   // dígito verificador
        assertFalse(PeruDocuments.isValidRuc("30605678905"));   // prefijo
        assertFalse(PeruDocuments.isValidRuc("2060567890"));
    }

    @Test
    void checkDocumentAndRejectInvalidRuc() {
        String token = login();
        given().auth().oauth2(token).get("/api/v1/suppliers/check-document?documentNumber=20605678904")
                .then().statusCode(200).body("data.valid", is(false)).body("data.exists", is(false));
        given().auth().oauth2(token).get("/api/v1/suppliers/check-document?documentNumber=41234567")
                .then().statusCode(200).body("data.valid", is(true)).body("data.type", is("DNI"));

        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20605678904\",\"name\":\"RUC malo SAC\",\"creditDays\":0}")
                .post("/api/v1/suppliers").then().statusCode(anyOf(is(400), is(409), is(422)));

        int id = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20512345671\",\"name\":\"Zeta Paginado SAC\",\"creditDays\":20}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");

        given().auth().oauth2(token).get("/api/v1/suppliers/check-document?documentNumber=20512345671")
                .then().statusCode(200).body("data.valid", is(true)).body("data.exists", is(true))
                .body("data.supplierId", is(id));
        // Al editarse a sí mismo no cuenta como duplicado
        given().auth().oauth2(token).get("/api/v1/suppliers/check-document?documentNumber=20512345671&excludeId=" + id)
                .then().statusCode(200).body("data.exists", is(false));
    }

    @Test
    void pageWithFilters() {
        String token = login();
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20498765433\",\"name\":\"Filtro Crédito SAC\",\"creditDays\":90,\"active\":false}")
                .post("/api/v1/suppliers").then().statusCode(201);

        given().auth().oauth2(token)
                .get("/api/v1/suppliers/page?q=filtro&active=false&condition=CREDITO&minCreditDays=60&type=RUC&size=5")
                .then().statusCode(200)
                .body("data.content.name", hasItem("Filtro Crédito SAC"))
                .body("data.size", is(5))
                .body("data.content.every { it.creditDays >= 60 && !it.active }", is(true));

        given().auth().oauth2(token).get("/api/v1/suppliers/page?type=DNI&q=filtro")
                .then().statusCode(200).body("data.totalElements", is(0));

        given().auth().oauth2(token).get("/api/v1/suppliers/stats")
                .then().statusCode(200).body("data.inactive", greaterThanOrEqualTo(1));
    }
}

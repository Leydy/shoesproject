package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Plataforma multiempresa: el superadmin crea una empresa y sus datos quedan aislados de la empresa demo. */
@QuarkusTest
class MultiCompanyTest {

    private static String login(String email, String password) {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void companiesAreIsolated() {
        String superToken = login("superadmin@shoesproject.pe", "super123");

        // El superadmin no opera datos de ninguna empresa
        given().auth().oauth2(superToken).get("/api/v1/orders").then().statusCode(403);

        int planId = given().auth().oauth2(superToken).get("/api/v1/platform/plans")
                .then().statusCode(200).extract().path("data[0].id");

        given().auth().oauth2(superToken).contentType(ContentType.JSON)
                .body("{\"tradeName\":\"Zapatería Ana\",\"slug\":\"zapateria-ana\",\"planId\":" + planId + ",\"months\":1,"
                        + "\"adminName\":\"Ana\",\"adminEmail\":\"ana@zapateria.pe\",\"adminPassword\":\"ana12345\"}")
                .post("/api/v1/platform/companies")
                .then().statusCode(200)
                .body("data.slug", is("zapateria-ana"))
                .body("data.operational", is(true))
                .body("data.adminEmail", is("ana@zapateria.pe"));

        String ana = login("ana@zapateria.pe", "ana12345");

        // Empresa nueva: sin fardos ni clientes de la demo, y no puede ver un fardo ajeno
        given().auth().oauth2(ana).get("/api/v1/bales").then().statusCode(200).body("data.content.size()", is(0));
        given().auth().oauth2(ana).get("/api/v1/customers").then().statusCode(200).body("data.content.size()", is(0));
        given().auth().oauth2(ana).get("/api/v1/bales/1").then().statusCode(404);

        // Mismo nombre de categoría y código de fardo que la demo: permitido (únicos por empresa)
        int categoryId = given().auth().oauth2(ana).contentType(ContentType.JSON)
                .body("{\"name\":\"Deportivas\"}")
                .post("/api/v1/categories").then().statusCode(201).extract().path("data.id");
        given().auth().oauth2(ana).contentType(ContentType.JSON)
                .body("{\"code\":\"FD-0001\",\"name\":\"Fardo Ana\",\"categoryId\":" + categoryId
                        + ",\"grade\":\"PRIMERA\",\"price\":500,\"stock\":3}")
                .post("/api/v1/bales").then().statusCode(201);

        // Su tienda pública solo muestra sus fardos
        given().header("X-Store", "zapateria-ana").get("/api/v1/bales?active=true")
                .then().statusCode(200).body("data.content.size()", is(1)).body("data.content[0].name", is("Fardo Ana"));
        given().header("X-Store", "zapateria-ana").get("/api/v1/store/info")
                .then().statusCode(200).body("data.name", is("Zapatería Ana"));

        // Tiene su propio plan contable y series
        given().auth().oauth2(ana).get("/api/v1/document-series")
                .then().statusCode(200).body("data.size()", is(3)).body("data.lastNumber", everyItem(is(0)));

        // Suspendida: no puede entrar
        int companyId = given().auth().oauth2(superToken).get("/api/v1/platform/companies")
                .then().extract().path("data.find { it.slug == 'zapateria-ana' }.id");
        given().auth().oauth2(superToken).contentType(ContentType.JSON).body("{}").post("/api/v1/platform/companies/" + companyId + "/suspend").then().statusCode(200);
        given().contentType(ContentType.JSON)
                .body("{\"email\":\"ana@zapateria.pe\",\"password\":\"ana12345\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(401).body("message", containsString("suspendido"));
    }
}

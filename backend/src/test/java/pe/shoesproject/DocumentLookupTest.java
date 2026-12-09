package pe.shoesproject;

import com.sun.net.httpserver.HttpServer;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Objects;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/**
 * Búsqueda de proveedores y clientes por RUC/DNI: base local → SUNAT (se registra) → formulario.
 * SUNAT se reemplaza por un portal falso en localhost:18765 que sirve HTML real capturado.
 */
@QuarkusTest
class DocumentLookupTest {

    static final String RUC_SUNAT = "20131312955";
    static final String RUC_UNKNOWN = "20888777661";
    static final String DNI = "45871236";
    static HttpServer portal;

    @BeforeAll
    static void startPortal() throws Exception {
        String active = read("/sunat/ruc-activo.html");
        String missing = read("/sunat/ruc-no-existe.html");
        String person = active.replace(RUC_SUNAT + " - SUPERINTENDENCIA NACIONAL DE ADUANAS Y DE ADMINISTRACION TRIBUTARIA - SUNAT",
                "10458712366 - PEREZ GOMEZ, JUAN CARLOS");
        portal = HttpServer.create(new InetSocketAddress("localhost", 18765), 0);
        portal.createContext("/consulta", ex -> {
            String html = "<html></html>";
            if ("POST".equals(ex.getRequestMethod())) {
                String body = URLDecoder.decode(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8), StandardCharsets.UTF_8);
                html = body.contains("nroRuc=" + RUC_SUNAT) ? active : body.contains("nroRuc=10458712366") ? person : missing;
            } else {
                ex.getResponseHeaders().add("Set-Cookie", "ITMRCONSRUCSESSION=abc; Path=/");
            }
            byte[] out = html.getBytes(StandardCharsets.ISO_8859_1);
            ex.getResponseHeaders().add("Content-Type", "text/html; charset=ISO-8859-1");
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        portal.start();
    }

    @AfterAll
    static void stopPortal() {
        portal.stop(0);
    }

    static String read(String path) throws Exception {
        try (InputStream in = DocumentLookupTest.class.getResourceAsStream(path)) {
            return new String(Objects.requireNonNull(in).readAllBytes(), StandardCharsets.ISO_8859_1);
        }
    }

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    @Test
    void supplierComesFromSunatOnceThenLocal() {
        String token = login();
        given().auth().oauth2(token).post("/api/v1/suppliers/lookup/" + RUC_SUNAT)
                .then().statusCode(200)
                .body("data.found", is(true))
                .body("data.created", is(true))
                .body("data.source", is("SUNAT"))
                .body("data.entity.name", startsWith("SUPERINTENDENCIA NACIONAL DE ADUANAS"))
                .body("data.entity.address", containsString("LIMA"))
                .body("data.data.status", is("ACTIVO"));
        // La segunda vez ya está en la base local
        given().auth().oauth2(token).post("/api/v1/suppliers/lookup/" + RUC_SUNAT)
                .then().statusCode(200)
                .body("data.source", is("LOCAL"))
                .body("data.created", is(false));
    }

    @Test
    void customerByDniIsCreatedWithFullName() {
        String token = login();
        given().auth().oauth2(token).post("/api/v1/customers/lookup/" + DNI)
                .then().statusCode(200)
                .body("data.created", is(true))
                .body("data.entity.fullName", is("JUAN CARLOS PEREZ GOMEZ"))
                .body("data.entity.documentNumber", is(DNI));
    }

    @Test
    void notFoundAnywhereMeansUseTheForm() {
        String token = login();
        given().auth().oauth2(token).post("/api/v1/suppliers/lookup/" + RUC_UNKNOWN)
                .then().statusCode(200)
                .body("data.found", is(false))
                .body("data.online", is(true))
                .body("data.source", is("NONE"))
                .body("data.message", containsString("regístralo a mano"));
        // Solo consultar (para completar un formulario) no registra nada
        given().auth().oauth2(token).get("/api/v1/document-lookup/" + RUC_SUNAT)
                .then().statusCode(200).body("data.found", is(true)).body("data.created", is(false));
        given().auth().oauth2(token).post("/api/v1/customers/lookup/12345")
                .then().statusCode(409);
    }
}

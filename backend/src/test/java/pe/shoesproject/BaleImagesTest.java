package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.util.Base64;
import java.util.List;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Galería de imágenes del fardo: por URL y por archivo, orden, principal sincronizada con imageUrl y borrado. */
@QuarkusTest
class BaleImagesTest {

    /** PNG de 1x1 píxel. */
    private static final byte[] PNG = Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void galleryWithUrlsAndUploads() {
        String token = login();

        // Fardo creado con el campo antiguo imageUrl: queda como primera imagen
        int baleId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"IMG-T1\",\"name\":\"Fardo con fotos\",\"categoryId\":1,\"grade\":\"PRIMERA\","
                        + "\"price\":300,\"stock\":1,\"imageUrl\":\"https://example.com/a.jpg\"}")
                .post("/api/v1/bales")
                .then().statusCode(201).body("data.imageUrl", is("https://example.com/a.jpg"))
                .extract().path("data.id");
        given().get("/api/v1/bales/" + baleId + "/images")
                .then().statusCode(404); // sin login ni tienda no hay empresa
        given().auth().oauth2(token).get("/api/v1/bales/" + baleId + "/images")
                .then().statusCode(200)
                .body("data.size()", is(1))
                .body("data[0].source", is("URL"))
                .body("data[0].url", is("https://example.com/a.jpg"));

        // Otra por URL
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"url\":\"http://example.com/b.png\"}")
                .post("/api/v1/bales/" + baleId + "/images/url")
                .then().statusCode(200).body("data.size()", is(2)).body("data[1].url", is("http://example.com/b.png"));
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"url\":\"javascript:alert(1)\"}")
                .post("/api/v1/bales/" + baleId + "/images/url")
                .then().statusCode(409);

        // Subida de un PNG
        List<Integer> ids = given().auth().oauth2(token)
                .multiPart("files", "foto.png", PNG, "image/png")
                .post("/api/v1/bales/" + baleId + "/images/upload")
                .then().statusCode(200)
                .body("data.size()", is(3))
                .body("data[2].source", is("FILE"))
                .body("data[2].fileName", is("foto.png"))
                .extract().path("data.id");
        int fileId = ids.get(2);

        // Se sirve sin login
        byte[] served = given().get("/api/v1/bales/images/" + fileId + "/file")
                .then().statusCode(200).contentType("image/png")
                .extract().asByteArray();
        org.junit.jupiter.api.Assertions.assertArrayEquals(PNG, served);

        // Un archivo que no es imagen se rechaza
        given().auth().oauth2(token)
                .multiPart("files", "nota.txt", "hola".getBytes(), "text/plain")
                .post("/api/v1/bales/" + baleId + "/images/upload")
                .then().statusCode(409);
        // Un texto disfrazado de PNG también
        given().auth().oauth2(token)
                .multiPart("files", "falso.png", "<html></html>".getBytes(), "image/png")
                .post("/api/v1/bales/" + baleId + "/images/upload")
                .then().statusCode(409);

        // La subida pasa a ser la principal: imageUrl del fardo apunta al archivo
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(List.of(fileId, ids.get(0), ids.get(1)))
                .put("/api/v1/bales/" + baleId + "/images/order")
                .then().statusCode(200)
                .body("data[0].id", is(fileId))
                .body("data[0].position", is(0));
        given().auth().oauth2(token).get("/api/v1/bales/" + baleId)
                .then().body("data.imageUrl", is("/api/v1/bales/images/" + fileId + "/file"));

        // Orden incompleto: error
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(List.of(fileId))
                .put("/api/v1/bales/" + baleId + "/images/order")
                .then().statusCode(409);

        // Editar el fardo con la imageUrl antigua no cambia la principal
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"IMG-T1\",\"name\":\"Fardo con fotos\",\"categoryId\":1,\"grade\":\"PRIMERA\","
                        + "\"price\":300,\"stock\":1,\"imageUrl\":\"https://example.com/otra.jpg\"}")
                .put("/api/v1/bales/" + baleId)
                .then().statusCode(200).body("data.imageUrl", is("/api/v1/bales/images/" + fileId + "/file"));

        // Al borrar la principal, la siguiente toma su lugar
        given().auth().oauth2(token).delete("/api/v1/bales/images/" + fileId)
                .then().statusCode(200).body("data.size()", is(2)).body("data[0].id", is(ids.get(0)));
        given().auth().oauth2(token).get("/api/v1/bales/" + baleId)
                .then().body("data.imageUrl", is("https://example.com/a.jpg"));
        given().get("/api/v1/bales/images/" + fileId + "/file").then().statusCode(404);

        // Borrando todas, el fardo queda sin imagen
        given().auth().oauth2(token).delete("/api/v1/bales/images/" + ids.get(0)).then().statusCode(200);
        given().auth().oauth2(token).delete("/api/v1/bales/images/" + ids.get(1))
                .then().statusCode(200).body("data.size()", is(0));
        given().auth().oauth2(token).get("/api/v1/bales/" + baleId)
                .then().body("data.imageUrl", nullValue());
    }
}

package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Chatbot de ventas guiado: del catálogo a la reserva con varios productos, y sus casos de error. */
@QuarkusTest
class SalesChatTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    private int bale(String token, String code, int stock, int price) {
        return given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"code\":\"" + code + "\",\"name\":\"Chat " + code + "\",\"categoryId\":1,\"grade\":\"PRIMERA\","
                        + "\"price\":" + price + ",\"stock\":" + stock + "}")
                .post("/api/v1/bales").then().statusCode(201).extract().path("data.id");
    }

    private int stock(int baleId) {
        return given().header("X-Store", "shoesproject").get("/api/v1/bales/" + baleId).then().extract().path("data.stock");
    }

    private ValidatableResponse say(String session, String message) {
        Map<String, Object> body = new HashMap<>();
        body.put("sessionId", session);
        body.put("message", message);
        return given().header("X-Store", "shoesproject").contentType(ContentType.JSON).body(body)
                .post("/api/v1/store/chat/session").then().statusCode(200);
    }

    private String start() {
        return say(null, null).body("data.state", is("MENU"))
                .body("data.text", containsString("Hola"))
                .body("data.options.value", hasItems("productos", "buscar", "pedido"))
                .extract().path("data.sessionId");
    }

    private static String dni() {
        return String.valueOf(ThreadLocalRandom.current().nextInt(10_000_000, 99_999_999));
    }

    @Test
    void fullFlowCreatesPendingReservationWithItsDetail() {
        String token = login();
        int a = bale(token, "CHAT-A", 6, 400);
        int b = bale(token, "CHAT-B", 4, 250);
        String s = start();

        // Catálogo y búsqueda: tarjetas con precio y stock
        say(s, "productos").body("data.state", is("CATALOGO")).body("data.type", is("PRODUCTS"))
                .body("data.products.size()", greaterThan(0)).body("data.options.value", hasItem("buscar"));
        say(s, "buscar").body("data.state", is("BUSCAR"));
        say(s, "chat-a").body("data.state", is("CATALOGO"))
                .body("data.products.find { it.id == " + a + " }.storePrice", is(400.0f))
                .body("data.products.find { it.id == " + a + " }.stock", is(6));

        // Elegir, cantidad, agregar otro
        say(s, "elegir:" + a).body("data.state", is("CANTIDAD")).body("data.input", is("NUMBER"))
                .body("data.options.value", hasItems("1", "5"));
        say(s, "2").body("data.state", is("SEGUIR")).body("data.cart.units", is(2)).body("data.cart.total", is(800.0f));
        say(s, "otro").body("data.state", is("CATALOGO"));
        say(s, "elegir:" + b).body("data.state", is("CANTIDAD"));
        say(s, "1").body("data.cart.items.size()", is(2));

        // Ver y editar el pedido en curso
        say(s, "pedido").body("data.state", is("PEDIDO")).body("data.type", is("CART"));
        say(s, "cambiar:" + b).body("data.state", is("EDITAR"));
        say(s, "3").body("data.state", is("PEDIDO")).body("data.cart.total", is(1550.0f));
        say(s, "menos:" + b).body("data.cart.units", is(4));

        // Al recargar la página se retoma el mismo paso y el mismo pedido
        say(s, "").body("data.state", is("PEDIDO")).body("data.cart.units", is(4));

        // Datos del cliente y resumen
        String doc = dni();
        say(s, "continuar").body("data.state", is("NOMBRE"));
        say(s, "rosa  flores").body("data.state", is("DOCUMENTO")).body("data.customer.fullName", is("Rosa Flores"));
        say(s, doc).body("data.state", is("CELULAR")).body("data.input", is("TEL"));
        say(s, "987 654 321").body("data.state", is("RESUMEN")).body("data.type", is("SUMMARY"))
                .body("data.customer.phone", is("987654321")).body("data.cart.total", is(1300.0f))
                .body("data.options.value", hasItem("confirmar"));

        int reservationId = say(s, "confirmar").body("data.state", is("FIN")).body("data.type", is("CONFIRMATION"))
                .body("data.reservation.code", startsWith("RES-"))
                .body("data.reservation.status", is("ACTIVA"))
                .body("data.reservation.total", is(1300.0f))
                .body("data.reservation.items.size()", is(2))
                .body("data.cart.units", is(0))
                .body("data.text", containsString("Gracias"))
                .extract().path("data.reservation.id");
        org.junit.jupiter.api.Assertions.assertEquals(4, stock(a));
        org.junit.jupiter.api.Assertions.assertEquals(2, stock(b));

        // Bandeja: aparece pendiente (ACTIVA) con su detalle
        given().auth().oauth2(token).get("/api/v1/reservations?status=ACTIVA").then().statusCode(200)
                .body("data.find { it.id == " + reservationId + " }.customerName", is("Rosa Flores"));
        given().auth().oauth2(token).get("/api/v1/reservations/" + reservationId).then().statusCode(200)
                .body("data.phone", is("987654321")).body("data.quantity", is(4))
                .body("data.items.baleId", contains(a, b)).body("data.items.quantity", contains(2, 2));

        // Atendida = convertir en pedido: el pedido lleva los dos productos y el stock sigue descontado
        given().auth().oauth2(token).contentType(ContentType.JSON).post("/api/v1/reservations/" + reservationId + "/convert").then().statusCode(200)
                .body("data.status", is("CONVERTIDA")).body("data.orderCode", startsWith("PED-"));
        org.junit.jupiter.api.Assertions.assertEquals(4, stock(a));
        org.junit.jupiter.api.Assertions.assertEquals(2, stock(b));
    }

    @Test
    void invalidInputRepeatsTheQuestionKindly() {
        String token = login();
        int a = bale(token, "CHAT-C", 2, 300);
        String s = start();

        say(s, "qwertyuiop").body("data.state", is("MENU")).body("data.text", containsString("no te entendí"))
                .body("data.options.value", hasItems("productos", "buscar", "pedido"));

        say(s, "elegir:" + a).body("data.state", is("CANTIDAD")).body("data.options.value", hasItems("1", "2"))
                .body("data.options.value", not(hasItem("3")));
        say(s, "muchos").body("data.state", is("CANTIDAD")).body("data.text", containsString("número"));
        // Más que el stock
        say(s, "3").body("data.state", is("CANTIDAD")).body("data.text", containsString("Solo tenemos 2"))
                .body("data.cart.units", is(0));
        say(s, "2").body("data.state", is("SEGUIR"));
        say(s, "tal vez").body("data.state", is("SEGUIR")).body("data.text", containsString("no te entendí"));
        // Ya no se puede agregar más de ese producto
        say(s, "elegir:" + a).body("data.state", is("SEGUIR")).body("data.text", containsString("todas las unidades"));

        say(s, "continuar").body("data.state", is("NOMBRE"));
        say(s, "12").body("data.state", is("NOMBRE")).body("data.text", containsString("nombre completo"));
        say(s, "Luis Paz").body("data.state", is("DOCUMENTO"));
        say(s, "1234").body("data.state", is("DOCUMENTO")).body("data.text", containsString("8 dígitos"));
        say(s, dni()).body("data.state", is("CELULAR"));
        say(s, "12345").body("data.state", is("CELULAR")).body("data.text", containsString("9 dígitos"));

        // Un id de sesión desconocido abre una conversación nueva (sin errores técnicos)
        say("no-existe", "hola").body("data.state", is("MENU")).body("data.sessionId", not("no-existe"));
        // Producto inexistente
        say(s, "elegir:999999").body("data.state", is("CATALOGO")).body("data.text", containsString("ya no está disponible"));
    }

    @Test
    void cancelHalfwayDiscardsTheOrderAndKeepsStock() {
        String token = login();
        int a = bale(token, "CHAT-D", 5, 200);
        String s = start();

        say(s, "elegir:" + a);
        say(s, "2").body("data.cart.units", is(2));
        // «menú» vuelve al inicio sin perder el pedido
        say(s, "menú").body("data.state", is("MENU")).body("data.options.label", hasItem(containsString("(2)")));
        say(s, "pedido").body("data.cart.units", is(2));
        say(s, "continuar");
        say(s, "Ana Ruiz").body("data.state", is("DOCUMENTO"));

        // «cancelar» a medio pedido descarta todo
        say(s, "Cancelar").body("data.state", is("MENU")).body("data.text", containsString("descarté"))
                .body("data.cart.units", is(0));
        say(s, "pedido").body("data.text", containsString("vacío"));
        say(s, "continuar").body("data.state", is("CATALOGO")).body("data.text", containsString("vacío"));
        org.junit.jupiter.api.Assertions.assertEquals(5, stock(a));
    }

    @Test
    void annulledReservationReturnsTheStockOfEveryItem() {
        String token = login();
        int a = bale(token, "CHAT-E", 3, 100);
        int b = bale(token, "CHAT-F", 3, 100);
        String s = start();
        say(s, "elegir:" + a);
        say(s, "1");
        say(s, "elegir:" + b);
        say(s, "2");
        say(s, "continuar");
        say(s, "Pedro Soto");
        say(s, dni());
        say(s, "912345678");
        int id = say(s, "si").body("data.state", is("FIN")).extract().path("data.reservation.id");
        org.junit.jupiter.api.Assertions.assertEquals(2, stock(a));
        org.junit.jupiter.api.Assertions.assertEquals(1, stock(b));

        given().auth().oauth2(token).contentType(ContentType.JSON).post("/api/v1/reservations/" + id + "/cancel").then().statusCode(200)
                .body("data.status", is("CANCELADA"));
        org.junit.jupiter.api.Assertions.assertEquals(3, stock(a));
        org.junit.jupiter.api.Assertions.assertEquals(3, stock(b));
        // Segunda reserva en la misma conversación: vuelve a pedir los datos (ofrece los anteriores como botón)
        say(s, "elegir:" + a);
        say(s, "1");
        say(s, "continuar la reserva").body("data.state", is("NOMBRE"))
                .body("data.text", containsString("nombre completo"))
                .body("data.options.value", hasItem("Pedro Soto"));
        say(s, "Pedro Soto").body("data.state", is("DOCUMENTO"));
        say(s, "12345678").body("data.state", is("CELULAR"));
        say(s, "987 111 222").body("data.state", is("RESUMEN")).body("data.customer.phone", is("987111222"));
        say(s, "sí, confirmo").body("data.state", is("FIN"));

        // Ya anulada no se puede volver a anular
        given().auth().oauth2(token).contentType(ContentType.JSON).post("/api/v1/reservations/" + id + "/cancel").then().statusCode(409);
    }
}

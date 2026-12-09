package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Compra al crédito en cuotas: calendario, pagos aplicados a la cuota más antigua y cuotas vencidas. */
@QuarkusTest
class PurchaseInstallmentsTest {

    private String login() {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"admin@shoesproject.pe\",\"password\":\"admin123\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void creditPurchaseInInstallments() {
        String token = login();
        LocalDate today = LocalDate.now();

        // El fardo necesita su saldo inicial en el kardex (si ya lo tiene, responde error y se ignora)
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"baleId\":2,\"unitCost\":100}").post("/api/v1/inventory/opening");

        int supplierId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20111222333\",\"name\":\"Proveedor Cuotas SAC\",\"creditDays\":30}")
                .post("/api/v1/suppliers")
                .then().statusCode(201).extract().path("data.id");

        // Nota de venta (sin IGV) por 300: cuotas de 100 (vencida hace 5 días), 100 y 100
        String base = "{\"supplierId\":" + supplierId + ",\"documentType\":\"NOTA_VENTA\",\"issueDate\":\"" + today.minusDays(10)
                + "\",\"paymentCondition\":\"CREDITO\",\"items\":[{\"baleId\":2,\"quantity\":3,\"unitCost\":100}],\"installments\":[";

        // Si las cuotas no suman el total, se rechaza
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "{\"dueDate\":\"" + today + "\",\"amount\":100}]}")
                .post("/api/v1/purchases")
                .then().statusCode(409).body("message", containsString("suman"));

        int purchaseId = given().auth().oauth2(token).contentType(ContentType.JSON)
                .body(base + "{\"dueDate\":\"" + today.minusDays(5) + "\",\"amount\":100},"
                        + "{\"dueDate\":\"" + today.plusDays(25) + "\",\"amount\":100},"
                        + "{\"dueDate\":\"" + today.plusDays(55) + "\",\"amount\":100}]}")
                .post("/api/v1/purchases")
                .then().statusCode(201)
                .body("data.total", is(300.0f))
                .body("data.installments.size()", is(3))
                .body("data.installments[0].status", is("VENCIDA"))
                .body("data.installments[0].daysOverdue", is(5))
                .body("data.dueDate", is(today.minusDays(5).toString()))
                .extract().path("data.id");

        // Aparecen en el calendario y como deuda vencida
        given().auth().oauth2(token).get("/api/v1/payables/schedule")
                .then().statusCode(200)
                .body("data.findAll { it.purchaseId == " + purchaseId + " }.size()", is(3));

        // Pagar 150: cubre la cuota 1 y la mitad de la 2
        given().auth().oauth2(token).contentType(ContentType.JSON)
                .body("{\"paymentDate\":\"" + today + "\",\"amount\":150,\"method\":\"TRANSFERENCIA\"}")
                .post("/api/v1/purchases/" + purchaseId + "/payments")
                .then().statusCode(200)
                .body("data.status", is("PARCIAL"))
                .body("data.installments[0].status", is("PAGADA"))
                .body("data.installments[1].status", is("PARCIAL"))
                .body("data.installments[1].balance", is(50.0f))
                .body("data.installments[2].status", is("PENDIENTE"))
                .body("data.dueDate", is(today.plusDays(25).toString()))
                .body("data.daysOverdue", nullValue());

        given().auth().oauth2(token).get("/api/v1/payables/schedule")
                .then().body("data.findAll { it.purchaseId == " + purchaseId + " }.size()", is(2));
    }
}

package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/**
 * Pase a producción: una empresa nueva hace compras, ventas y caja de prueba; al borrar «solo movimientos» queda sin
 * movimientos ni stock pero conserva productos, clientes y proveedores; al borrar «todo» queda vacía. La empresa demo
 * (otra empresa) no se toca.
 */
@QuarkusTest
class CompanyResetTest {

    private static String login(String email, String password) {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}")
                .post("/api/v1/auth/login")
                .then().statusCode(200)
                .extract().path("data.token");
    }

    @Test
    void resetsOnlyTheCurrentCompany() {
        LocalDate today = LocalDate.now();
        String sa = login("superadmin@shoesproject.pe", "super123");
        int plan = given().auth().oauth2(sa).get("/api/v1/platform/plans")
                .then().statusCode(200).extract().path("data.find { it.code == 'PRO' }.id");
        given().auth().oauth2(sa).contentType(ContentType.JSON)
                .body("{\"tradeName\":\"Capacitación SAC\",\"slug\":\"capacitacion-reset\",\"planId\":" + plan + ",\"months\":12,"
                        + "\"adminName\":\"Admin Capacitación\",\"adminEmail\":\"admin@capacitacion.pe\",\"adminPassword\":\"capa1234\"}")
                .post("/api/v1/platform/companies").then().statusCode(200);
        String t = login("admin@capacitacion.pe", "capa1234");

        // Lo que la empresa demo tenía antes (no debe cambiar)
        String demo = login("admin@shoesproject.pe", "admin123");
        int demoBales = given().auth().oauth2(demo).get("/api/v1/bales/page?size=200").then().statusCode(200)
                .extract().path("data.totalElements");

        // ---- Datos de capacitación: producto, compra al crédito, caja, venta al contado y al crédito, gasto
        int cat = given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"name\":\"Prueba\"}")
                .post("/api/v1/categories").then().statusCode(201).extract().path("data.id");
        int bale = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"code\":\"CAP-1\",\"name\":\"Fardo de práctica\",\"categoryId\":" + cat + ",\"grade\":\"PRIMERA\",\"price\":500,\"stock\":0}")
                .post("/api/v1/bales").then().statusCode(201).extract().path("data.id");
        given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"baleId\":" + bale + ",\"unitCost\":300}")
                .post("/api/v1/inventory/opening").then().statusCode(200);
        int prov = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"documentNumber\":\"20123456786\",\"name\":\"Proveedor de práctica\",\"creditDays\":30}")
                .post("/api/v1/suppliers").then().statusCode(201).extract().path("data.id");
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"supplierId\":" + prov + ",\"documentType\":\"BOLETA\",\"issueDate\":\"" + today
                        + "\",\"paymentCondition\":\"CREDITO\",\"items\":[{\"baleId\":" + bale + ",\"quantity\":10,\"unitCost\":300}]}")
                .post("/api/v1/purchases").then().statusCode(201);
        given().auth().oauth2(t).contentType(ContentType.JSON).body("{\"openingAmount\":100}")
                .post("/api/v1/cash/open").then().statusCode(200);
        int cliente = given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"fullName\":\"Cliente de práctica\",\"documentNumber\":\"40000001\"}")
                .post("/api/v1/customers").then().statusCode(201).extract().path("data.id");
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"customerId\":" + cliente + ",\"documentType\":\"BOLETA\",\"items\":[{\"baleId\":" + bale
                        + ",\"quantity\":2,\"unitPrice\":500}],\"payments\":[{\"method\":\"EFECTIVO\",\"amount\":1000}]}")
                .post("/api/v1/orders").then().statusCode(201).body("data.documentCode", is("B001-00000001"));
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"customerId\":" + cliente + ",\"documentType\":\"BOLETA\",\"paymentCondition\":\"CREDITO\",\"items\":[{\"baleId\":" + bale
                        + ",\"quantity\":1,\"unitPrice\":500}]}")
                .post("/api/v1/orders").then().statusCode(201);
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"type\":\"GASTO\",\"method\":\"EFECTIVO\",\"amount\":50,\"description\":\"Movilidad\"}")
                .post("/api/v1/cash/movements").then().statusCode(200);

        // ---- Confirmación: nombre y contraseña correctos; solo el ADMIN
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"scope\":\"MOVEMENTS\",\"confirmName\":\"Otra empresa\",\"password\":\"capa1234\"}")
                .post("/api/v1/company/reset-data").then().statusCode(409);
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"scope\":\"MOVEMENTS\",\"confirmName\":\"Capacitación SAC\",\"password\":\"mala\"}")
                .post("/api/v1/company/reset-data").then().statusCode(409);
        given().auth().oauth2(sa).contentType(ContentType.JSON)
                .body("{\"scope\":\"MOVEMENTS\",\"confirmName\":\"Capacitación SAC\",\"password\":\"super123\"}")
                .post("/api/v1/company/reset-data").then().statusCode(403);

        // ---- Solo movimientos
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"scope\":\"MOVEMENTS\",\"confirmName\":\" capacitación sac \",\"password\":\"capa1234\"}")
                .post("/api/v1/company/reset-data").then().statusCode(200)
                .body("data.totalRows", greaterThan(0))
                .body("data.deleted.orders", is(2))
                .body("data.deleted.purchases", is(1));

        given().auth().oauth2(t).get("/api/v1/orders/page").then().statusCode(200).body("data.totalElements", is(0));
        given().auth().oauth2(t).get("/api/v1/purchases").then().statusCode(200).body("data.size()", is(0));
        given().auth().oauth2(t).get("/api/v1/cash/current").then().statusCode(200).body("data", nullValue());
        given().auth().oauth2(t).get("/api/v1/receivables").then().statusCode(200).body("data.totalDue", is(0));
        given().auth().oauth2(t).get("/api/v1/payables").then().statusCode(200).body("data.totalDue", is(0));
        given().auth().oauth2(t).get("/api/v1/accounting/entries").then().statusCode(200).body("data.size()", is(0));
        given().auth().oauth2(t).get("/api/v1/inventory/kardex/" + bale).then().statusCode(200)
                .body("data.lines.size()", is(0)).body("data.opened", is(false));
        // se quedan producto (en 0), cliente y proveedor
        given().auth().oauth2(t).get("/api/v1/bales/" + bale).then().statusCode(200).body("data.stock", is(0));
        given().auth().oauth2(t).get("/api/v1/customers/" + cliente).then().statusCode(200);
        given().auth().oauth2(t).get("/api/v1/suppliers").then().statusCode(200).body("data.size()", is(1));
        // los correlativos vuelven a empezar
        given().auth().oauth2(t).get("/api/v1/document-series").then().statusCode(200)
                .body("data.lastNumber", everyItem(is(0)));

        // ---- Todo
        given().auth().oauth2(t).contentType(ContentType.JSON)
                .body("{\"scope\":\"ALL\",\"confirmName\":\"Capacitación SAC\",\"password\":\"capa1234\"}")
                .post("/api/v1/company/reset-data").then().statusCode(200)
                .body("data.deleted.bales", is(1))
                .body("data.deleted.customers", is(1))
                .body("data.deleted.suppliers", is(1));
        given().auth().oauth2(t).get("/api/v1/bales/page").then().statusCode(200).body("data.totalElements", is(0));
        given().auth().oauth2(t).get("/api/v1/categories").then().statusCode(200).body("data.size()", is(0));
        // usuarios, sucursal y formas de pago siguen ahí
        given().auth().oauth2(t).get("/api/v1/company/branches").then().statusCode(200).body("data.size()", is(1));
        given().auth().oauth2(t).get("/api/v1/payment-methods").then().statusCode(200).body("data.size()", greaterThan(0));
        login("admin@capacitacion.pe", "capa1234");

        // La empresa demo no cambió
        given().auth().oauth2(demo).get("/api/v1/bales/page?size=200").then().statusCode(200)
                .body("data.totalElements", is(demoBales));
    }
}

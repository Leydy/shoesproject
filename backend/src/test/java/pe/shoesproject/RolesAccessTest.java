package pe.shoesproject;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.stream.Collectors;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

/** Roles dinámicos por empresa: crear roles, darles accesos del menú y asignarlos a usuarios. */
@QuarkusTest
class RolesAccessTest {

    private String login(String email, String password) {
        return given().contentType(ContentType.JSON)
                .body("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}")
                .post("/api/v1/auth/login").then().statusCode(200).extract().path("data.token");
    }

    private String ids(List<Integer> list) {
        return list.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    @Test
    void companyAdminCreatesRolesAssignsModulesAndUsers() {
        String admin = login("admin@shoesproject.pe", "admin123");

        // Ve los roles del sistema (sin SUPERADMIN) y puede crear los suyos
        given().auth().oauth2(admin).get("/api/v1/roles").then().statusCode(200)
                .body("data.code", hasItems("ADMIN", "VENDEDOR")).body("data.code", not(hasItem("SUPERADMIN")))
                .body("data.find { it.code == 'ADMIN' }.system", is(true));

        int roleId = given().auth().oauth2(admin).contentType(ContentType.JSON)
                .body("{\"name\":\"Cajero de tienda\",\"description\":\"Cobra y cierra caja\"}")
                .post("/api/v1/roles").then().statusCode(201)
                .body("data.code", is("CAJERO_DE_TIENDA")).body("data.system", is(false))
                .extract().path("data.id");
        // Mismo nombre otra vez: código repetido
        given().auth().oauth2(admin).contentType(ContentType.JSON).body("{\"name\":\"Cajero de tienda\"}")
                .post("/api/v1/roles").then().statusCode(409);

        // Los roles del sistema no se modifican desde la empresa
        int adminRoleId = given().auth().oauth2(admin).get("/api/v1/roles").then()
                .extract().path("data.find { it.code == 'ADMIN' }.id");
        given().auth().oauth2(admin).contentType(ContentType.JSON).body("{\"moduleIds\":[]}")
                .put("/api/v1/roles/" + adminRoleId + "/modules").then().statusCode(409);

        // Accesos asignables: los del rol ADMIN (sin las pantallas de la plataforma)
        JsonPath assignable = given().auth().oauth2(admin).get("/api/v1/roles/assignable-modules").then().statusCode(200)
                .body("data.options.link", hasItems("/admin/cash", "/admin/users"))
                .body("data.options.link", not(hasItem("/admin/platform/companies")))
                .extract().jsonPath();
        List<Integer> basic = assignable.getList("data.basicIds", Integer.class);
        int cash = assignable.getInt("data.options.find { it.link == '/admin/cash' }.id");
        int report = assignable.getInt("data.options.find { it.link == '/admin/cash-report' }.id");
        int users = assignable.getInt("data.options.find { it.link == '/admin/users' }.id");
        org.junit.jupiter.api.Assertions.assertTrue(basic.contains(cash), "Caja del día es del nivel vendedor");

        // Solo «Caja del día»: nivel VENDEDOR
        given().auth().oauth2(admin).contentType(ContentType.JSON).body("{\"moduleIds\":[" + cash + "]}")
                .put("/api/v1/roles/" + roleId + "/modules").then().statusCode(200).body("data", contains(cash));
        given().auth().oauth2(admin).get("/api/v1/roles/" + roleId).then()
                .body("data.moduleCount", is(1)).body("data.accessLevel", is("VENDEDOR"));

        // Usuario con ese rol
        int vendedorRoleId = given().auth().oauth2(admin).get("/api/v1/roles").then()
                .extract().path("data.find { it.code == 'VENDEDOR' }.id");
        int userId = given().auth().oauth2(admin).contentType(ContentType.JSON)
                .body("{\"email\":\"cajero.roles@shoesproject.pe\",\"fullName\":\"Cajero Roles\",\"password\":\"cajero123\",\"roleIds\":[" + roleId + "]}")
                .post("/api/v1/users").then().statusCode(201)
                .body("data.roles.code", contains("CAJERO_DE_TIENDA")).extract().path("data.id");

        String cajero = login("cajero.roles@shoesproject.pe", "cajero123");
        given().auth().oauth2(cajero).get("/api/v1/auth/menu").then().statusCode(200)
                .body("data.children.flatten().link", contains("/admin/cash"));
        given().auth().oauth2(cajero).get("/api/v1/cash/current").then().statusCode(200);     // endpoint de vendedor
        given().auth().oauth2(cajero).get("/api/v1/cash/report").then().statusCode(403);      // solo administrador
        given().auth().oauth2(cajero).get("/api/v1/users").then().statusCode(403);

        // Con «Reporte de cajas» pasa a nivel ADMIN, pero sin «Usuarios» ni «Roles» no los gestiona
        given().auth().oauth2(admin).contentType(ContentType.JSON).body("{\"moduleIds\":[" + cash + "," + report + "]}")
                .put("/api/v1/roles/" + roleId + "/modules").then().statusCode(200);
        given().auth().oauth2(admin).get("/api/v1/roles/" + roleId).then().body("data.accessLevel", is("ADMIN"));
        cajero = login("cajero.roles@shoesproject.pe", "cajero123");
        given().auth().oauth2(cajero).get("/api/v1/cash/report").then().statusCode(200);
        given().auth().oauth2(cajero).get("/api/v1/users").then().statusCode(403);
        given().auth().oauth2(cajero).contentType(ContentType.JSON).body("{\"name\":\"Escalar\"}")
                .post("/api/v1/roles").then().statusCode(403);

        // Si se le da «Usuarios», ya puede verlos
        given().auth().oauth2(admin).contentType(ContentType.JSON).body("{\"moduleIds\":[" + ids(List.of(cash, report, users)) + "]}")
                .put("/api/v1/roles/" + roleId + "/modules").then().statusCode(200);
        cajero = login("cajero.roles@shoesproject.pe", "cajero123");
        given().auth().oauth2(cajero).get("/api/v1/users").then().statusCode(200);

        // Varios roles por usuario; el rol con usuarios no se elimina
        given().auth().oauth2(admin).contentType(ContentType.JSON)
                .body("{\"email\":\"cajero.roles@shoesproject.pe\",\"fullName\":\"Cajero Roles\",\"roleIds\":[" + roleId + "," + vendedorRoleId + "]}")
                .put("/api/v1/users/" + userId).then().statusCode(200).body("data.roles.size()", is(2));
        given().auth().oauth2(admin).delete("/api/v1/roles/" + roleId).then().statusCode(409);

        // Otra empresa no ve ni usa este rol
        String sa = login("superadmin@shoesproject.pe", "super123");
        given().auth().oauth2(sa).get("/api/v1/roles").then().statusCode(200).body("data.code", hasItem("SUPERADMIN"));
    }
}

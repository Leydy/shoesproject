package pe.shoesproject.shared.lookup;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Objects;

import static org.junit.jupiter.api.Assertions.*;

/** Lectura del HTML real del portal de consulta RUC de SUNAT (capturado en peru-consult-spring). */
class SunatScraperParseTest {

    static String fixture(String name) throws Exception {
        try (var in = SunatScraperParseTest.class.getResourceAsStream("/sunat/" + name)) {
            return new String(Objects.requireNonNull(in).readAllBytes(), StandardCharsets.ISO_8859_1);
        }
    }

    @Test
    void readsActiveTaxpayer() throws Exception {
        PersonData d = SunatScraper.parse(fixture("ruc-activo.html"), "20131312955").orElseThrow();
        assertEquals("SUPERINTENDENCIA NACIONAL DE ADUANAS Y DE ADMINISTRACION TRIBUTARIA - SUNAT", d.name());
        assertEquals("ACTIVO", d.status());
        assertEquals("HABIDO", d.condition());
        assertNotNull(d.address());
        assertTrue(d.address().contains("LIMA"), d.address());
        assertNull(d.warning());
    }

    @Test
    void unknownRucIsEmpty() throws Exception {
        assertTrue(SunatScraper.parse(fixture("ruc-no-existe.html"), "20888777661").isEmpty());
    }

    @Test
    void dniFromNaturalPersonRuc() {
        assertEquals("10458712366", SunatScraper.ruc10("45871236"));
        assertEquals("JUAN CARLOS PEREZ GOMEZ", SunatScraper.dniName("PEREZ GOMEZ, JUAN CARLOS"));
    }
}

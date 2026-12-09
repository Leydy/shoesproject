package pe.shoesproject.shared.lookup;

import jakarta.enterprise.context.ApplicationScoped;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * Consulta de RUC en el portal público de SUNAT (e-consultaruc), sin token.
 * <ol>
 *   <li>GET al portal para obtener la cookie de sesión.</li>
 *   <li>POST con accion=consPorRuc, el RUC y un token aleatorio de 52 caracteres (el portal no lo valida).</li>
 * </ol>
 * Un DNI se consulta como RUC de persona natural: 10 + DNI + dígito verificador; la razón social llega
 * como «APELLIDO_PAT APELLIDO_MAT, NOMBRES». Si la persona no tiene RUC, SUNAT no la encuentra.
 * Basado en peru-consult-spring (que a su vez se basa en giansalex/peru-consult-api).
 */
@ApplicationScoped
public class SunatScraper {

    private static final Logger LOG = Logger.getLogger(SunatScraper.class);

    private static final String SEL_ITEM = "div.list-group-item";
    private static final String SEL_HEADING = "h4.list-group-item-heading";
    private static final String SEL_VALUE = "p.list-group-item-text";
    private static final String SEL_RESULTS = "div.list-group";
    private static final String SEL_ERROR = "div.panel-body.text-center strong";

    private static final String LBL_RUC = "Número de RUC:";
    private static final String LBL_TIPO = "Tipo Contribuyente:";
    private static final String LBL_NOMBRE_COMERCIAL = "Nombre Comercial:";
    private static final String LBL_ESTADO = "Estado del Contribuyente:";
    private static final String LBL_CONDICION = "Condición del Contribuyente:";
    private static final String LBL_DOMICILIO = "Domicilio Fiscal:";
    private static final List<String> TWO_WORD_DEPTS = List.of("LA LIBERTAD", "MADRE DE DIOS", "SAN MARTIN");

    private static final String TOKEN_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

    @ConfigProperty(name = "app.sunat.enabled", defaultValue = "true")
    boolean enabled;

    @ConfigProperty(name = "app.sunat.ruc-url", defaultValue = "https://e-consultaruc.sunat.gob.pe/cl-ti-itmrconsruc/jcrS00Alias")
    String rucUrl;

    @ConfigProperty(name = "app.sunat.timeout-seconds", defaultValue = "15")
    int timeoutSeconds;

    @ConfigProperty(name = "app.sunat.cache-minutes", defaultValue = "60")
    int cacheMinutes;

    /** Caché en memoria: documento → (datos o vacío si no existe, momento de la consulta). */
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    private record Cached(Optional<PersonData> data, Instant at) {
    }

    public boolean enabled() {
        return enabled;
    }

    /** Busca un RUC (11 dígitos) o DNI (8). Vacío si SUNAT no lo encuentra. */
    public Optional<PersonData> find(String document) {
        if (!enabled) {
            throw new LookupUnavailableException("La consulta a SUNAT está desactivada");
        }
        Cached c = cache.get(document);
        if (c != null && c.at().plus(Duration.ofMinutes(cacheMinutes)).isAfter(Instant.now())) {
            return c.data();
        }
        Optional<PersonData> data = document.length() == 8 ? findDni(document) : findRuc(document);
        if (cacheMinutes > 0) {
            if (cache.size() > 2000) cache.clear();
            cache.put(document, new Cached(data, Instant.now()));
        }
        return data;
    }

    private Optional<PersonData> findDni(String dni) {
        return findRuc(ruc10(dni)).map(r -> new PersonData(dni, "DNI", dniName(r.name()), null, null, null, "SUNAT"));
    }

    private Optional<PersonData> findRuc(String ruc) {
        long t0 = System.currentTimeMillis();
        String html;
        try {
            html = fetch(ruc);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new LookupUnavailableException("Se interrumpió la consulta a SUNAT");
        } catch (Exception e) {
            LOG.warnf("SUNAT RUC=%s no responde: %s", ruc, e.getMessage());
            throw new LookupUnavailableException("SUNAT no responde; intenta en un momento o regístralo a mano");
        }
        Optional<PersonData> out = parse(html, ruc);
        LOG.infof("SUNAT RUC=%s %s en %d ms", ruc, out.isPresent() ? "encontrado" : "no existe", System.currentTimeMillis() - t0);
        return out;
    }

    /** Sesión nueva por consulta: GET (cookie) + POST (datos). La página llega en ISO-8859-1. */
    private String fetch(String ruc) throws Exception {
        HttpClient http = HttpClient.newBuilder()
                .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
                .connectTimeout(Duration.ofSeconds(Math.min(timeoutSeconds, 8)))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        Duration timeout = Duration.ofSeconds(timeoutSeconds);
        http.send(base(HttpRequest.newBuilder(URI.create(rucUrl)), timeout).GET().build(), HttpResponse.BodyHandlers.discarding());

        Map<String, String> form = new LinkedHashMap<>();
        form.put("accion", "consPorRuc");
        form.put("nroRuc", ruc);
        form.put("token", randomToken());
        form.put("contexto", "ti-it");
        form.put("modo", "1");
        form.put("razSoc", "");
        form.put("nrodoc", "");
        form.put("tipdoc", "1");
        String body = form.entrySet().stream()
                .map(e -> e.getKey() + "=" + URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));
        HttpResponse<byte[]> res = http.send(base(HttpRequest.newBuilder(URI.create(rucUrl)), timeout)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() >= 400) {
            throw new IllegalStateException("HTTP " + res.statusCode());
        }
        return new String(res.body(), StandardCharsets.ISO_8859_1);
    }

    private static HttpRequest.Builder base(HttpRequest.Builder b, Duration timeout) {
        return b.timeout(timeout)
                .header("User-Agent", USER_AGENT)
                .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                .header("Accept-Language", "es-PE,es;q=0.9");
    }

    private static String randomToken() {
        StringBuilder sb = new StringBuilder(52);
        for (int i = 0; i < 52; i++) {
            sb.append(TOKEN_CHARS.charAt(RANDOM.nextInt(TOKEN_CHARS.length())));
        }
        return sb.toString();
    }

    // ------------------------------------------------------------------ lectura del HTML

    /** Lee la ficha del contribuyente; vacío si SUNAT dice que no existe. */
    static Optional<PersonData> parse(String html, String ruc) {
        Document doc = Jsoup.parse(html);
        if (doc.selectFirst(SEL_RESULTS) == null) {
            Element err = doc.selectFirst(SEL_ERROR);
            String msg = err != null ? err.text() : "";
            if (msg.toLowerCase().contains("captcha")) {
                throw new LookupUnavailableException("SUNAT pidió captcha; intenta en un momento o regístralo a mano");
            }
            return Optional.empty();
        }
        String full = valueH4(doc, LBL_RUC);
        String[] parts = full.split(" - ", 2);
        String name = clean(parts.length > 1 ? parts[1] : full);
        if (name == null) {
            return Optional.empty();
        }
        String[] dom = address(doc);
        String address = dom[0];
        String place = java.util.stream.Stream.of(dom[3], dom[2], dom[1]).filter(s -> s != null && !s.isBlank() && !s.equals("-"))
                .collect(Collectors.joining(" - "));
        if (address != null && !place.isBlank()) {
            address = address + ", " + place;
        }
        String commercial = clean(text(doc, LBL_NOMBRE_COMERCIAL));
        return Optional.of(new PersonData(ruc, "RUC", name, address, clean(text(doc, LBL_ESTADO)),
                clean(text(doc, LBL_CONDICION)), "SUNAT", commercial, clean(text(doc, LBL_TIPO))));
    }

    /** «APELLIDO_PAT APELLIDO_MAT, NOMBRES» → «NOMBRES APELLIDO_PAT APELLIDO_MAT». */
    static String dniName(String razonSocial) {
        if (razonSocial == null || !razonSocial.contains(",")) {
            return razonSocial;
        }
        String[] p = razonSocial.split(",", 2);
        return (p[1].trim() + " " + p[0].trim()).trim();
    }

    /** RUC de persona natural para un DNI: 10 + DNI + dígito verificador (módulo 11). */
    static String ruc10(String dni) {
        String base = "10" + dni;
        int[] w = {5, 4, 3, 2, 7, 6, 5, 4, 3, 2};
        int sum = 0;
        for (int i = 0; i < 10; i++) {
            sum += (base.charAt(i) - '0') * w[i];
        }
        int check = 11 - sum % 11;
        return base + (check == 10 ? 0 : check == 11 ? 1 : check);
    }

    private static String text(Document doc, String label) {
        for (Element item : doc.select(SEL_ITEM)) {
            for (Element h : item.select(SEL_HEADING)) {
                if (label.equalsIgnoreCase(h.text().trim())) {
                    Element v = item.selectFirst(SEL_VALUE);
                    return v != null ? v.text().trim() : "";
                }
            }
        }
        return "";
    }

    /** El RUC y la razón social están en el segundo h4 del mismo bloque. */
    private static String valueH4(Document doc, String label) {
        for (Element item : doc.select(SEL_ITEM)) {
            var hs = item.select(SEL_HEADING);
            if (hs.stream().anyMatch(h -> label.equalsIgnoreCase(h.text().trim()))) {
                return hs.stream().map(h -> h.text().trim()).filter(t -> !label.equalsIgnoreCase(t)).findFirst().orElse("");
            }
        }
        return "";
    }

    /** Domicilio: «{calle} {DEPARTAMENTO}   -   {PROVINCIA}   -   {DISTRITO}» → [calle, dpto, provincia, distrito]. */
    private static String[] address(Document doc) {
        String raw = "";
        for (Element item : doc.select(SEL_ITEM)) {
            if (item.select(SEL_HEADING).stream().anyMatch(h -> LBL_DOMICILIO.equalsIgnoreCase(h.text().trim()))) {
                Element p = item.selectFirst(SEL_VALUE);
                raw = p != null ? p.wholeText() : "";
                break;
            }
        }
        if (raw.isBlank() || raw.trim().equals("-")) {
            return new String[]{null, null, null, null};
        }
        String[] cols = raw.split("\\s{10,}-\\s*");
        if (cols.length < 3) cols = raw.trim().split(" - ", 3);
        if (cols.length < 3) return new String[]{clean(raw), null, null, null};
        String street = cols[0].trim().replaceAll("\\s+", " ");
        String upper = street.toUpperCase();
        for (String two : TWO_WORD_DEPTS) {
            if (upper.endsWith(" " + two)) {
                return new String[]{clean(street.substring(0, street.length() - two.length() - 1)), two, clean(cols[1]), clean(cols[2])};
            }
        }
        int sp = street.lastIndexOf(' ');
        return sp < 0 ? new String[]{null, street, clean(cols[1]), clean(cols[2])}
                : new String[]{clean(street.substring(0, sp)), street.substring(sp + 1), clean(cols[1]), clean(cols[2])};
    }

    private static String clean(String s) {
        if (s == null) return null;
        String t = s.trim().replaceAll("\\s+", " ");
        return t.isEmpty() || t.equals("-") ? null : t;
    }
}

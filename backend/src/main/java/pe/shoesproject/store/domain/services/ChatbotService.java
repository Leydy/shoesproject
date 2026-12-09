package pe.shoesproject.store.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.application.mapper.CatalogMapper;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.entities.BaleGrade;
import pe.shoesproject.catalog.domain.entities.Category;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.catalog.domain.repositories.CategoryRepository;
import pe.shoesproject.store.application.dto.StoreDtos.ChatResponse;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Asistente de la tienda basado en reglas: detecta la intención por palabras clave y responde con
 * datos reales del catálogo y de la configuración de la tienda. No usa servicios externos.
 */
@ApplicationScoped
public class ChatbotService {

    private static final List<String> DEFAULT_SUGGESTIONS = List.of(
            "¿Qué categorías tienen?", "Fardos más baratos", "¿Cómo reservo?", "Métodos de pago", "Envíos a provincia");

    private static final Pattern CODE = Pattern.compile("\\b(ped|res|con)-?\\s?(\\d{1,6})\\b");
    private static final Pattern MAX_PRICE = Pattern.compile("(menos de|hasta|maximo|max|bajo|por debajo de)\\s*s?/?\\.?\\s*(\\d{3,6})");
    private static final Pattern MIN_PRICE = Pattern.compile("(mas de|desde|minimo|sobre|encima de)\\s*s?/?\\.?\\s*(\\d{3,6})");

    /** Palabras sin valor para buscar productos. */
    private static final Set<String> STOPWORDS = Set.of(
            "hola", "buenas", "buenos", "dias", "tardes", "noches", "quiero", "quisiera", "busco", "buscando", "tienen",
            "tiene", "hay", "me", "un", "una", "unos", "unas", "el", "la", "los", "las", "de", "del", "en", "para", "por",
            "con", "que", "y", "o", "a", "al", "fardo", "fardos", "zapatilla", "zapatillas", "zapatos", "precio",
            "precios", "cuanto", "cuesta", "cuestan", "disponible", "disponibles", "stock", "ver", "mostrar", "muestrame",
            "algo", "algun", "alguno", "alguna", "favor", "porfa", "info", "informacion", "sobre", "es", "son", "mas",
            "menos", "hasta", "desde", "soles", "s", "calidad", "tipo", "tipos", "cual", "cuales", "como", "mi", "tu");

    @Inject
    BaleRepository baleRepository;

    @Inject
    CategoryRepository categoryRepository;

    @Inject
    CatalogMapper mapper;

    @Inject
    pe.shoesproject.platform.domain.services.CompanyService companyService;

    /** Datos de la tienda de la empresa actual. */
    StoreProfile profile() {
        return StoreProfile.of(companyService.current());
    }

    @Transactional
    public ChatResponse reply(String message) {
        String text = normalize(message);

        // 1) Seguimiento por código
        Matcher code = CODE.matcher(text);
        if (code.find()) {
            String c = code.group(1).toUpperCase() + "-" + String.format("%06d", Integer.parseInt(code.group(2)));
            return answer("Para ver el estado de **" + c + "** entra a *Seguimiento* e ingresa el código junto con tu "
                            + "DNI/RUC (o tu correo, si es una consulta). Así protegemos tus datos.",
                    List.of(), List.of("¿Cómo reservo?", "Métodos de pago"), "/seguimiento?code=" + c);
        }
        if (has(text, "gracias", "genial", "perfecto", "excelente")) {
            return answer("¡Con gusto! Si necesitas algo más, aquí estoy. 👟", List.of(), DEFAULT_SUGGESTIONS, null);
        }
        if (has(text, "asesor", "humano", "persona", "whatsapp", "llamar", "hablar con", "vendedor", "telefono", "celular")) {
            return answer("Te atiende un asesor por WhatsApp: " + profile().phone() + ". También puedes dejarnos una "
                            + "consulta y te respondemos a tu correo.",
                    List.of(), List.of("Dejar una consulta", "Horario de atención"), "https://wa.me/" + profile().whatsapp());
        }
        if (has(text, "envio", "envios", "delivery", "agencia", "provincia", "despacho", "enviar", "mandan", "llega")) {
            return answer("🚚 " + profile().shipping(), List.of(), List.of("Métodos de pago", "¿Cómo compro?"), null);
        }
        if (has(text, "pago", "pagar", "yape", "plin", "transferencia", "tarjeta", "efectivo", "deposito", "cuenta")) {
            return answer("💳 Aceptamos: " + String.join(", ", profile().paymentMethods())
                            + ". Tu pedido web queda PENDIENTE hasta confirmar el pago.",
                    List.of(), List.of("¿Cómo compro?", "Envíos a provincia"), null);
        }
        if (has(text, "horario", "hora", "abren", "atienden", "cierran", "direccion", "ubicacion", "donde estan",
                "donde queda", "local", "tienda fisica")) {
            return answer("📍 " + profile().address() + "\n🕘 " + profile().hours(), List.of(),
                    List.of("Métodos de pago", "Hablar con un asesor"), null);
        }
        if (has(text, "reserva", "reservar", "apartar", "separar", "guardar")) {
            return answer("⏳ Puedes reservar un fardo desde su ficha (botón *Reservar*). Lo apartamos "
                            + profile().reservationHours() + " horas sin costo; si en ese plazo no lo concretas, vuelve "
                            + "a estar disponible. Recibirás un código RES- para seguir tu reserva.",
                    List.of(), List.of("Fardos más baratos", "¿Cómo compro?"), "/");
        }
        if (has(text, "estado", "seguimiento", "rastrear", "rastreo", "donde esta mi", "mi pedido", "mi reserva", "mi consulta")) {
            return answer("🔎 Entra a *Seguimiento* e ingresa tu código (PED-, RES- o CON-) y tu DNI/RUC "
                            + "(o tu correo, si es una consulta). Si me escribes el código, te llevo directo.",
                    List.of(), List.of("¿Cómo compro?", "Hablar con un asesor"), "/seguimiento");
        }
        if (has(text, "como compro", "comprar", "carrito", "hacer pedido", "hacer un pedido", "pedido", "ordenar")) {
            return answer("🛒 Agrega los fardos al carrito, completa tus datos (DNI o RUC y teléfono) y confirma. "
                            + "Te damos un código PED- y te contactamos para el pago y el envío.",
                    List.of(), List.of("Métodos de pago", "Envíos a provincia"), "/carrito");
        }

        List<Bale> all = baleRepository.list("active = true and stock > 0");
        // Precio de la tienda: el más caro del detalle de las listas de precios vigentes
        Map<Long, BigDecimal[]> prices = priceLists.storePrices(all);
        java.util.function.Function<Bale, BigDecimal> price = b -> prices.containsKey(b.getId()) ? prices.get(b.getId())[0] : b.getPrice();
        List<Category> categories = categoryRepository.list("active", true);

        if (has(text, "categoria", "categorias", "que venden", "que tienen", "catalogo", "tipos de fardo")) {
            String list = categories.stream()
                    .map(c -> "• " + c.getName() + " (" + all.stream().filter(b -> b.getCategory().getId().equals(c.getId())).count() + ")")
                    .collect(Collectors.joining("\n"));
            return answer("Estas son nuestras categorías (fardos disponibles):\n" + list, List.of(),
                    categories.stream().limit(4).map(c -> "Fardos " + c.getName().toLowerCase()).toList(), null);
        }
        if (has(text, "diferencia", "que significa", "que es primera", "que es segunda", "que es mixto")
                || (has(text, "calidad", "calidades") && !hasGrade(text))) {
            return answer("Calidades de fardo:\n• PRIMERA: zapatillas seleccionadas, sin uso o casi nuevas.\n"
                            + "• SEGUNDA: uso leve, buen estado; mejor precio.\n• MIXTO: surtido de ambas, el más económico.",
                    List.of(), List.of("Fardos de primera", "Fardos de segunda", "Fardos mixto"), null);
        }
        if (has(text, "hola", "buenas", "buenos dias", "buenas tardes", "hey", "ayuda", "menu", "opciones")
                && searchTerms(text).isEmpty()) {
            return answer("¡Hola! 👋 Soy el asistente de " + profile().name() + ". Puedo ayudarte a encontrar fardos, "
                    + "ver precios y stock, y explicarte cómo comprar, reservar, pagar o recibir tu pedido.",
                    List.of(), DEFAULT_SUGGESTIONS, null);
        }

        // 2) Búsqueda de productos con filtros
        Stream<Bale> s = all.stream();
        String filters = "";
        Set<String> wordStems = Arrays.stream(text.split("[^a-z0-9]+")).map(ChatbotService::stem).collect(Collectors.toSet());
        for (Category c : categories) {
            if (wordStems.contains(stem(normalize(c.getName())))) {
                s = s.filter(b -> b.getCategory().getId().equals(c.getId()));
                filters += " de la categoría " + c.getName();
            }
        }
        for (BaleGrade g : BaleGrade.values()) {
            if (text.contains(normalize(g.name()))) {
                s = s.filter(b -> b.getGrade() == g);
                filters += " de " + g.name().toLowerCase();
            }
        }
        Matcher max = MAX_PRICE.matcher(text);
        if (max.find()) {
            BigDecimal limit = new BigDecimal(max.group(2));
            s = s.filter(b -> price.apply(b).compareTo(limit) <= 0);
            filters += " hasta S/ " + limit;
        }
        Matcher min = MIN_PRICE.matcher(text);
        if (min.find()) {
            BigDecimal limit = new BigDecimal(min.group(2));
            s = s.filter(b -> price.apply(b).compareTo(limit) >= 0);
            filters += " desde S/ " + limit;
        }
        List<String> terms = searchTerms(text).stream()
                .filter(t -> categories.stream().noneMatch(c -> stem(normalize(c.getName())).equals(stem(t))))
                .filter(t -> Arrays.stream(BaleGrade.values()).noneMatch(g -> normalize(g.name()).equals(t)))
                .filter(t -> !t.matches("\\d+|barato|baratos|economico|economicos|caro|caros|mejor|mejores|ofertas?|primera|segunda|mixto"))
                .toList();
        if (!terms.isEmpty()) {
            s = s.filter(b -> {
                String hay = normalize(b.getName() + " " + Objects.toString(b.getDescription(), "") + " "
                        + Objects.toString(b.getOrigin(), "") + " " + b.getCode());
                return terms.stream().anyMatch(hay::contains);
            });
            filters += " con «" + String.join(" ", terms) + "»";
        }

        Comparator<Bale> order = Comparator.comparing(Bale::getName);
        String intro;
        if (has(text, "barato", "baratos", "economico", "economicos", "menor precio", "oferta", "ofertas", "promocion")) {
            order = Comparator.comparing(price);
            intro = "Los más económicos";
        } else if (has(text, "caro", "caros", "mejor", "mejores", "premium", "top")) {
            order = Comparator.comparing(price).reversed();
            intro = "Los de mayor valor";
        } else {
            intro = "Encontré estos fardos";
        }

        List<Bale> found = s.sorted(order).toList();
        if (found.isEmpty()) {
            boolean searched = !filters.isBlank();
            return answer(searched
                            ? "No tengo fardos disponibles" + filters + " en este momento. Prueba con otra búsqueda o "
                            + "déjanos una consulta y te avisamos cuando llegue."
                            : "No estoy seguro de haber entendido. Puedo ayudarte con productos, precios, stock, "
                            + "reservas, pagos, envíos y seguimiento de pedidos.",
                    List.of(), searched ? List.of("¿Qué categorías tienen?", "Dejar una consulta") : DEFAULT_SUGGESTIONS,
                    null);
        }
        List<Bale> top = found.stream().limit(4).toList();
        String reply = intro + filters + ": " + found.size() + (found.size() == 1 ? " disponible." : " disponibles.")
                + (found.size() > top.size() ? " Te muestro " + top.size() + "; mira el resto en el catálogo." : "");
        return answer(reply, top, List.of("¿Cómo reservo?", "¿Cómo compro?", "Envíos a provincia"), null);
    }

    // ---------------------------------------------------------------- helpers

    @Inject
    pe.shoesproject.pricing.domain.services.PriceListService priceLists;

    private ChatResponse answer(String reply, List<Bale> bales, List<String> suggestions, String link) {
        Map<Long, BigDecimal[]> prices = priceLists.storePrices(bales);
        return new ChatResponse(reply, bales.stream().map(b -> {
            BigDecimal[] r = prices.get(b.getId());
            var dto = mapper.toDto(b);
            return r == null ? dto : dto.withStorePrices(r[0], r[1]);
        }).toList(), suggestions, link);
    }

    private static boolean has(String text, String... keys) {
        for (String k : keys) {
            if (Pattern.compile("\\b" + Pattern.quote(k) + "\\b").matcher(text).find()) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasGrade(String text) {
        return has(text, "primera", "segunda", "mixto");
    }

    private static List<String> searchTerms(String text) {
        return Arrays.stream(text.split("[^a-z0-9]+"))
                .filter(w -> w.length() > 2 && !STOPWORDS.contains(w))
                .distinct()
                .toList();
    }

    /** Raíz simple: quita plural y género (deportivas / deportivos / deportiva → deportiv). */
    private static String stem(String w) {
        String s = w.endsWith("s") ? w.substring(0, w.length() - 1) : w;
        return s.length() > 4 && (s.endsWith("a") || s.endsWith("o") || s.endsWith("e")) ? s.substring(0, s.length() - 1) : s;
    }

    static String normalize(String s) {
        String n = Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return n.toLowerCase(Locale.ROOT).replaceAll("[¿?¡!.,;:]", " ").replaceAll("\\s+", " ").trim();
    }
}

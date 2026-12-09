package pe.shoesproject.store.domain.services;

import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.catalog.application.mapper.CatalogMapper;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.entities.Category;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.pricing.domain.services.PriceListService;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.store.application.dto.SalesChatDtos.*;
import pe.shoesproject.store.application.dto.StoreDtos.ChatResponse;
import pe.shoesproject.store.application.dto.StoreDtos.CustomerInfo;
import pe.shoesproject.store.application.dto.StoreDtos.ReservationResponse;
import pe.shoesproject.store.domain.entities.ChatSession;
import pe.shoesproject.store.domain.repositories.ChatSessionRepository;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static pe.shoesproject.store.application.dto.SalesChatDtos.*;
import static pe.shoesproject.store.application.dto.StoreDtos.MAX_RESERVATION_QTY;

/**
 * Chatbot de ventas por reglas (máquina de estados, sin IA): guía al cliente desde el catálogo hasta registrar
 * una reserva. Cada paso tiene su método {@code on…}; el estado y el pedido en curso viven en {@link ChatSession}.
 */
@ApplicationScoped
public class SalesChatService {

    enum State { MENU, CATALOGO, BUSCAR, CANTIDAD, SEGUIR, PEDIDO, EDITAR, NOMBRE, DOCUMENTO, CELULAR, RESUMEN, FIN }

    static final int PAGE_SIZE = 4;
    static final int MAX_LINES = 10;

    private static final Set<String> MENU_WORDS = Set.of("menu", "inicio", "menu principal", "volver al menu",
            "volver al inicio", "hola", "buenas", "buenos dias", "buenas tardes", "buenas noches");
    private static final Set<String> CANCEL_WORDS = Set.of("cancelar", "cancelar pedido", "descartar",
            "descartar pedido", "anular pedido");
    private static final Set<String> CART_WORDS = Set.of("pedido", "ver pedido", "ver mi pedido", "mi pedido",
            "carrito", "ver carrito", "editar pedido");
    private static final Set<String> BROWSE_WORDS = Set.of("productos", "ver productos", "catalogo", "ver catalogo",
            "ver todos", "todos");
    private static final Set<String> SEARCH_WORDS = Set.of("buscar", "buscar producto", "buscar un producto");
    private static final Set<String> YES = Set.of("si", "confirmar", "confirmo", "confirmar reserva", "ok", "dale",
            "listo", "reservar");
    private static final Set<String> STOP_WORDS = Set.of("de", "del", "la", "el", "los", "las", "un", "una", "para",
            "con", "y", "quiero", "busco", "fardo", "fardos", "me", "por", "favor");

    @Inject
    ChatSessionRepository sessions;

    @Inject
    BaleRepository bales;

    @Inject
    CatalogMapper mapper;

    @Inject
    PriceListService priceLists;

    @Inject
    StoreService store;

    @Inject
    ChatbotService faq;

    // ================================================================ entrada

    @Transactional
    public ChatTurn handle(String sessionId, String message) {
        boolean isNew = sessionId == null || sessionId.isBlank();
        ChatSession s = isNew ? null : sessions.findOwn(sessionId.trim()).orElse(null);
        if (s == null) {
            s = new ChatSession();
            s.setId(UUID.randomUUID().toString());
            s.setState(State.MENU.name());
            sessions.persist(s);
            return menu(s, "¡Hola! 👋 Soy el asistente de ventas de " + storeName()
                    + ". Te ayudo a elegir tus fardos y a reservarlos sin costo.");
        }
        s.setUpdatedAt(java.time.LocalDateTime.now());
        String raw = message == null ? "" : message.trim();
        if (raw.isEmpty()) {
            return prompt(s, null);
        }
        String t = norm(raw);
        ChatTurn global = global(s, raw, t);
        if (global != null) {
            return global;
        }
        return switch (state(s)) {
            case MENU, FIN -> onMenu(s, raw, t);
            case CATALOGO -> onCatalog(s, raw, t);
            case BUSCAR -> onSearch(s, raw, t);
            case CANTIDAD -> onQuantity(s, t);
            case SEGUIR -> onContinue(s, t);
            case PEDIDO -> onCart(s, t);
            case EDITAR -> onEditQuantity(s, t);
            case NOMBRE -> onName(s, raw);
            case DOCUMENTO -> onDocument(s, t);
            case CELULAR -> onPhone(s, t);
            case RESUMEN -> onSummary(s, t);
        };
    }

    /** Órdenes que valen en cualquier paso: menú, cancelar, ver pedido, ver productos, buscar y elegir. */
    private ChatTurn global(ChatSession s, String raw, String t) {
        if (MENU_WORDS.contains(t)) {
            return menu(s, "¡Listo! Volvimos al inicio.");
        }
        if (CANCEL_WORDS.contains(t)) {
            boolean had = !s.cartMap().isEmpty();
            s.cartMap(Map.of());
            s.setPendingBaleId(null);
            return menu(s, had ? "Listo, descarté tu pedido en curso. 🗑️" : "No tenías un pedido en curso. 😊");
        }
        if (CART_WORDS.contains(t)) {
            return showCart(s, null);
        }
        if (BROWSE_WORDS.contains(t)) {
            return browse(s, null, null, null);
        }
        if (SEARCH_WORDS.contains(t)) {
            go(s, State.BUSCAR);
            return prompt(s, null);
        }
        if (t.startsWith("elegir:")) {
            return choose(s, parseId(t));
        }
        if (wantsCheckout(t) && !s.cartMap().isEmpty()
                && EnumSet.of(State.MENU, State.FIN, State.CATALOGO, State.BUSCAR, State.SEGUIR, State.PEDIDO).contains(state(s))) {
            return checkout(s);
        }
        if (t.startsWith("cat:")) {
            Long cat = parseId(t);
            return browse(s, cat, null, null);
        }
        return null;
    }

    // ================================================================ un método por paso

    ChatTurn onMenu(ChatSession s, String raw, String t) {
        switch (t) {
            case "1": return browse(s, null, null, null);
            case "2": go(s, State.BUSCAR); return prompt(s, null);
            case "3": return showCart(s, null);
            default: break;
        }
        // Texto libre: primero las preguntas frecuentes (envíos, pagos…), luego como búsqueda de productos
        ChatResponse f = faq.reply(raw);
        if (f.bales() != null && !f.bales().isEmpty()) {
            go(s, State.MENU);
            return turn(s, PRODUCTS, f.reply() + "\nToca «Elegir» en el que te guste para reservarlo.",
                    menuOptions(s), f.bales(), null);
        }
        boolean understood = !f.reply().startsWith("No estoy seguro") && !f.reply().startsWith("No tengo fardos");
        if (understood) {
            go(s, State.MENU);
            return turn(s, TEXT, f.reply() + "\n\n¿Qué te gustaría hacer ahora?", menuOptions(s), null, null);
        }
        List<Bale> found = available(null, raw);
        if (!found.isEmpty()) {
            return browse(s, null, raw, null);
        }
        return retry(s);
    }

    ChatTurn onCatalog(ChatSession s, String raw, String t) {
        if (Set.of("mas", "ver mas", "siguiente", "mas productos").contains(t)) {
            return browse(s, s.getCategoryId(), s.getSearchText(), s.getPage() + 1);
        }
        if (Set.of("anterior", "atras").contains(t)) {
            return browse(s, s.getCategoryId(), s.getSearchText(), Math.max(0, s.getPage() - 1));
        }
        Integer n = number(t);
        if (n != null) {
            List<Bale> page = page(s);
            if (n >= 1 && n <= page.size()) {
                return choose(s, page.get(n - 1).getId());
            }
            return retry(s, "Elige un número del 1 al " + page.size() + " o toca «Elegir» en el producto.");
        }
        return search(s, raw);
    }

    ChatTurn onSearch(ChatSession s, String raw, String t) {
        if (t.length() < 2) {
            return retry(s, "Escribe al menos 2 letras, por ejemplo: basket, primera o Nike.");
        }
        return search(s, raw);
    }

    ChatTurn onQuantity(ChatSession s, String t) {
        Bale b = pendingBale(s);
        if (b == null) {
            return browse(s, s.getCategoryId(), s.getSearchText(), s.getPage(), "Ese producto ya no está disponible. 😕 Mira estos:");
        }
        if (Set.of("otro", "elegir otro", "volver").contains(t)) {
            return browse(s, s.getCategoryId(), s.getSearchText(), s.getPage());
        }
        int max = maxToAdd(s, b);
        Integer qty = number(t);
        if (qty == null || qty < 1) {
            return retry(s, "Indícame la cantidad con un número del 1 al " + max + ".");
        }
        if (qty > b.getStock() - inCart(s, b)) {
            return retry(s, "Solo tenemos " + (b.getStock() - inCart(s, b)) + " disponibles de " + b.getName()
                    + ". ¿Cuántas quieres?");
        }
        if (qty > max) {
            return retry(s, "Puedes reservar hasta " + MAX_RESERVATION_QTY + " unidades por producto. ¿Cuántas quieres?");
        }
        Map<Long, Integer> cart = s.cartMap();
        cart.merge(b.getId(), qty, Integer::sum);
        s.cartMap(cart);
        s.setPendingBaleId(null);
        go(s, State.SEGUIR);
        return prompt(s, "¡Listo! Agregué " + qty + " × " + b.getName() + " a tu pedido. ✅");
    }

    ChatTurn onContinue(ChatSession s, String t) {
        if (Set.of("otro", "agregar otro", "agregar otro producto", "agregar", "seguir comprando").contains(t)) {
            return browse(s, s.getCategoryId(), s.getSearchText(), s.getPage());
        }
        if (Set.of("continuar", "no", "continuar con la reserva", "reservar", "seguir").contains(t)) {
            return checkout(s);
        }
        return retry(s);
    }

    ChatTurn onCart(ChatSession s, String t) {
        if (t.startsWith("quitar:")) {
            Long id = parseId(t);
            Map<Long, Integer> cart = s.cartMap();
            if (id != null && cart.remove(id) != null) {
                s.cartMap(cart);
                return showCart(s, "Listo, lo quité de tu pedido.");
            }
            return retry(s);
        }
        if (t.startsWith("cambiar:")) {
            Long id = parseId(t);
            if (id != null && s.cartMap().containsKey(id)) {
                s.setPendingBaleId(id);
                go(s, State.EDITAR);
                return prompt(s, null);
            }
            return retry(s);
        }
        if (t.startsWith("mas:") || t.startsWith("menos:")) {
            Long id = parseId(t);
            Map<Long, Integer> cart = s.cartMap();
            if (id == null || !cart.containsKey(id)) {
                return retry(s);
            }
            int next = cart.get(id) + (t.startsWith("mas:") ? 1 : -1);
            return setQuantity(s, id, next);
        }
        if (Set.of("otro", "agregar otro", "agregar otro producto", "agregar").contains(t)) {
            return browse(s, s.getCategoryId(), s.getSearchText(), s.getPage());
        }
        if (Set.of("continuar", "continuar con la reserva", "reservar").contains(t)) {
            return checkout(s);
        }
        return retry(s);
    }

    ChatTurn onEditQuantity(ChatSession s, String t) {
        Integer qty = number(t);
        if (s.getPendingBaleId() == null || !s.cartMap().containsKey(s.getPendingBaleId())) {
            return showCart(s, null);
        }
        if (qty == null || qty < 0) {
            return retry(s, "Escribe la nueva cantidad con un número (0 para quitarlo).");
        }
        return setQuantity(s, s.getPendingBaleId(), qty);
    }

    ChatTurn onName(ChatSession s, String raw) {
        String name = raw.replaceAll("\\s+", " ").trim();
        if (!name.matches("[\\p{L}][\\p{L} .'-]{2,149}") || name.replaceAll("[^\\p{L}]", "").length() < 3) {
            return retry(s, "Escribe tu nombre completo, solo con letras (por ejemplo: María Quispe).");
        }
        s.setCustomerName(capitalize(name));
        go(s, State.DOCUMENTO);
        return prompt(s, "Gracias, " + s.getCustomerName().split(" ")[0] + ". 🙌");
    }

    ChatTurn onDocument(ChatSession s, String t) {
        String doc = t.replaceAll("[\\s.-]", "");
        if (!doc.matches("\\d{8}|\\d{11}")) {
            return retry(s, "Tu DNI tiene 8 dígitos y el RUC 11. ¿Me lo escribes de nuevo?");
        }
        if (store.activeReservations(doc) >= StoreService.MAX_ACTIVE_RESERVATIONS) {
            return retry(s, "Ese documento ya tiene " + StoreService.MAX_ACTIVE_RESERVATIONS
                    + " reservas activas. 🙏 Concrétalas o espera a que venzan, o usa otro documento.");
        }
        s.setDocumentNumber(doc);
        go(s, State.CELULAR);
        return prompt(s, null);
    }

    ChatTurn onPhone(ChatSession s, String t) {
        String phone = t.replaceAll("[\\s()-]", "").replaceFirst("^\\+?51(?=9\\d{8}$)", "");
        if (!phone.matches("9\\d{8}")) {
            return retry(s, "El celular debe tener 9 dígitos y empezar con 9 (por ejemplo: 987654321).");
        }
        s.setPhone(phone);
        go(s, State.RESUMEN);
        return prompt(s, null);
    }

    ChatTurn onSummary(ChatSession s, String t) {
        if (Set.of("datos", "cambiar datos", "cambiar mis datos").contains(t)) {
            go(s, State.NOMBRE);
            return prompt(s, null);
        }
        if (!YES.contains(t) && !t.matches("(si|confirmar|confirmo|reservar)\\b.*")) {
            return retry(s);
        }
        try {
            ReservationResponse r = store.reserveCart(
                    new CustomerInfo(s.getCustomerName(), s.getDocumentNumber(), s.getPhone(), null, null),
                    s.cartMap(), "Reserva desde el chat");
            s.cartMap(Map.of());
            s.setPendingBaleId(null);
            s.setLastReservationCode(r.code());
            go(s, State.FIN);
            return turn(s, CONFIRMATION, "¡Gracias por tu reserva, " + s.getCustomerName().split(" ")[0] + "! 🎉\n"
                            + "Tu número es **" + r.code() + "**. Te apartamos los productos por "
                            + store.profile().reservationHours() + " horas y te escribiremos al " + s.getPhone()
                            + " para coordinar el pago y la entrega.",
                    List.of(opt("🛍️ Seguir viendo productos", "productos"), opt("🏠 Menú", "menu")), null, r);
        } catch (BusinessException | NotFoundException e) {
            go(s, State.PEDIDO);
            return showCart(s, "Uy, no pude registrar la reserva: " + e.getMessage() + ". Revisa tu pedido, por favor.");
        }
    }

    // ================================================================ acciones

    private ChatTurn browse(ChatSession s, Long categoryId, String search, Integer page) {
        return browse(s, categoryId, search, page, null);
    }

    private ChatTurn browse(ChatSession s, Long categoryId, String search, Integer page, String intro) {
        s.setCategoryId(categoryId);
        s.setSearchText(search);
        s.setPage(page == null ? 0 : page);
        go(s, State.CATALOGO);
        return prompt(s, intro);
    }

    private ChatTurn search(ChatSession s, String raw) {
        String q = raw.length() > 100 ? raw.substring(0, 100) : raw;
        if (available(null, q).isEmpty()) {
            go(s, State.BUSCAR);
            return turn(s, TEXT, "No encontré productos con «" + q + "». 🔎 Prueba con otra palabra (basket, "
                            + "primera, Nike…) o mira todo el catálogo.",
                    List.of(opt("🛍️ Ver todos", "productos"), opt("🏠 Menú", "menu")), null, null);
        }
        return browse(s, null, q, 0);
    }

    private ChatTurn choose(ChatSession s, Long baleId) {
        Bale b = baleId == null ? null : bales.findByIdOptional(baleId)
                .filter(x -> Boolean.TRUE.equals(x.getActive())).orElse(null);
        if (b == null || b.getStock() <= 0) {
            return browse(s, s.getCategoryId(), s.getSearchText(), s.getPage(),
                    "Ese producto ya no está disponible. 😕 Mira estos:");
        }
        if (!s.cartMap().containsKey(b.getId()) && s.cartMap().size() >= MAX_LINES) {
            go(s, State.SEGUIR);
            return prompt(s, "Tu pedido ya tiene " + MAX_LINES + " productos distintos, el máximo por reserva.");
        }
        if (maxToAdd(s, b) <= 0) {
            go(s, State.SEGUIR);
            return prompt(s, "Ya tienes en tu pedido todas las unidades que se pueden reservar de " + b.getName() + ".");
        }
        s.setPendingBaleId(b.getId());
        go(s, State.CANTIDAD);
        return prompt(s, null);
    }

    private ChatTurn setQuantity(ChatSession s, Long baleId, int qty) {
        Map<Long, Integer> cart = s.cartMap();
        Bale b = bales.findById(baleId);
        if (qty <= 0) {
            cart.remove(baleId);
            s.cartMap(cart);
            s.setPendingBaleId(null);
            return showCart(s, "Listo, quité " + b.getName() + " de tu pedido.");
        }
        int max = Math.min(MAX_RESERVATION_QTY, b.getStock());
        if (qty > max) {
            return retry(s, b.getStock() < MAX_RESERVATION_QTY
                    ? "Solo tenemos " + b.getStock() + " disponibles de " + b.getName() + "."
                    : "Puedes reservar hasta " + MAX_RESERVATION_QTY + " unidades por producto.");
        }
        cart.put(baleId, qty);
        s.cartMap(cart);
        s.setPendingBaleId(null);
        return showCart(s, "Listo, ahora tienes " + qty + " × " + b.getName() + ".");
    }

    private ChatTurn showCart(ChatSession s, String intro) {
        go(s, State.PEDIDO);
        return prompt(s, intro);
    }

    /** Pasa a pedir los datos; antes revisa que lo del pedido siga disponible. */
    private ChatTurn checkout(ChatSession s) {
        if (s.cartMap().isEmpty()) {
            return browse(s, null, null, null, "Tu pedido está vacío. Elige algo primero 👇");
        }
        Map<Long, Integer> cart = s.cartMap();
        List<String> changes = new ArrayList<>();
        for (Bale b : bales.list("id in ?1", cart.keySet())) {
            int qty = cart.get(b.getId());
            int stock = Boolean.TRUE.equals(b.getActive()) ? b.getStock() : 0;
            if (stock <= 0) {
                cart.remove(b.getId());
                changes.add(b.getName() + " se agotó y lo quité");
            } else if (stock < qty) {
                cart.put(b.getId(), stock);
                changes.add("de " + b.getName() + " solo quedan " + stock);
            }
        }
        s.cartMap(cart);
        if (!changes.isEmpty()) {
            return showCart(s, "Ojo: " + String.join("; ", changes) + ". Revisa tu pedido.");
        }
        // Los datos se piden en cada reserva; los de la vez anterior se ofrecen como botón
        go(s, State.NOMBRE);
        return prompt(s, "¡Perfecto! Ahora necesito unos datos para registrar tu reserva. 📝");
    }

    // ================================================================ preguntas de cada paso

    /** Repite la pregunta del paso actual (con un texto antes, si se da). */
    private ChatTurn prompt(ChatSession s, String intro) {
        String pre = intro == null ? "" : intro + "\n";
        return switch (state(s)) {
            case MENU, FIN -> menu(s, intro);
            case CATALOGO -> catalog(s, intro);
            case BUSCAR -> turn(s, TEXT, pre + "¿Qué buscas? Escribe el nombre, la marca o la categoría "
                    + "(por ejemplo: basket, Nike, primera). 🔎", List.of(opt("🛍️ Ver todos", "productos"),
                    opt("🏠 Menú", "menu")), null, null);
            case CANTIDAD -> {
                Bale b = pendingBale(s);
                if (b == null) {
                    yield browse(s, null, null, null, "Ese producto ya no está disponible. 😕");
                }
                int max = maxToAdd(s, b);
                List<ChatOption> options = new ArrayList<>();
                for (int i = 1; i <= max; i++) {
                    options.add(opt(String.valueOf(i), String.valueOf(i)));
                }
                options.add(opt("↩️ Elegir otro", "otro"));
                yield turn(s, PRODUCTS, pre + "¿Cuántas unidades de **" + b.getName() + "** quieres? Hay "
                        + b.getStock() + " disponible" + (b.getStock() == 1 ? "" : "s") + ".", options,
                        List.of(dto(b)), null);
            }
            case SEGUIR -> turn(s, CART, pre + "¿Agregas otro producto o seguimos con la reserva?",
                    List.of(opt("➕ Agregar otro producto", "otro"), opt("✅ Continuar con la reserva", "continuar"),
                            opt("🧾 Ver mi pedido", "pedido")), null, null);
            case PEDIDO -> {
                if (s.cartMap().isEmpty()) {
                    yield turn(s, TEXT, pre + "Tu pedido está vacío por ahora. ¿Vemos productos? 🛍️",
                            List.of(opt("🛍️ Ver productos", "productos"), opt("🔎 Buscar", "buscar"),
                                    opt("🏠 Menú", "menu")), null, null);
                }
                yield turn(s, CART, pre + "Este es tu pedido. Puedes cambiar cantidades o quitar productos.",
                        List.of(opt("✅ Continuar con la reserva", "continuar"), opt("➕ Agregar otro", "otro"),
                                opt("🗑️ Cancelar pedido", "cancelar")), null, null);
            }
            case EDITAR -> {
                Bale b = bales.findById(s.getPendingBaleId());
                int max = Math.min(MAX_RESERVATION_QTY, b.getStock());
                List<ChatOption> options = new ArrayList<>();
                for (int i = 1; i <= max; i++) {
                    options.add(opt(String.valueOf(i), String.valueOf(i)));
                }
                options.add(opt("🗑️ Quitar", "0"));
                yield turn(s, TEXT, pre + "¿Cuántas unidades de **" + b.getName() + "** quieres ahora? (0 para quitarlo)",
                        options, null, null);
            }
            case NOMBRE -> turn(s, TEXT, pre + "¿A nombre de quién hacemos la reserva? Escribe tu nombre completo.",
                    withPrevious(s.getCustomerName()), null, null);
            case DOCUMENTO -> turn(s, TEXT, pre + "Ahora tu DNI (8 dígitos) o RUC (11 dígitos).",
                    withPrevious(s.getDocumentNumber()), null, null);
            case CELULAR -> turn(s, TEXT, pre + "¿A qué celular te escribimos? 📱 (9 dígitos)",
                    withPrevious(s.getPhone()), null, null);
            case RESUMEN -> turn(s, SUMMARY, pre + "Revisa tu reserva. Si todo está bien, confírmala. 👇",
                    List.of(opt("✅ Confirmar reserva", "confirmar"), opt("✏️ Editar pedido", "pedido"),
                            opt("👤 Cambiar mis datos", "datos"), opt("🗑️ Cancelar", "cancelar")), null, null);
        };
    }

    private ChatTurn menu(ChatSession s, String intro) {
        boolean afterReservation = state(s) == State.FIN && intro == null;
        String text = afterReservation
                ? "Tu última reserva es **" + s.getLastReservationCode() + "**. ¿Te ayudo con algo más?"
                : (intro == null ? "" : intro + "\n") + "¿Qué te gustaría hacer?";
        if (!afterReservation) {
            go(s, State.MENU);
        }
        return turn(s, TEXT, text, menuOptions(s), null, null);
    }

    private ChatTurn catalog(ChatSession s, String intro) {
        List<Bale> all = available(s.getCategoryId(), s.getSearchText());
        int pages = Math.max(1, (all.size() + PAGE_SIZE - 1) / PAGE_SIZE);
        if (s.getPage() >= pages) {
            s.setPage(0);
        }
        List<Bale> page = page(all, s.getPage());
        String scope = s.getSearchText() != null ? " para «" + s.getSearchText() + "»"
                : s.getCategoryId() != null ? " en " + categoryName(s.getCategoryId()) : "";
        String text = (intro == null ? "" : intro + "\n");
        if (all.isEmpty()) {
            text += "Por ahora no tengo productos disponibles" + scope + ". 😕";
        } else {
            int from = s.getPage() * PAGE_SIZE + 1;
            text += "Tengo " + all.size() + " producto" + (all.size() == 1 ? "" : "s") + scope + ". Te muestro del "
                    + from + " al " + (from + page.size() - 1) + "; toca «Elegir» en el que quieras.";
        }
        List<ChatOption> options = new ArrayList<>();
        if (s.getPage() + 1 < pages) {
            options.add(opt("➡️ Ver más", "mas"));
        }
        if (s.getPage() > 0) {
            options.add(opt("⬅️ Anteriores", "anterior"));
        }
        if (s.getCategoryId() == null && s.getSearchText() == null) {
            categories().forEach(c -> options.add(opt(c.getName(), "cat:" + c.getId())));
        } else {
            options.add(opt("🛍️ Ver todos", "productos"));
        }
        options.add(opt("🔎 Buscar", "buscar"));
        if (!s.cartMap().isEmpty()) {
            options.add(opt("🧾 Mi pedido (" + units(s) + ")", "pedido"));
        }
        options.add(opt("🏠 Menú", "menu"));
        return turn(s, PRODUCTS, text, options, page.stream().map(this::dto).toList(), null);
    }

    private ChatTurn retry(ChatSession s) {
        return retry(s, null);
    }

    /** Entrada que no corresponde: se repite la pregunta con amabilidad y las opciones válidas. */
    private ChatTurn retry(ChatSession s, String hint) {
        return prompt(s, hint != null ? hint : "Perdona, no te entendí. 🙈 Elige una de las opciones:");
    }

    private List<ChatOption> menuOptions(ChatSession s) {
        int n = units(s);
        return List.of(opt("🛍️ Ver productos", "productos"), opt("🔎 Buscar un producto", "buscar"),
                opt(n > 0 ? "🧾 Ver mi pedido (" + n + ")" : "🧾 Ver mi pedido", "pedido"));
    }

    private static List<ChatOption> withPrevious(String value) {
        List<ChatOption> out = new ArrayList<>();
        if (value != null) {
            out.add(opt("↩️ Usar " + value, value));
        }
        out.add(opt("🗑️ Cancelar", "cancelar"));
        return out;
    }

    // ================================================================ armado de la respuesta

    private ChatTurn turn(ChatSession s, String type, String text, List<ChatOption> options,
                         List<BaleResponseDto> products, ReservationResponse reservation) {
        State st = state(s);
        String input = switch (st) {
            case CANTIDAD, EDITAR, DOCUMENTO -> "NUMBER";
            case CELULAR -> "TEL";
            default -> "TEXT";
        };
        ChatCustomer customer = s.getCustomerName() == null ? null
                : new ChatCustomer(s.getCustomerName(), s.getDocumentNumber(), s.getPhone());
        return new ChatTurn(s.getId(), st.name(), type, text, options, products == null ? List.of() : products,
                cart(s), customer, reservation, input);
    }

    private Cart cart(ChatSession s) {
        Map<Long, Integer> map = s.cartMap();
        if (map.isEmpty()) {
            return new Cart(List.of(), 0, BigDecimal.ZERO);
        }
        Map<Long, Bale> byId = bales.list("id in ?1", map.keySet()).stream()
                .collect(Collectors.toMap(Bale::getId, Function.identity()));
        Map<Long, BigDecimal[]> prices = priceLists.storePrices(byId.values());
        List<CartLine> lines = new ArrayList<>();
        for (var e : map.entrySet()) {
            Bale b = byId.get(e.getKey());
            if (b == null) {
                continue;
            }
            BigDecimal price = prices.containsKey(b.getId()) ? prices.get(b.getId())[0] : b.getPrice();
            lines.add(new CartLine(b.getId(), b.getCode(), b.getName(), b.getImageUrl(), e.getValue(), b.getStock(),
                    price, price.multiply(BigDecimal.valueOf(e.getValue()))));
        }
        return new Cart(lines, lines.stream().mapToInt(CartLine::quantity).sum(),
                lines.stream().map(CartLine::total).reduce(BigDecimal.ZERO, BigDecimal::add));
    }

    private BaleResponseDto dto(Bale b) {
        BigDecimal[] p = priceLists.storePrices(List.of(b)).get(b.getId());
        BaleResponseDto d = mapper.toDto(b);
        return p == null ? d : d.withStorePrices(p[0], p[1]);
    }

    // ================================================================ catálogo

    /** Productos con stock, de una categoría o que coincidan con lo buscado (todas las palabras, si no alguna). */
    List<Bale> available(Long categoryId, String search) {
        Stream<Bale> all = bales.list("active = true and stock > 0", Sort.descending("id")).stream()
                .filter(b -> categoryId == null || (b.getCategory() != null && categoryId.equals(b.getCategory().getId())));
        if (search == null || search.isBlank()) {
            return all.toList();
        }
        List<String> words = Arrays.stream(norm(search).split(" "))
                .filter(w -> w.length() > 1 && !STOP_WORDS.contains(w)).toList();
        if (words.isEmpty()) {
            return List.of();
        }
        List<Bale> list = all.toList();
        Map<Bale, Long> hits = new LinkedHashMap<>();
        for (Bale b : list) {
            String hay = haystack(b);
            long n = words.stream().filter(w -> hay.contains(w) || hay.contains(singular(w))).count();
            if (n > 0) {
                hits.put(b, n);
            }
        }
        List<Bale> exact = hits.entrySet().stream().filter(e -> e.getValue() == words.size()).map(Map.Entry::getKey).toList();
        if (!exact.isEmpty()) {
            return exact;
        }
        return hits.entrySet().stream().sorted(Map.Entry.<Bale, Long>comparingByValue().reversed())
                .map(Map.Entry::getKey).toList();
    }

    private List<Bale> page(ChatSession s) {
        return page(available(s.getCategoryId(), s.getSearchText()), s.getPage());
    }

    private static List<Bale> page(List<Bale> all, int page) {
        int from = Math.min(page * PAGE_SIZE, all.size());
        return all.subList(from, Math.min(from + PAGE_SIZE, all.size()));
    }

    /** Categorías con productos disponibles, de la que más tiene a la que menos (máx. 6 botones). */
    private List<Category> categories() {
        return available(null, null).stream().map(Bale::getCategory).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(Function.identity(), LinkedHashMap::new, Collectors.counting()))
                .entrySet().stream().sorted(Map.Entry.<Category, Long>comparingByValue().reversed())
                .limit(6).map(Map.Entry::getKey).toList();
    }

    private String categoryName(Long id) {
        return available(id, null).stream().findFirst().map(b -> b.getCategory().getName()).orElse("esa categoría");
    }

    private static String haystack(Bale b) {
        return norm(String.join(" ", Stream.of(b.getCode(), b.getName(), b.getBrands(), b.getOrigin(), b.getColors(),
                b.getSizeRange(), b.getGender(), b.getGrade() != null ? b.getGrade().name() : null,
                b.getCategory() != null ? b.getCategory().getName() : null).filter(Objects::nonNull).toList()));
    }

    // ================================================================ utilidades

    private Bale pendingBale(ChatSession s) {
        if (s.getPendingBaleId() == null) {
            return null;
        }
        return bales.findByIdOptional(s.getPendingBaleId())
                .filter(b -> Boolean.TRUE.equals(b.getActive()) && b.getStock() > 0).orElse(null);
    }

    private static int inCart(ChatSession s, Bale b) {
        return s.cartMap().getOrDefault(b.getId(), 0);
    }

    /** Cuántas unidades más se pueden agregar: tope por reserva y stock, menos lo que ya está en el pedido. */
    private static int maxToAdd(ChatSession s, Bale b) {
        return Math.max(0, Math.min(MAX_RESERVATION_QTY, b.getStock()) - inCart(s, b));
    }

    private static int units(ChatSession s) {
        return s.cartMap().values().stream().mapToInt(Integer::intValue).sum();
    }

    private static State state(ChatSession s) {
        return State.valueOf(s.getState());
    }

    private static void go(ChatSession s, State state) {
        s.setState(state.name());
    }

    private String storeName() {
        String name = store.profile().name();
        return name == null || name.isBlank() ? "la tienda" : name;
    }

    private static ChatOption opt(String label, String value) {
        return new ChatOption(label, value);
    }

    /** «continuar», «continuar la reserva», «quiero reservar», «hacer la reserva»… */
    private static boolean wantsCheckout(String t) {
        return t.equals("continuar") || t.equals("reservar") || t.startsWith("continuar ")
                || t.matches(".*\\b(continuar con|continuar la|hacer la reserva|quiero reservar|reservar ya|finalizar|terminar)\\b.*");
    }

    private static Integer number(String t) {
        return t.matches("\\d{1,4}") ? Integer.valueOf(t) : null;
    }

    private static Long parseId(String t) {
        String id = t.substring(t.indexOf(':') + 1).trim();
        return id.matches("\\d{1,18}") ? Long.valueOf(id) : null;
    }

    private static String singular(String w) {
        return w.length() > 3 && w.endsWith("s") ? w.substring(0, w.length() - 1) : w;
    }

    private static String capitalize(String name) {
        return Arrays.stream(name.toLowerCase(Locale.ROOT).split(" "))
                .map(w -> w.isEmpty() ? w : Character.toUpperCase(w.charAt(0)) + w.substring(1))
                .collect(Collectors.joining(" "));
    }

    static String norm(String s) {
        String n = Normalizer.normalize(s.toLowerCase(Locale.ROOT), Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return n.replaceAll("[¿?¡!.,;\"]", " ").replaceAll("\\s+", " ").trim();
    }
}

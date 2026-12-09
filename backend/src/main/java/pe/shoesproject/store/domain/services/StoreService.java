package pe.shoesproject.store.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import org.jboss.logging.Logger;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.customers.domain.entities.Customer;
import pe.shoesproject.customers.domain.repositories.CustomerRepository;
import pe.shoesproject.sales.application.dto.OrderRequestDto;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.domain.entities.OrderChannel;
import pe.shoesproject.sales.domain.repositories.OrderRepository;
import pe.shoesproject.sales.domain.services.OrderService;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.webhooks.WebhookEvents;
import pe.shoesproject.shared.webhooks.WebhookPublisher;
import pe.shoesproject.store.application.dto.StoreDtos.*;

import static pe.shoesproject.store.application.dto.StoreDtos.MAX_RESERVATION_QTY;
import static pe.shoesproject.store.application.dto.StoreDtos.MAX_WEB_QTY;
import pe.shoesproject.store.domain.entities.*;
import pe.shoesproject.store.domain.repositories.InquiryRepository;
import pe.shoesproject.store.domain.repositories.ReservationRepository;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

/** Operaciones de la tienda en línea y su gestión desde el panel. */
@ApplicationScoped
public class StoreService {

    private static final Logger LOG = Logger.getLogger(StoreService.class);
    private static final int MAX_ACTIVE_RESERVATIONS = 3;

    @Inject
    pe.shoesproject.platform.domain.services.CompanyService companyService;

    /** Datos de la tienda de la empresa actual. */
    StoreProfile profile() {
        return StoreProfile.of(companyService.current());
    }

    @Inject
    BaleRepository baleRepository;

    @Inject
    CustomerRepository customerRepository;

    @Inject
    OrderRepository orderRepository;

    @Inject
    OrderService orderService;

    @Inject
    pe.shoesproject.inventory.domain.services.StockService stock;

    @Inject
    ReservationRepository reservationRepository;

    @Inject
    InquiryRepository inquiryRepository;

    @Inject
    WebhookPublisher webhooks;

    public StoreInfo info() {
        StoreProfile p = profile();
        return new StoreInfo(p.name(), p.slogan(), p.whatsapp(), p.phone(), p.email(), p.address(), p.hours(),
                p.paymentMethods(), p.shipping(), p.reservationHours(), MAX_WEB_QTY, MAX_RESERVATION_QTY,
                p.legalName(), p.ruc());
    }

    // ================================================================ pedido web

    /** Carrito → pedido PENDIENTE (canal WEB). Descuenta stock como cualquier pedido. */
    @Transactional
    public OrderResponseDto checkout(CheckoutRequest dto) {
        Customer customer = upsertCustomer(dto.customer());
        List<OrderRequestDto.Item> items = dto.items().stream()
                .map(i -> new OrderRequestDto.Item(i.baleId(), i.quantity()))
                .toList();
        return orderService.create(new OrderRequestDto(customer.getId(), dto.notes(), items), OrderChannel.WEB);
    }

    /**
     * Busca el cliente por DNI/RUC o lo crea. A un cliente existente solo se le completan los datos vacíos:
     * desde la web pública no se sobrescribe lo que ya registró la tienda.
     */
    private Customer upsertCustomer(CustomerInfo info) {
        String doc = info.documentNumber().trim();
        Customer c = customerRepository.find("documentNumber", doc).firstResultOptional().orElse(null);
        if (c == null) {
            c = new Customer();
            c.setFullName(info.fullName().trim());
            c.setDocumentNumber(doc);
            c.setPhone(info.phone());
            c.setEmail(blankToNull(info.email()));
            c.setAddress(blankToNull(info.address()));
            customerRepository.persist(c);
            return c;
        }
        if (!Boolean.TRUE.equals(c.getActive())) {
            throw new BusinessException("No podemos procesar pedidos web para este documento; contáctanos por WhatsApp");
        }
        if (isBlank(c.getPhone())) c.setPhone(info.phone());
        if (isBlank(c.getEmail())) c.setEmail(blankToNull(info.email()));
        if (isBlank(c.getAddress())) c.setAddress(blankToNull(info.address()));
        return c;
    }

    // ================================================================ reservas

    @Transactional
    public ReservationResponse reserve(ReservationRequest dto) {
        String doc = dto.customer().documentNumber().trim();
        if (reservationRepository.countActiveByDocument(doc) >= MAX_ACTIVE_RESERVATIONS) {
            throw new BusinessException("Ya tienes " + MAX_ACTIVE_RESERVATIONS
                    + " reservas activas; concrétalas o espera a que venzan");
        }
        Bale bale = baleRepository.findByIdOptional(dto.baleId(), LockModeType.PESSIMISTIC_WRITE)
                .filter(b -> Boolean.TRUE.equals(b.getActive()))
                .orElseThrow(() -> new NotFoundException("Fardo no disponible"));
        if (bale.getStock() < dto.quantity()) {
            throw new BusinessException("Solo quedan " + bale.getStock() + " unidades de " + bale.getName());
        }
        // Se aparta en la sucursal que tenga todo lo pedido (primero la principal)
        Long branchId = stock.branchFor(java.util.Map.of(bale.getId(), dto.quantity()));
        if (stock.available(bale.getId(), branchId) < dto.quantity()) {
            throw new BusinessException("Tenemos " + bale.getStock() + " unidades de " + bale.getName()
                    + " repartidas en varias tiendas; escríbenos por WhatsApp y te las juntamos");
        }
        var lotAllocations = stock.take(bale, branchId, dto.quantity());

        Reservation r = new Reservation();
        r.setBranchId(branchId);
        r.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        r.setBale(bale);
        r.setQuantity(dto.quantity());
        r.setCustomerName(dto.customer().fullName().trim());
        r.setDocumentNumber(doc);
        r.setPhone(dto.customer().phone());
        r.setEmail(blankToNull(dto.customer().email()));
        r.setNotes(dto.notes());
        r.setExpiresAt(LocalDateTime.now().plusHours(profile().reservationHours()));
        reservationRepository.persistAndFlush(r);
        r.setCode(String.format("RES-%06d", r.getId()));
        stock.link(lotAllocations, pe.shoesproject.inventory.domain.entities.LotAllocation.RESERVATION, r.getId());
        return emit(WebhookEvents.RESERVATION_CREATED, toDto(r));
    }

    @Transactional
    public List<ReservationResponse> reservations(ReservationStatus status) {
        expireOverdue();
        return reservationRepository.listByStatus(status).stream().map(StoreService::toDto).toList();
    }

    @Transactional
    public ReservationResponse cancelReservation(Long id) {
        Reservation r = activeReservation(id);
        releaseStock(r);
        r.setStatus(ReservationStatus.CANCELADA);
        return emit(WebhookEvents.RESERVATION_CANCELLED, toDto(r));
    }

    /** Convierte la reserva en pedido: libera lo apartado y crea el pedido (que vuelve a descontarlo). */
    @Transactional
    public ReservationResponse convertReservation(Long id) {
        Reservation r = activeReservation(id);
        Customer customer = upsertCustomer(new CustomerInfo(r.getCustomerName(), r.getDocumentNumber(), r.getPhone(),
                r.getEmail(), null));
        releaseStock(r);
        OrderResponseDto order = orderService.create(new OrderRequestDto(customer.getId(),
                "Desde reserva " + r.getCode() + (r.getNotes() != null ? " — " + r.getNotes() : ""),
                List.of(new OrderRequestDto.Item(r.getBale().getId(), r.getQuantity()))), OrderChannel.WEB);
        r.setOrder(orderRepository.findById(order.id()));
        r.setStatus(ReservationStatus.CONVERTIDA);
        return emit(WebhookEvents.RESERVATION_CONVERTED, toDto(r));
    }

    /** Vence las reservas pasadas de plazo y devuelve su stock. */
    @Transactional
    public int expireOverdue() {
        List<Reservation> overdue = reservationRepository.findOverdue(LocalDateTime.now());
        for (Reservation r : overdue) {
            releaseStock(r);
            r.setStatus(ReservationStatus.VENCIDA);
            emit(WebhookEvents.RESERVATION_EXPIRED, toDto(r));
        }
        if (!overdue.isEmpty()) {
            LOG.infof("Reservas vencidas: %d", overdue.size());
        }
        return overdue.size();
    }

    private Reservation activeReservation(Long id) {
        expireOverdue();
        Reservation r = reservationRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Reserva no encontrada: " + id));
        if (r.getStatus() != ReservationStatus.ACTIVA) {
            throw new BusinessException("La reserva " + r.getCode() + " ya está " + r.getStatus());
        }
        return r;
    }

    private void releaseStock(Reservation r) {
        Bale bale = baleRepository.findById(r.getBale().getId(), LockModeType.PESSIMISTIC_WRITE);
        int back = stock.giveBack(pe.shoesproject.inventory.domain.entities.LotAllocation.RESERVATION, r.getId()).getOrDefault(bale.getId(), 0);
        if (r.getQuantity() > back) {
            stock.put(bale, r.getBranchId(), r.getQuantity() - back);
        }
    }

    // ================================================================ consultas

    @Transactional
    public InquiryResponse ask(InquiryRequest dto) {
        Inquiry i = new Inquiry();
        i.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        i.setName(dto.name().trim());
        i.setEmail(dto.email().trim().toLowerCase());
        i.setPhone(blankToNull(dto.phone()));
        i.setMessage(dto.message().trim());
        if (dto.baleId() != null) {
            i.setBale(baleRepository.findByIdOptional(dto.baleId())
                    .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + dto.baleId())));
        }
        inquiryRepository.persistAndFlush(i);
        i.setCode(String.format("CON-%06d", i.getId()));
        return emit(WebhookEvents.INQUIRY_CREATED, toDto(i));
    }

    @Transactional
    public List<InquiryResponse> inquiries(InquiryStatus status) {
        return inquiryRepository.listByStatus(status).stream().map(StoreService::toDto).toList();
    }

    @Transactional
    public InquiryResponse answer(Long id, AnswerRequest dto) {
        Inquiry i = inquiry(id);
        if (i.getStatus() == InquiryStatus.CERRADA) {
            throw new BusinessException("La consulta está cerrada");
        }
        i.setAnswer(dto.answer().trim());
        i.setAnsweredAt(LocalDateTime.now());
        i.setStatus(InquiryStatus.RESPONDIDA);
        return emit(WebhookEvents.INQUIRY_ANSWERED, toDto(i));
    }

    @Transactional
    public InquiryResponse close(Long id) {
        Inquiry i = inquiry(id);
        i.setStatus(InquiryStatus.CERRADA);
        return toDto(i);
    }

    private Inquiry inquiry(Long id) {
        return inquiryRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Consulta no encontrada: " + id));
    }

    // ================================================================ seguimiento público

    /**
     * Busca un pedido (PED-), reserva (RES-) o consulta (CON-). Para no exponer datos ajenos, se exige
     * el DNI/RUC del cliente (pedido o reserva) o el correo (consulta).
     */
    @Transactional
    public Tracking track(String code, String key) {
        if (code == null || code.isBlank() || key == null || key.isBlank()) {
            throw new BusinessException("Ingresa el código y tu DNI/RUC (o correo, si es una consulta)");
        }
        String c = code.trim().toUpperCase();
        String k = key.trim();
        NotFoundException notFound = new NotFoundException("No encontramos " + c + " con esos datos");

        if (c.startsWith("PED-")) {
            OrderResponseDto o = orderService.findByCode(c).orElseThrow(() -> notFound);
            Customer customer = customerRepository.findById(o.customerId());
            if (!customer.getDocumentNumber().equals(k)) throw notFound;
            List<String> lines = o.items().stream()
                    .map(i -> i.quantity() + " × " + i.baleName() + " (" + i.baleCode() + ")").toList();
            return new Tracking("PEDIDO", o.code(), o.status().name(), o.createdAt(), null, o.total(), lines,
                    o.notes(), null, List.of("PENDIENTE", "PAGADO", "ENVIADO", "ENTREGADO"));
        }
        if (c.startsWith("RES-")) {
            expireOverdue();
            Reservation r = reservationRepository.findByCode(c).orElseThrow(() -> notFound);
            if (!r.getDocumentNumber().equals(k)) throw notFound;
            ReservationResponse dto = toDto(r);
            String msg = dto.orderCode() != null ? "Convertida en el pedido " + dto.orderCode() : r.getNotes();
            return new Tracking("RESERVA", r.getCode(), r.getStatus().name(), r.getCreatedAt(), r.getExpiresAt(),
                    dto.total(), List.of(r.getQuantity() + " × " + dto.baleName() + " (" + dto.baleCode() + ")"),
                    msg, null, List.of("ACTIVA", "CONVERTIDA"));
        }
        if (c.startsWith("CON-")) {
            Inquiry i = inquiryRepository.findByCode(c).orElseThrow(() -> notFound);
            if (!i.getEmail().equalsIgnoreCase(k)) throw notFound;
            return new Tracking("CONSULTA", i.getCode(), i.getStatus().name(), i.getCreatedAt(), null, null,
                    List.of(), i.getMessage(), i.getAnswer(), List.of("NUEVA", "RESPONDIDA"));
        }
        throw new BusinessException("El código debe empezar con PED-, RES- o CON-");
    }

    // ================================================================ mapeo

    static ReservationResponse toDto(Reservation r) {
        Bale b = r.getBale();
        return new ReservationResponse(r.getId(), r.getCode(), b.getId(), b.getCode(), b.getName(), r.getQuantity(),
                b.getPrice(), b.getPrice().multiply(BigDecimal.valueOf(r.getQuantity())), r.getCustomerName(),
                r.getDocumentNumber(), r.getPhone(), r.getEmail(), r.getNotes(), r.getStatus(), r.getExpiresAt(),
                r.getOrder() != null ? r.getOrder().getCode() : null, r.getCreatedAt());
    }

    static InquiryResponse toDto(Inquiry i) {
        Bale b = i.getBale();
        return new InquiryResponse(i.getId(), i.getCode(), i.getName(), i.getEmail(), i.getPhone(),
                b != null ? b.getId() : null, b != null ? b.getCode() : null, b != null ? b.getName() : null,
                i.getMessage(), i.getStatus(), i.getAnswer(), i.getAnsweredAt(), i.getCreatedAt());
    }

    /** Publica el evento (se envía solo si la transacción se confirma) y devuelve el mismo DTO. */
    private <T> T emit(String event, T dto) {
        webhooks.publish(event, dto);
        return dto;
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String blankToNull(String s) {
        return isBlank(s) ? null : s.trim();
    }
}

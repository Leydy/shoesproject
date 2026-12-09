package pe.shoesproject.sales.domain.services.impl;

import io.quarkus.hibernate.orm.panache.PanacheQuery;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.customers.domain.entities.Customer;
import pe.shoesproject.customers.domain.repositories.CustomerRepository;
import pe.shoesproject.sales.application.dto.OrderRequestDto;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.application.mapper.OrderMapper;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderItem;
import pe.shoesproject.sales.domain.entities.OrderChannel;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.sales.domain.repositories.OrderRepository;
import pe.shoesproject.sales.domain.services.OrderService;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.response.PageResponse;
import pe.shoesproject.shared.webhooks.WebhookEvents;
import pe.shoesproject.accounting.domain.entities.EntryOrigin;
import pe.shoesproject.accounting.domain.services.AccountingService;
import pe.shoesproject.purchasing.domain.entities.PaymentCondition;
import pe.shoesproject.sales.application.dto.StatusChangeDto;
import pe.shoesproject.sales.domain.services.ReceivableService;
import java.time.LocalDate;
import pe.shoesproject.shared.webhooks.WebhookPublisher;

import pe.shoesproject.accounting.domain.services.AccountCodes;
import pe.shoesproject.sales.domain.entities.DocumentSeries;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;
import pe.shoesproject.sales.domain.services.DocumentSeriesService;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

@ApplicationScoped
public class OrderServiceImpl implements OrderService {

    @Inject
    OrderRepository orderRepository;

    @Inject
    CustomerRepository customerRepository;

    @Inject
    BaleRepository baleRepository;

    @Inject
    OrderMapper mapper;

    @Inject
    WebhookPublisher webhooks;

    @Inject
    pe.shoesproject.inventory.domain.services.InventoryService inventory;

    @Inject
    AccountingService accounting;

    @Inject
    ReceivableService receivables;

    @Inject
    DocumentSeriesService documentSeries;

    @Inject
    pe.shoesproject.inventory.domain.services.StockService stock;

    @Inject
    pe.shoesproject.platform.domain.services.BranchContext branchContext;

    @Inject
    pe.shoesproject.platform.domain.services.CompanyService companies;

    @Inject
    pe.shoesproject.pricing.domain.services.PriceListService priceLists;

    @Inject
    pe.shoesproject.payments.domain.services.PaymentMethodService paymentMethods;

    @Inject
    pe.shoesproject.catalog.domain.services.TaxAffectationService taxAffectations;

    @Override
    @Transactional
    public PageResponse<OrderResponseDto> search(OrderStatus status, Long customerId, int page, int size) {
        PanacheQuery<Order> query = orderRepository.search(status, customerId, branchContext.id(), page, size);
        return new PageResponse<>(mapper.toDtos(query.list()), page, size, query.count(), query.pageCount());
    }

    @Override
    @Transactional
    public OrderResponseDto findById(Long id) {
        return withLots(mapper.toDto(get(id)));
    }

    /** Agrega a cada línea de qué lotes salió. */
    private OrderResponseDto withLots(OrderResponseDto dto) {
        List<pe.shoesproject.inventory.domain.entities.LotAllocation> list = orderRepository.getEntityManager().createQuery("""
                        from LotAllocation a join fetch a.lot l join fetch l.bale
                        where a.sourceType = ?1 and a.sourceId = ?2 order by a.id""", pe.shoesproject.inventory.domain.entities.LotAllocation.class)
                .setParameter(1, pe.shoesproject.inventory.domain.entities.LotAllocation.ORDER).setParameter(2, dto.id())
                .getResultList();
        for (OrderResponseDto.Item item : dto.items()) {
            list.stream().filter(a -> a.getLot().getBale().getId().equals(item.baleId()))
                    .forEach(a -> item.lots().add(new OrderResponseDto.SoldLot(a.getLot().getId(), a.getLot().getCode(),
                            a.getLot().getExpiresAt(), a.getQuantity(), Boolean.TRUE.equals(a.getReturned()))));
        }
        return dto;
    }

    @Override
    @Transactional
    public java.util.Optional<OrderResponseDto> findByCode(String code) {
        return orderRepository.find("upper(code) = upper(?1)", code.trim()).firstResultOptional().map(mapper::toDto);
    }

    @Override
    @Transactional
    public OrderResponseDto create(OrderRequestDto dto, OrderChannel channel) {
        Customer customer = customerRepository.findByIdOptional(dto.customerId())
                .filter(c -> Boolean.TRUE.equals(c.getActive()))
                .orElseThrow(() -> new NotFoundException("Cliente no encontrado o inactivo: " + dto.customerId()));

        // Comprobante: los pedidos web salen con nota de venta; la factura exige RUC
        SaleDocumentType docType = channel == OrderChannel.WEB || dto.documentType() == null
                ? SaleDocumentType.NOTA_VENTA : dto.documentType();
        if (docType == SaleDocumentType.FACTURA
                && companies.current().getTaxRegime() == pe.shoesproject.platform.domain.entities.TaxRegime.NRUS) {
            throw new BusinessException("En el Nuevo RUS no se emiten facturas, solo boletas. "
                    + "Si tu cliente necesita factura, cambia de régimen en SUNAT del mes");
        }
        if (docType == SaleDocumentType.FACTURA && !isRuc(customer.getDocumentNumber())) {
            throw new BusinessException("Para emitir factura el cliente debe tener RUC (11 dígitos); "
                    + customer.getFullName() + " tiene " + customer.getDocumentNumber());
        }
        List<OrderRequestDto.Payment> payments = dto.payments() != null ? dto.payments() : List.of();
        if (channel == OrderChannel.WEB && !payments.isEmpty()) {
            throw new BusinessException("Los pedidos web se cobran desde el panel");
        }
        // Forma de pago de cada cobro; con n.° de operación obligatorio, sin repetir
        List<pe.shoesproject.payments.domain.entities.PaymentMethodConfig> payMethods = new java.util.ArrayList<>();
        java.util.Set<String> refs = new java.util.HashSet<>();
        for (OrderRequestDto.Payment p : payments) {
            var m = paymentMethods.resolve(p.paymentMethodId(), p.method());
            String ref = p.reference() == null || p.reference().isBlank() ? null : p.reference().trim();
            if (Boolean.TRUE.equals(m.getRequiresReference())) {
                if (ref == null && p.paymentMethodId() != null) {
                    throw new BusinessException(m.getName() + ": ingresa el n.° de operación");
                }
                if (ref != null) {
                    if (!refs.add(m.getId() + "|" + ref.toUpperCase())) {
                        throw new BusinessException("El n.° de operación " + ref + " está repetido en los pagos");
                    }
                    paymentMethods.requireUnusedReference(m, ref);
                }
            }
            payMethods.add(m);
        }

        // Agrupa líneas repetidas del mismo fardo (se respeta el primer precio negociado)
        Map<Long, Integer> quantities = new LinkedHashMap<>();
        Map<Long, BigDecimal> prices = new LinkedHashMap<>();
        Map<Long, String> affCodes = new LinkedHashMap<>();
        // Lotes elegidos por el vendedor (fardo → lote → cantidad)
        Map<Long, Map<Long, Integer>> picks = new LinkedHashMap<>();
        dto.items().forEach(i -> {
            quantities.merge(i.baleId(), i.quantity(), Integer::sum);
            if (i.unitPrice() != null && channel != OrderChannel.WEB) {
                prices.putIfAbsent(i.baleId(), i.unitPrice());
            }
            if (i.taxAffectationCode() != null && !i.taxAffectationCode().isBlank() && channel != OrderChannel.WEB) {
                affCodes.putIfAbsent(i.baleId(), i.taxAffectationCode().trim());
            }
            if (i.lots() != null && channel != OrderChannel.WEB) {
                i.lots().forEach(l -> picks.computeIfAbsent(i.baleId(), k -> new LinkedHashMap<>())
                        .merge(l.lotId(), l.quantity(), Integer::sum));
            }
        });

        // Tienda web: la sucursal que tenga todo; en el panel: la sucursal en la que se trabaja
        Long branchId = channel == OrderChannel.WEB ? stock.branchFor(quantities) : branchContext.id();

        Order order = new Order();
        order.setBranchId(branchId);
        order.setCustomer(customer);
        order.setNotes(dto.notes());
        order.setChannel(channel);
        order.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        PaymentCondition condition = dto.paymentCondition() != null ? dto.paymentCondition() : PaymentCondition.CONTADO;
        if (condition == PaymentCondition.CREDITO && channel == OrderChannel.WEB) {
            throw new BusinessException("Los pedidos web son al contado");
        }
        order.setPaymentCondition(condition);
        if (condition == PaymentCondition.CREDITO) {
            LocalDate due = dto.dueDate() != null ? dto.dueDate() : LocalDate.now().plusDays(30);
            if (due.isBefore(LocalDate.now())) {
                throw new BusinessException("El vencimiento no puede ser una fecha pasada");
            }
            order.setDueDate(due);
        }

        // En el Nuevo RUS el precio no lleva IGV
        boolean nrus = companies.current().getTaxRegime() == pe.shoesproject.platform.domain.entities.TaxRegime.NRUS;
        BigDecimal total = BigDecimal.ZERO;
        BigDecimal discount = BigDecimal.ZERO;
        BigDecimal igvSum = BigDecimal.ZERO, exempt = BigDecimal.ZERO, unaffected = BigDecimal.ZERO;
        List<pe.shoesproject.inventory.domain.entities.LotAllocation> lotAllocations = new java.util.ArrayList<>();
        for (Map.Entry<Long, Integer> e : quantities.entrySet()) {
            Bale bale = baleRepository.findByIdOptional(e.getKey(), LockModeType.PESSIMISTIC_WRITE)
                    .filter(b -> Boolean.TRUE.equals(b.getActive()))
                    .orElseThrow(() -> new NotFoundException("Fardo no encontrado o inactivo: " + e.getKey()));
            int qty = e.getValue();
            if (channel == OrderChannel.WEB && stock.available(bale.getId(), branchId) < qty) {
                throw new BusinessException(bale.getStock() < qty
                        ? "Solo quedan " + bale.getStock() + " unidades de " + bale.getName()
                        : "Tenemos " + bale.getName() + " repartido en varias tiendas; escríbenos por WhatsApp y te lo juntamos");
            }
            Map<Long, Integer> chosen = picks.getOrDefault(bale.getId(), Map.of());
            lotAllocations.addAll(stock.take(bale, branchId, qty, chosen));

            // Precio de lista: si el precio cobrado es uno de los asignados al producto, ese; si no, el más caro
            // (el que se propone por defecto), y la diferencia es descuento. Sin precio: el que rige hoy.
            BigDecimal listPrice;
            BigDecimal price;
            if (channel == OrderChannel.WEB) {
                // La tienda web cobra lo que muestra: el precio más caro asignado hoy
                listPrice = priceLists.storePrice(bale);
                price = listPrice;
            } else if (prices.containsKey(bale.getId())) {
                price = prices.get(bale.getId()).setScale(2, RoundingMode.HALF_UP);
                List<BigDecimal> options = priceLists.options(bale.getId(), null).stream()
                        .map(pe.shoesproject.pricing.application.dto.PricingDtos.PriceOption::price).toList();
                BigDecimal p0 = price;
                listPrice = options.stream().anyMatch(o -> o.compareTo(p0) == 0) ? price : options.get(0);
            } else {
                listPrice = priceLists.effective(bale.getId(), chosen.size() == 1 ? chosen.keySet().iterator().next() : null, null).price();
                price = listPrice.setScale(2, RoundingMode.HALF_UP);
            }
            // Afectación del IGV: la elegida en la línea o la del fardo
            var affectation = taxAffectations.require(affCodes.getOrDefault(bale.getId(), bale.getTaxAffectationCode()));
            if (!Boolean.TRUE.equals(affectation.getOnerous())) {
                throw new BusinessException("La afectación " + affectation.getCode() + " es gratuita: no se puede usar en una venta");
            }
            OrderItem item = new OrderItem();
            item.setBale(bale);
            item.setQuantity(qty);
            item.setListPrice(listPrice);
            item.setUnitPrice(price);
            item.setSubtotal(price.multiply(BigDecimal.valueOf(qty)));
            item.setTaxAffectationCode(affectation.getCode());
            BigDecimal lineIgv = BigDecimal.ZERO;
            switch (affectation.getIgvType()) {
                case GRAVADO -> lineIgv = nrus ? BigDecimal.ZERO : item.getSubtotal().subtract(AccountCodes.baseFromGross(item.getSubtotal()));
                case EXONERADO -> exempt = exempt.add(item.getSubtotal());
                default -> unaffected = unaffected.add(item.getSubtotal());
            }
            item.setIgv(lineIgv);
            igvSum = igvSum.add(lineIgv);
            order.addItem(item);
            total = total.add(item.getSubtotal());
            BigDecimal lineDiscount = listPrice.subtract(price).multiply(BigDecimal.valueOf(qty));
            if (lineDiscount.signum() > 0) {
                discount = discount.add(lineDiscount);
            }
        }
        order.setTotal(total);
        order.setTaxable(total.subtract(igvSum));
        order.setIgv(igvSum);
        order.setExempt(exempt);
        order.setUnaffected(unaffected);
        order.setDiscount(discount);
        order.setIssueDate(LocalDate.now());

        BigDecimal paying = payments.stream().map(OrderRequestDto.Payment::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (paying.compareTo(total) > 0) {
            throw new BusinessException("Los pagos (S/ " + paying + ") superan el total de la venta (S/ " + total
                    + "); registra solo lo que se aplica y entrega el vuelto");
        }

        if (condition == PaymentCondition.CREDITO) {
            if (paying.compareTo(total) >= 0) {
                throw new BusinessException("El pago inicial cubre todo el total: registra la venta al contado");
            }
            buildInstallments(order, dto.installments(), paying);
        }

        orderRepository.persistAndFlush(order);
        order.setCode(String.format("PED-%06d", order.getId()));
        stock.link(lotAllocations, pe.shoesproject.inventory.domain.entities.LotAllocation.ORDER, order.getId());
        DocumentSeries series = documentSeries.reserve(docType, channel == OrderChannel.WEB ? null : dto.seriesId(), branchId);
        order.setDocumentType(docType);
        order.setSeries(series.getSeries());
        order.setDocNumber(series.getLastNumber());

        accounting.postSale(order.getCode(), order.getIssueDate(),
                customer.getFullName() + " · " + order.documentCode(), total, igvSum);
        inventory.registerSale(order);
        for (int k = 0; k < payments.size(); k++) {
            OrderRequestDto.Payment p = payments.get(k);
            receivables.collect(order, p.amount(), payMethods.get(k), p.reference(),
                    (order.isCredit() ? "Pago inicial al emitir " : "Pago al emitir ") + order.documentCode(), order.getIssueDate());
        }
        order.refreshDueDate();
        orderRepository.flush();
        OrderResponseDto result = withLots(mapper.toDto(order));
        webhooks.publish(WebhookEvents.ORDER_CREATED, payload(order, result, null));
        return result;
    }

    @Override
    @Transactional
    public OrderResponseDto changeStatus(Long id, StatusChangeDto dto) {
        OrderStatus status = dto.status();
        Order order = orderRepository.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado: " + id));
        if (!order.nextStatuses().contains(status)) {
            throw new BusinessException("No se puede pasar de " + order.getStatus() + " a " + status
                    + (order.isCredit() ? " (pedido al crédito)" : ""));
        }
        if (status == OrderStatus.PAGADO && order.balance().signum() > 0) {
            if (dto.paymentMethod() == null) {
                throw new BusinessException("Indica el medio de pago para cobrar el saldo de S/ " + order.balance());
            }
            receivables.collect(order, order.balance(), dto.paymentMethod(), dto.reference(), null, LocalDate.now());
        }
        if (status == OrderStatus.CANCELADO) {
            if (order.getPaid().signum() > 0) {
                throw new BusinessException("El pedido tiene cobros por S/ " + order.getPaid()
                        + "; anúlalos (devolución) antes de cancelar");
            }
            // Lo que salió de lotes vuelve a su mismo lote; el resto, a la sucursal
            Map<Long, Integer> restored = new java.util.HashMap<>(stock.giveBack(pe.shoesproject.inventory.domain.entities.LotAllocation.ORDER, order.getId()));
            order.getItems().forEach(i -> {
                int back = Math.min(i.getQuantity(), restored.getOrDefault(i.getBale().getId(), 0));
                restored.merge(i.getBale().getId(), -back, Integer::sum);
                if (i.getQuantity() > back) {
                    stock.put(baleRepository.findById(i.getBale().getId(), LockModeType.PESSIMISTIC_WRITE),
                            order.getBranchId(), i.getQuantity() - back);
                }
            });
            inventory.registerSaleReturn(order);
            accounting.reverseSource(EntryOrigin.VENTA, order.getCode(), LocalDate.now(), "Pedido cancelado");
        }
        OrderStatus previous = order.getStatus();
        order.setStatus(status);
        OrderResponseDto result = mapper.toDto(order);
        webhooks.publish(WebhookEvents.ORDER_STATUS_CHANGED, payload(order, result, previous));
        return result;
    }

    /** Datos del evento: el pedido + contacto del cliente (para que n8n pueda avisarle). */
    private static Map<String, Object> payload(Order order, OrderResponseDto dto, OrderStatus previous) {
        Customer c = order.getCustomer();
        Map<String, Object> customer = new LinkedHashMap<>();
        customer.put("fullName", c.getFullName());
        customer.put("documentNumber", c.getDocumentNumber());
        customer.put("phone", c.getPhone());
        customer.put("email", c.getEmail());
        customer.put("address", c.getAddress());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("order", dto);
        data.put("customer", customer);
        if (previous != null) {
            data.put("previousStatus", previous);
        }
        return data;
    }

    /** RUC: 11 dígitos que empiezan con 10, 15, 17 o 20. */
    static boolean isRuc(String doc) {
        return doc != null && doc.matches("(10|15|17|20)\\d{9}");
    }

    private Order get(Long id) {
        return orderRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado: " + id));
    }

    /**
     * Calendario de cuotas de una venta al crédito; sin cuotas indicadas el saldo queda en una sola al vencimiento.
     * El pago inicial entra como la cuota 1 con fecha de la venta: los cobros se aplican en cascada,
     * así la cancela y las demás cuotas cubren exactamente el saldo.
     */
    private void buildInstallments(Order o, List<OrderRequestDto.Installment> requested, BigDecimal initial) {
        BigDecimal balance = o.getTotal().subtract(initial);
        List<OrderRequestDto.Installment> list = new java.util.ArrayList<>();
        if (initial.signum() > 0) {
            list.add(new OrderRequestDto.Installment(o.getIssueDate(), initial));
        }
        list.addAll(requested == null || requested.isEmpty()
                ? List.of(new OrderRequestDto.Installment(o.getDueDate(), balance))
                : requested);
        if (list.size() > 37) {
            throw new BusinessException("Máximo 36 cuotas");
        }
        BigDecimal sum = BigDecimal.ZERO;
        LocalDate previous = o.getIssueDate();
        for (OrderRequestDto.Installment r : list) {
            if (r.dueDate().isBefore(previous)) {
                throw new BusinessException(r.dueDate().isBefore(o.getIssueDate())
                        ? "Una cuota no puede vencer antes de la fecha de la venta"
                        : "Ordena las cuotas de la más próxima a la más lejana");
            }
            previous = r.dueDate();
            sum = sum.add(r.amount());
        }
        BigDecimal diff = o.getTotal().subtract(sum);
        // Diferencias de céntimos por redondeo se ajustan en la última cuota
        if (diff.abs().compareTo(new BigDecimal("0.05")) > 0) {
            throw new BusinessException(initial.signum() > 0
                    ? "Las cuotas suman S/ " + sum.subtract(initial).setScale(2, RoundingMode.HALF_UP)
                            + " pero el saldo después del pago inicial es S/ " + balance.setScale(2, RoundingMode.HALF_UP)
                    : "Las cuotas suman S/ " + sum.setScale(2, RoundingMode.HALF_UP) + " pero la venta es de S/ " + o.getTotal());
        }
        for (int k = 0; k < list.size(); k++) {
            pe.shoesproject.sales.domain.entities.OrderInstallment i = new pe.shoesproject.sales.domain.entities.OrderInstallment();
            i.setNumber(k + 1);
            i.setDueDate(list.get(k).dueDate());
            BigDecimal amount = list.get(k).amount().setScale(2, RoundingMode.HALF_UP);
            i.setAmount(k == list.size() - 1 ? amount.add(diff) : amount);
            if (i.getAmount().signum() <= 0) {
                throw new BusinessException("Cada cuota debe ser mayor a cero");
            }
            o.addInstallment(i);
        }
    }
}

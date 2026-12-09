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

    @Override
    @Transactional
    public PageResponse<OrderResponseDto> search(OrderStatus status, Long customerId, int page, int size) {
        PanacheQuery<Order> query = orderRepository.search(status, customerId, branchContext.id(), page, size);
        return new PageResponse<>(mapper.toDtos(query.list()), page, size, query.count(), query.pageCount());
    }

    @Override
    @Transactional
    public OrderResponseDto findById(Long id) {
        return mapper.toDto(get(id));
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

        // Agrupa líneas repetidas del mismo fardo (se respeta el primer precio negociado)
        Map<Long, Integer> quantities = new LinkedHashMap<>();
        Map<Long, BigDecimal> prices = new LinkedHashMap<>();
        dto.items().forEach(i -> {
            quantities.merge(i.baleId(), i.quantity(), Integer::sum);
            if (i.unitPrice() != null && channel != OrderChannel.WEB) {
                prices.putIfAbsent(i.baleId(), i.unitPrice());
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

        BigDecimal total = BigDecimal.ZERO;
        BigDecimal discount = BigDecimal.ZERO;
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
            lotAllocations.addAll(stock.take(bale, branchId, qty));

            BigDecimal price = prices.getOrDefault(bale.getId(), bale.getPrice()).setScale(2, RoundingMode.HALF_UP);
            OrderItem item = new OrderItem();
            item.setBale(bale);
            item.setQuantity(qty);
            item.setListPrice(bale.getPrice());
            item.setUnitPrice(price);
            item.setSubtotal(price.multiply(BigDecimal.valueOf(qty)));
            order.addItem(item);
            total = total.add(item.getSubtotal());
            BigDecimal lineDiscount = bale.getPrice().subtract(price).multiply(BigDecimal.valueOf(qty));
            if (lineDiscount.signum() > 0) {
                discount = discount.add(lineDiscount);
            }
        }
        // En el Nuevo RUS el precio no lleva IGV
        boolean nrus = companies.current().getTaxRegime() == pe.shoesproject.platform.domain.entities.TaxRegime.NRUS;
        BigDecimal taxable = nrus ? total : AccountCodes.baseFromGross(total);
        order.setTotal(total);
        order.setTaxable(taxable);
        order.setIgv(total.subtract(taxable));
        order.setDiscount(discount);
        order.setIssueDate(LocalDate.now());

        BigDecimal paying = payments.stream().map(OrderRequestDto.Payment::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (paying.compareTo(total) > 0) {
            throw new BusinessException("Los pagos (S/ " + paying + ") superan el total de la venta (S/ " + total
                    + "); registra solo lo que se aplica y entrega el vuelto");
        }

        orderRepository.persistAndFlush(order);
        order.setCode(String.format("PED-%06d", order.getId()));
        stock.link(lotAllocations, pe.shoesproject.inventory.domain.entities.LotAllocation.ORDER, order.getId());
        DocumentSeries series = documentSeries.reserve(docType, channel == OrderChannel.WEB ? null : dto.seriesId(), branchId);
        order.setDocumentType(docType);
        order.setSeries(series.getSeries());
        order.setDocNumber(series.getLastNumber());

        accounting.postSale(order.getCode(), order.getIssueDate(),
                customer.getFullName() + " · " + order.documentCode(), total);
        inventory.registerSale(order);
        for (OrderRequestDto.Payment p : payments) {
            receivables.collect(order, p.amount(), p.method(), p.reference(),
                    "Pago al emitir " + order.documentCode(), order.getIssueDate());
        }
        OrderResponseDto result = mapper.toDto(order);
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
}

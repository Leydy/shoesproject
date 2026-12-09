package pe.shoesproject.sales.application.dto;

import pe.shoesproject.sales.domain.entities.OrderChannel;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

public record OrderResponseDto(
        Long id,
        String code,
        Long customerId,
        String customerName,
        String customerDocument,
        String customerAddress,
        OrderStatus status,
        SaleDocumentType documentType,
        String documentCode,
        LocalDate issueDate,
        BigDecimal taxable,
        BigDecimal igv,
        BigDecimal discount,
        BigDecimal total,
        String notes,
        OrderChannel channel,
        pe.shoesproject.purchasing.domain.entities.PaymentCondition paymentCondition,
        LocalDate dueDate,
        BigDecimal paid,
        BigDecimal balance,
        List<OrderStatus> nextStatuses,
        LocalDateTime createdAt,
        List<Item> items) {

    public record Item(Long baleId, String baleCode, String baleName, Integer quantity,
                       BigDecimal listPrice, BigDecimal unitPrice, BigDecimal subtotal) {
    }
}

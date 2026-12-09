package pe.shoesproject.sales.application.mapper;

import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingConstants;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderItem;

import java.util.List;

@Mapper(componentModel = MappingConstants.ComponentModel.CDI)
public interface OrderMapper {

    @Mapping(target = "customerId", source = "customer.id")
    @Mapping(target = "customerName", source = "customer.fullName")
    @Mapping(target = "customerDocument", source = "customer.documentNumber")
    @Mapping(target = "customerAddress", source = "customer.address")
    @Mapping(target = "documentCode", expression = "java(order.documentCode())")
    @Mapping(target = "balance", expression = "java(order.balance())")
    @Mapping(target = "nextStatuses", expression = "java(order.nextStatuses())")
    @Mapping(target = "installments", expression = "java(installments(order))")
    OrderResponseDto toDto(Order order);

    default List<OrderResponseDto.Installment> installments(Order order) {
        java.time.LocalDate today = java.time.LocalDate.now();
        java.math.BigDecimal[] paid = order.installmentsPaid();
        List<OrderResponseDto.Installment> out = new java.util.ArrayList<>();
        for (int k = 0; k < paid.length; k++) {
            var i = order.getInstallments().get(k);
            java.math.BigDecimal balance = i.getAmount().subtract(paid[k]);
            long late = balance.signum() > 0 ? Math.max(0, java.time.temporal.ChronoUnit.DAYS.between(i.getDueDate(), today)) : 0;
            String status = balance.signum() <= 0 ? "PAGADA" : late > 0 ? "VENCIDA" : paid[k].signum() > 0 ? "PARCIAL" : "PENDIENTE";
            out.add(new OrderResponseDto.Installment(i.getNumber(), i.getDueDate(), i.getAmount(), paid[k], balance, status, late));
        }
        return out;
    }

    List<OrderResponseDto> toDtos(List<Order> orders);

    @Mapping(target = "baleId", source = "bale.id")
    @Mapping(target = "baleCode", source = "bale.code")
    @Mapping(target = "baleName", source = "bale.name")
    @Mapping(target = "lots", expression = "java(new java.util.ArrayList<>())")
    OrderResponseDto.Item toDto(OrderItem item);
}

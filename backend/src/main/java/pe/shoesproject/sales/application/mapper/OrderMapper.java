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
    OrderResponseDto toDto(Order order);

    List<OrderResponseDto> toDtos(List<Order> orders);

    @Mapping(target = "baleId", source = "bale.id")
    @Mapping(target = "baleCode", source = "bale.code")
    @Mapping(target = "baleName", source = "bale.name")
    OrderResponseDto.Item toDto(OrderItem item);
}

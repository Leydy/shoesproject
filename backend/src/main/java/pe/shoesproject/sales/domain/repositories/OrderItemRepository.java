package pe.shoesproject.sales.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.sales.domain.entities.OrderItem;

@ApplicationScoped
public class OrderItemRepository implements PanacheRepository<OrderItem> {
}

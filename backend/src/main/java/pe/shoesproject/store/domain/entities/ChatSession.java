package pe.shoesproject.store.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;

/** Conversación del chatbot de ventas: en qué paso va y el pedido en curso (sobrevive a recargar la página). */
@Entity
@Table(name = "chat_sessions")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class ChatSession extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    @Id
    @Column(length = 40)
    private String id;

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @Column(nullable = false, length = 20)
    private String state;

    /** Pedido en curso: {@code baleId:cantidad,...} en el orden en que se agregó. */
    @Column(length = 1000)
    private String cart;

    /** Fardo elegido al que se le está pidiendo la cantidad. */
    @Column(name = "pending_bale_id")
    private Long pendingBaleId;

    @Column(name = "category_id")
    private Long categoryId;

    @Column(name = "search_text", length = 100)
    private String searchText;

    @Column(nullable = false)
    private Integer page = 0;

    @Column(name = "customer_name", length = 150)
    private String customerName;

    @Column(name = "document_number", length = 20)
    private String documentNumber;

    @Column(length = 20)
    private String phone;

    @Column(name = "last_reservation_code", length = 30)
    private String lastReservationCode;

    public Map<Long, Integer> cartMap() {
        Map<Long, Integer> out = new LinkedHashMap<>();
        if (cart != null && !cart.isBlank()) {
            for (String part : cart.split(",")) {
                String[] kv = part.split(":");
                out.put(Long.valueOf(kv[0]), Integer.valueOf(kv[1]));
            }
        }
        return out;
    }

    public void cartMap(Map<Long, Integer> map) {
        this.cart = map.isEmpty() ? null : map.entrySet().stream()
                .map(e -> e.getKey() + ":" + e.getValue()).collect(Collectors.joining(","));
    }
}

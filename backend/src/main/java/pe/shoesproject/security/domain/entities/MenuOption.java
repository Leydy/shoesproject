package pe.shoesproject.security.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

/** Opción del menú = una ruta del panel (tabla {@code modules}). */
@Entity
@Table(name = "modules")
@Getter
@Setter
@NoArgsConstructor
public class MenuOption extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "parent_module_id", nullable = false)
    private MenuGroup group;

    @Column(nullable = false, length = 100)
    private String title;

    @Column(length = 50)
    private String icon;

    @Column(nullable = false, unique = true, length = 200)
    private String link;

    @Column(name = "sort_order", nullable = false)
    private Integer sortOrder = 0;
}

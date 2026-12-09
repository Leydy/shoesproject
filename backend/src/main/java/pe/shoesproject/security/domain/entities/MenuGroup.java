package pe.shoesproject.security.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

/** Grupo del menú lateral (tabla {@code parent_modules}). */
@Entity
@Table(name = "parent_modules")
@Getter
@Setter
@NoArgsConstructor
public class MenuGroup extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 100)
    private String title;

    @Column(length = 150)
    private String subtitle;

    @Column(length = 50)
    private String icon;

    @Column(name = "sort_order", nullable = false)
    private Integer sortOrder = 0;
}

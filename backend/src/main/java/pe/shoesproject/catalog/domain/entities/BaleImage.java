package pe.shoesproject.catalog.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

/**
 * Imagen de un fardo: una URL externa ({@link #url}) o un archivo subido ({@link #content}). La de menor
 * {@link #position} es la principal (se copia en {@code Bale.imageUrl}).
 */
@Entity
@Table(name = "bale_images")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class BaleImage extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "bale_id", nullable = false, updatable = false)
    private Long baleId;

    @Column(name = "position", nullable = false)
    private Integer position = 0;

    /** URL externa (null si es un archivo subido). */
    @Column(length = 1000)
    private String url;

    /** Bytes del archivo subido (se cargan solo al pedirlos). */
    @Basic(fetch = FetchType.LAZY)
    @Column(name = "content")
    private byte[] content;

    @Column(name = "content_type", length = 100)
    private String contentType;

    @Column(name = "file_name", length = 255)
    private String fileName;

    /** Ruta pública con la que se muestra la imagen. */
    public String publicUrl() {
        return url != null ? url : "/api/v1/bales/images/" + id + "/file";
    }
}

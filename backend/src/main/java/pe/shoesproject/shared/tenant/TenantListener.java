package pe.shoesproject.shared.tenant;

import io.quarkus.arc.Arc;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;

/** Asigna la empresa actual a todo lo que se guarda y evita que se mueva a otra empresa. */
public class TenantListener {

    @PrePersist
    public void assign(Object entity) {
        if (entity instanceof TenantScoped t && t.getCompanyId() == null) {
            Long id = CompanyIdResolver.current();
            if (id == null) {
                throw new IllegalStateException("No se puede guardar " + entity.getClass().getSimpleName() + " sin empresa");
            }
            t.setCompanyId(id);
        }
    }

    @PreUpdate
    public void check(Object entity) {
        if (entity instanceof TenantScoped t && Arc.container() != null) {
            Long id = CompanyIdResolver.current();
            if (id != null && !id.equals(t.getCompanyId())) {
                throw new IllegalStateException("Intento de modificar datos de otra empresa");
            }
        }
    }
}

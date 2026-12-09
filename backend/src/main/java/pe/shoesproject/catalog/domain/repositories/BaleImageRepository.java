package pe.shoesproject.catalog.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.catalog.domain.entities.BaleImage;

import java.util.List;

@ApplicationScoped
public class BaleImageRepository implements PanacheRepository<BaleImage> {

    /** Todas las imágenes de la empresa, por fardo y en orden (para la vitrina). */
    public List<BaleImage> all() {
        return list("order by baleId, position, id");
    }

    public List<BaleImage> byBale(Long baleId) {
        return list("baleId = ?1 order by position, id", baleId);
    }
}

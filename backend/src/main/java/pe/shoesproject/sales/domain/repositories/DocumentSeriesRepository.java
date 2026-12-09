package pe.shoesproject.sales.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.sales.domain.entities.DocumentSeries;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;

import java.util.Optional;

@ApplicationScoped
public class DocumentSeriesRepository implements PanacheRepository<DocumentSeries> {

    public Optional<DocumentSeries> findDefault(SaleDocumentType type, Long branchId) {
        return find("documentType = ?1 and branchId = ?2 and active = true order by isDefault desc, id", type, branchId)
                .firstResultOptional();
    }

    public Optional<DocumentSeries> findBySeries(String series) {
        return find("series", series).firstResultOptional();
    }
}

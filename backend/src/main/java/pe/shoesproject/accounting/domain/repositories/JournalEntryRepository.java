package pe.shoesproject.accounting.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.accounting.domain.entities.EntryOrigin;
import pe.shoesproject.accounting.domain.entities.EntryStatus;
import pe.shoesproject.accounting.domain.entities.JournalEntry;

import java.time.LocalDate;
import java.util.List;

@ApplicationScoped
public class JournalEntryRepository implements PanacheRepository<JournalEntry> {

    /** Asientos vigentes (no extornos) generados por un documento. */
    public List<JournalEntry> findActiveBySource(EntryOrigin origin, String sourceRef) {
        return list("origin = ?1 and sourceRef = ?2 and status = ?3 and reversalOf is null",
                origin, sourceRef, EntryStatus.REGISTRADO);
    }

    public List<JournalEntry> between(LocalDate from, LocalDate to) {
        return list("select distinct e from JournalEntry e left join fetch e.lines l left join fetch l.account "
                + "where e.entryDate >= ?1 and e.entryDate <= ?2 order by e.entryDate, e.id", from, to);
    }
}

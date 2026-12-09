package pe.shoesproject.accounting.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/** Asiento contable (cabecera). El número correlativo es el id (CUO). */
@Entity
@Table(name = "journal_entries")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class JournalEntry extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "entry_date", nullable = false)
    private LocalDate entryDate;

    /** AAAAMM */
    @Column(nullable = false, length = 6)
    private String period;

    @Column(nullable = false, length = 255)
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private EntryOrigin origin;

    /** Documento que lo originó (PED-, COM-, COB-, PAG-, CAJ-…). */
    @Column(name = "source_ref", length = 40)
    private String sourceRef;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private EntryStatus status = EntryStatus.REGISTRADO;

    @Column(name = "total_debit", nullable = false, precision = 14, scale = 2)
    private BigDecimal totalDebit = BigDecimal.ZERO;

    @Column(name = "total_credit", nullable = false, precision = 14, scale = 2)
    private BigDecimal totalCredit = BigDecimal.ZERO;

    /** Si es un extorno, el asiento que revierte. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "reversal_of")
    private JournalEntry reversalOf;

    @Column(name = "created_by", length = 150)
    private String createdBy;

    @OneToMany(mappedBy = "entry", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("lineNo")
    private List<JournalLine> lines = new ArrayList<>();

    public void addLine(JournalLine line) {
        line.setEntry(this);
        line.setLineNo(lines.size() + 1);
        lines.add(line);
    }

    public String number() {
        return String.format("AS-%06d", id);
    }
}

package pe.shoesproject.accounting.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import pe.shoesproject.accounting.application.dto.AccountingDtos.TaxBooks;
import pe.shoesproject.platform.domain.entities.Company;
import pe.shoesproject.platform.domain.entities.TaxRegime;
import pe.shoesproject.platform.domain.services.CompanyService;
import pe.shoesproject.purchasing.domain.entities.DocumentType;
import pe.shoesproject.purchasing.domain.entities.Purchase;
import pe.shoesproject.purchasing.domain.entities.PurchaseStatus;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * Resumen mensual para declarar a SUNAT (Formulario 621 – IGV y pago a cuenta de Renta):
 * ventas del mes, compras con crédito fiscal, IGV a pagar arrastrando el saldo a favor y pago a cuenta de renta.
 */
@ApplicationScoped
public class SunatService {

    @Inject
    EntityManager em;

    @Inject
    CompanyService companies;

    @Inject
    AccountingReportService reports;

    public record SalesLine(String type, String label, long count, BigDecimal total) {
    }

    public record SalesSummary(long count, BigDecimal base, BigDecimal igv, BigDecimal total, List<SalesLine> byType,
                               long internalNotes, long cancelled) {
    }

    public record PurchaseSummary(long count, BigDecimal base, BigDecimal igv, BigDecimal total, long withCredit,
                                  long withoutCredit) {
    }

    /** Casilla del formulario con el valor que hay que escribir. */
    public record Box(String code, String label, BigDecimal value) {
    }

    public record MonthlyTax(int year, int month, String regime, String regimeLabel, String ruc, String legalName,
                             /** "621" (IGV-Renta mensual) o "1611" (pago fácil Nuevo RUS). */
                             String form, boolean paysIgv,
                             SalesSummary sales, PurchaseSummary purchases,
                             BigDecimal igvSales, BigDecimal igvPurchases, BigDecimal previousCredit,
                             BigDecimal igvToPay, BigDecimal creditForNextMonth,
                             BigDecimal incomeTaxRate, BigDecimal incomeTax, BigDecimal totalToPay,
                             /** Ingresos del año hasta este mes (para los topes del régimen). */
                             BigDecimal yearIncome, BigDecimal uit, String incomeTaxNote,
                             /** Solo Nuevo RUS. */
                             Integer nrusCategory, BigDecimal nrusQuota,
                             List<Box> boxes, List<String> steps, List<String> warnings,
                             TaxBooks books) {
    }

    /** Valor de la UIT por año (actualizar cada enero con el decreto supremo del MEF). */
    private static final Map<Integer, BigDecimal> UIT = Map.of(
            2024, new BigDecimal("5150"),
            2025, new BigDecimal("5350"),
            2026, new BigDecimal("5500"));

    static BigDecimal uit(int year) {
        return UIT.getOrDefault(year, UIT.get(UIT.keySet().stream().max(Integer::compare).orElseThrow()));
    }

    private static final String[] MONTHS = {"enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
            "setiembre", "octubre", "noviembre", "diciembre"};

    @Transactional
    public MonthlyTax monthly(int year, int month) {
        YearMonth period = YearMonth.of(year, month);
        LocalDate from = period.atDay(1);
        LocalDate to = period.atEndOfMonth();
        Company company = companies.current();

        // ---- todo lo emitido hasta fin de mes, para arrastrar el saldo a favor de IGV
        List<Order> orders = em.createQuery("select o from SaleOrder o where o.issueDate <= ?1", Order.class)
                .setParameter(1, to).getResultList();
        List<Purchase> purchases = em.createQuery("select p from Purchase p where p.issueDate <= ?1", Purchase.class)
                .setParameter(1, to).getResultList();

        Map<YearMonth, BigDecimal> debit = new TreeMap<>();
        Map<YearMonth, BigDecimal> credit = new TreeMap<>();
        for (Order o : orders) {
            if (o.getStatus() != OrderStatus.CANCELADO) {
                debit.merge(YearMonth.from(o.getIssueDate()), o.getIgv(), BigDecimal::add);
            }
        }
        for (Purchase p : purchases) {
            if (p.getStatus() != PurchaseStatus.ANULADA && p.getDocumentType() == DocumentType.FACTURA) {
                credit.merge(YearMonth.from(p.getIssueDate()), p.getIgv(), BigDecimal::add);
            }
        }
        // Saldo a favor acumulado antes del mes elegido
        BigDecimal carried = BigDecimal.ZERO;
        TreeSet<YearMonth> months = new TreeSet<>();
        months.addAll(debit.keySet());
        months.addAll(credit.keySet());
        for (YearMonth ym : months) {
            if (!ym.isBefore(period)) {
                break;
            }
            BigDecimal net = debit.getOrDefault(ym, BigDecimal.ZERO).subtract(credit.getOrDefault(ym, BigDecimal.ZERO)).subtract(carried);
            carried = net.signum() < 0 ? net.negate() : BigDecimal.ZERO;
        }

        // ---- ventas del mes
        long count = 0, internal = 0, cancelled = 0;
        BigDecimal sBase = BigDecimal.ZERO, sIgv = BigDecimal.ZERO, sTotal = BigDecimal.ZERO;
        Map<String, long[]> typeCount = new LinkedHashMap<>();
        Map<String, BigDecimal> typeTotal = new LinkedHashMap<>();
        for (Order o : orders) {
            if (o.getIssueDate().isBefore(from)) {
                continue;
            }
            if (o.getStatus() == OrderStatus.CANCELADO) {
                cancelled++;
                continue;
            }
            count++;
            sBase = sBase.add(o.getTaxable());
            sIgv = sIgv.add(o.getIgv());
            sTotal = sTotal.add(o.getTotal());
            String type = o.getDocumentType() != null ? o.getDocumentType().name() : "PEDIDO";
            if (o.getDocumentType() == null || o.getDocumentType() == SaleDocumentType.NOTA_VENTA) {
                internal++;
            }
            typeCount.computeIfAbsent(type, k -> new long[1])[0]++;
            typeTotal.merge(type, o.getTotal(), BigDecimal::add);
        }
        List<SalesLine> byType = typeCount.entrySet().stream()
                .map(e -> new SalesLine(e.getKey(), label(e.getKey()), e.getValue()[0], typeTotal.get(e.getKey())))
                .toList();

        // ---- compras del mes
        long pCount = 0, withCredit = 0;
        BigDecimal pBase = BigDecimal.ZERO, pIgv = BigDecimal.ZERO, pTotal = BigDecimal.ZERO;
        for (Purchase p : purchases) {
            if (p.getIssueDate().isBefore(from) || p.getStatus() == PurchaseStatus.ANULADA) {
                continue;
            }
            pCount++;
            pBase = pBase.add(p.getSubtotal());
            pTotal = pTotal.add(p.getTotal());
            if (p.getDocumentType() == DocumentType.FACTURA) {
                withCredit++;
                pIgv = pIgv.add(p.getIgv());
            }
        }

        SalesSummary salesSummary = new SalesSummary(count, sBase, sIgv, sTotal, byType, internal, cancelled);
        PurchaseSummary purchaseSummary = new PurchaseSummary(pCount, pBase, pIgv, pTotal, withCredit, pCount - withCredit);

        // ---- ingresos del año hasta este mes (topes de cada régimen)
        TaxRegime regime = company.getTaxRegime();
        LocalDate yearStart = LocalDate.of(year, 1, 1);
        BigDecimal yearIncome = BigDecimal.ZERO;
        for (Order o : orders) {
            if (o.getStatus() != OrderStatus.CANCELADO && !o.getIssueDate().isBefore(yearStart)) {
                yearIncome = yearIncome.add(regime == TaxRegime.NRUS ? o.getTotal() : o.getTaxable());
            }
        }
        BigDecimal uit = uit(year);
        String periodLabel = MONTHS[month - 1] + " " + year;
        List<String> warnings = new ArrayList<>();
        List<String> steps = new ArrayList<>();

        if (regime == TaxRegime.NRUS) {
            return nrus(year, month, company, periodLabel, sTotal, pTotal, yearIncome, uit, warnings, steps,
                    salesSummary, purchaseSummary, from, to);
        }

        // ---- IGV: débito − crédito − saldo a favor de meses anteriores
        BigDecimal net = sIgv.subtract(pIgv).subtract(carried);
        BigDecimal igvToPay = net.signum() > 0 ? net : BigDecimal.ZERO;
        BigDecimal nextCredit = net.signum() < 0 ? net.negate() : BigDecimal.ZERO;
        BigDecimal igvRounded = igvToPay.setScale(0, RoundingMode.HALF_UP); // SUNAT redondea a soles

        // ---- renta según el régimen
        BigDecimal rate = regime.incomeTaxRate();
        String note;
        switch (regime) {
            case MYPE -> {
                BigDecimal top = uit.multiply(BigDecimal.valueOf(300));
                if (yearIncome.compareTo(top) > 0) {
                    rate = new BigDecimal("0.015");
                    note = "Tus ingresos del año pasaron las 300 UIT (S/ " + money(top) + "), así que ahora el pago a cuenta es 1.5 %.";
                } else {
                    note = "Pago a cuenta del 1 % porque tus ingresos del año no pasan las 300 UIT (S/ " + money(top) + ").";
                }
                BigDecimal max = uit.multiply(BigDecimal.valueOf(1700));
                if (yearIncome.compareTo(max) > 0) {
                    warnings.add("Pasaste las 1 700 UIT de ingresos en el año (S/ " + money(max)
                            + "): ya no puedes seguir en el Régimen MYPE; pasa al Régimen General.");
                }
            }
            case RER -> {
                note = "En el RER la renta es 1.5 % de tus ingresos del mes y es pago definitivo (no hay declaración anual).";
                if (yearIncome.compareTo(regime.annualLimit()) > 0) {
                    warnings.add("Tus ingresos del año pasaron S/ " + money(regime.annualLimit())
                            + ", el tope del RER: debes pasar al Régimen MYPE o al General.");
                }
            }
            default -> note = "Pago a cuenta del 1.5 %. Si el año pasado tuviste impuesto, tu contador puede usar el coeficiente si es menor.";
        }
        BigDecimal incomeTax = sBase.multiply(rate).setScale(0, RoundingMode.HALF_UP);
        BigDecimal total = igvRounded.add(incomeTax);

        List<Box> boxes = List.of(
                new Box("100", "Ventas netas gravadas (sin IGV)", sBase.setScale(0, RoundingMode.HALF_UP)),
                new Box("107", "Compras netas gravadas (sin IGV, solo facturas)", creditBase(purchases, from).setScale(0, RoundingMode.HALF_UP)),
                new Box("301", "Ingresos netos del mes (renta)", sBase.setScale(0, RoundingMode.HALF_UP)));
        if (internal > 0) {
            warnings.add(internal + " venta(s) del mes salieron con nota de venta o sin comprobante. Igual se suman a tus ingresos aquí; "
                    + "lo correcto es emitirles boleta.");
        }
        if (carried.signum() > 0) {
            warnings.add("Tienes S/ " + money(carried) + " de saldo a favor de IGV de meses anteriores; ya está descontado.");
        }

        steps.add("Entra a SUNAT Operaciones en Línea con tu RUC" + (company.getRuc() == null ? "" : " " + company.getRuc()) + " y tu Clave SOL.");
        steps.add("Ve a «Declaraciones y pagos» → «Declara y paga» → Formulario 621 IGV-Renta mensual.");
        steps.add("Elige el periodo " + periodLabel + ".");
        steps.add("Escribe los montos de las casillas que ves aquí (en soles, sin céntimos). El IGV y la renta los calcula el formulario.");
        steps.add("Revisa que el total a pagar sea S/ " + money(total) + " y paga con tarjeta o con el código NPS en el banco.");
        steps.add("Hazlo en los primeros días hábiles del mes siguiente, según el último dígito de tu RUC (cronograma de SUNAT).");

        return new MonthlyTax(year, month, regime.name(), regime.label(), company.getRuc(), company.getLegalName(),
                "621", true, salesSummary, purchaseSummary,
                sIgv, pIgv, carried, igvRounded, nextCredit, percent(rate), incomeTax, total,
                yearIncome, uit, note, null, null, boxes, steps, warnings, reports.taxBooks(from, to));
    }

    /**
     * Nuevo RUS: no declara IGV ni renta; paga una cuota fija según lo que vendió o compró en el mes
     * (categoría 1: hasta S/ 5 000 → S/ 20; categoría 2: hasta S/ 8 000 → S/ 50).
     */
    private MonthlyTax nrus(int year, int month, Company company, String period, BigDecimal sales, BigDecimal purchases,
                            BigDecimal yearIncome, BigDecimal uit, List<String> warnings, List<String> steps,
                            SalesSummary salesSummary, PurchaseSummary purchaseSummary, LocalDate from, LocalDate to) {
        BigDecimal biggest = sales.max(purchases);
        int category = biggest.compareTo(new BigDecimal("5000")) <= 0 ? 1 : 2;
        BigDecimal quota = category == 1 ? new BigDecimal("20") : new BigDecimal("50");
        if (biggest.compareTo(new BigDecimal("8000")) > 0) {
            warnings.add("Este mes vendiste o compraste más de S/ 8,000, el tope del Nuevo RUS: debes cambiarte al RER o al Régimen MYPE.");
        }
        if (yearIncome.compareTo(TaxRegime.NRUS.annualLimit()) > 0) {
            warnings.add("Tus ventas del año pasaron S/ 96,000, el tope del Nuevo RUS: debes cambiarte de régimen.");
        }
        if (salesSummary.byType().stream().anyMatch(l -> "FACTURA".equals(l.type()))) {
            warnings.add("Hay facturas en el mes, pero en el Nuevo RUS solo se emiten boletas.");
        }
        String note = "Categoría " + category + " porque "
                + (category == 1 ? "lo que vendiste y lo que compraste no pasan S/ 5,000" : "vendiste o compraste más de S/ 5,000")
                + " en el mes. No pagas IGV ni renta aparte: solo esta cuota.";
        steps.add("En el Nuevo RUS no presentas el Formulario 621: solo pagas tu cuota del mes.");
        steps.add("Entra a SUNAT Operaciones en Línea (o a la App SUNAT) con tu RUC" + (company.getRuc() == null ? "" : " " + company.getRuc()) + " y tu Clave SOL.");
        steps.add("Elige «Pago fácil Nuevo RUS» (Formulario 1611), periodo " + period + ", categoría " + category + ".");
        steps.add("Paga S/ " + quota + " con tarjeta, o en el banco dando tu RUC y el periodo.");
        steps.add("Hazlo en los primeros días hábiles del mes siguiente, según el último dígito de tu RUC.");
        List<Box> boxes = List.of(
                new Box("Ventas", "Lo que vendiste en el mes", sales.setScale(0, RoundingMode.HALF_UP)),
                new Box("Compras", "Lo que compraste en el mes", purchases.setScale(0, RoundingMode.HALF_UP)),
                new Box("Categoría", "Tu categoría este mes", BigDecimal.valueOf(category)));
        return new MonthlyTax(year, month, TaxRegime.NRUS.name(), TaxRegime.NRUS.label(), company.getRuc(), company.getLegalName(),
                "1611", false, salesSummary, purchaseSummary,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, quota, yearIncome, uit, note, category, quota,
                boxes, steps, warnings, reports.taxBooks(from, to));
    }

    /** Base de las compras del mes que dan crédito fiscal (solo facturas). */
    private static BigDecimal creditBase(List<Purchase> purchases, LocalDate from) {
        return purchases.stream()
                .filter(p -> !p.getIssueDate().isBefore(from) && p.getStatus() != PurchaseStatus.ANULADA
                        && p.getDocumentType() == DocumentType.FACTURA)
                .map(Purchase::getSubtotal).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static BigDecimal percent(BigDecimal rate) {
        return rate.multiply(BigDecimal.valueOf(100)).stripTrailingZeros();
    }

    private static String money(BigDecimal v) {
        return String.format(java.util.Locale.US, "%,.2f", v);
    }


    private static String label(String type) {
        return switch (type) {
            case "FACTURA" -> "Facturas";
            case "BOLETA" -> "Boletas";
            case "NOTA_VENTA" -> "Notas de venta";
            default -> "Pedidos sin comprobante";
        };
    }
}

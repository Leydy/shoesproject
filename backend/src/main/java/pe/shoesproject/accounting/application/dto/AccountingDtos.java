package pe.shoesproject.accounting.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import pe.shoesproject.accounting.domain.entities.AccountNature;
import pe.shoesproject.accounting.domain.entities.AccountType;
import pe.shoesproject.accounting.domain.entities.EntryOrigin;
import pe.shoesproject.accounting.domain.entities.EntryStatus;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** DTOs de plan contable, asientos, libros y estados financieros. */
public final class AccountingDtos {

    private AccountingDtos() {
    }

    // ------------------------------------------------------------ plan contable

    public record AccountResponse(Long id, String code, String name, AccountType type, AccountNature nature, int level,
                                  String parentCode, boolean acceptsEntries, boolean active, boolean hasMovements) {
    }

    public record AccountRequest(
            @NotBlank @Pattern(regexp = "\\d{2,10}", message = "solo dígitos (2 a 10)") String code,
            @NotBlank @Size(max = 150) String name,
            @NotNull AccountType type,
            @NotNull AccountNature nature,
            @NotNull Boolean acceptsEntries,
            Boolean active) {
    }

    // ------------------------------------------------------------ asientos

    public record EntryLineResponse(int lineNo, String accountCode, String accountName, BigDecimal debit, BigDecimal credit,
                                    String description) {
    }

    public record EntryResponse(Long id, String number, LocalDate date, String period, String description, EntryOrigin origin,
                                String sourceRef, EntryStatus status, BigDecimal totalDebit, BigDecimal totalCredit,
                                String reversalOf, String createdBy, LocalDateTime createdAt, List<EntryLineResponse> lines) {
    }

    public record ManualLine(@NotBlank String accountCode,
                             @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal debit,
                             @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal credit,
                             @Size(max = 255) String description) {
    }

    public record ManualEntryRequest(@NotNull LocalDate date, @NotBlank @Size(max = 255) String description,
                                     @NotNull @Size(min = 2, max = 50) List<@Valid ManualLine> lines) {
    }

    public record ReverseRequest(@Size(max = 200) String reason) {
    }

    // ------------------------------------------------------------ libro mayor

    public record LedgerLine(LocalDate date, String entryNumber, Long entryId, String description, String accountCode,
                             BigDecimal debit, BigDecimal credit, BigDecimal balance) {
    }

    public record Ledger(String accountCode, String accountName, AccountNature nature, LocalDate from, LocalDate to,
                         BigDecimal openingBalance, List<LedgerLine> lines, BigDecimal totalDebit, BigDecimal totalCredit,
                         BigDecimal closingBalance) {
    }

    // ------------------------------------------------------------ balance de comprobación

    public record TrialRow(String code, String name, BigDecimal debit, BigDecimal credit, BigDecimal debitBalance,
                           BigDecimal creditBalance) {
    }

    public record TrialBalance(LocalDate from, LocalDate to, int level, List<TrialRow> rows, BigDecimal totalDebit,
                               BigDecimal totalCredit, BigDecimal totalDebitBalance, BigDecimal totalCreditBalance,
                               boolean balanced) {
    }

    // ------------------------------------------------------------ estados financieros

    public record StatementRow(String code, String name, BigDecimal amount) {
    }

    public record IncomeStatement(LocalDate from, LocalDate to, BigDecimal sales, BigDecimal costOfSales,
                                  BigDecimal grossProfit, List<StatementRow> expenses, BigDecimal totalExpenses,
                                  List<StatementRow> otherIncome, BigDecimal totalOtherIncome, BigDecimal profitBeforeTax,
                                  BigDecimal grossMarginPercent) {
    }

    public record BalanceSheet(LocalDate to, List<StatementRow> assets, BigDecimal totalAssets,
                               List<StatementRow> liabilities, BigDecimal totalLiabilities,
                               List<StatementRow> equity, BigDecimal periodResult, BigDecimal totalEquity,
                               BigDecimal totalLiabilitiesAndEquity, boolean balanced) {
    }

    // ------------------------------------------------------------ registros de ventas y compras

    public record SalesRegisterRow(LocalDate date, String code, String customerDocument, String customerName,
                                   BigDecimal base, BigDecimal igv, BigDecimal total, String status, String condition,
                                   String documentType) {
    }

    public record PurchaseRegisterRow(LocalDate date, String code, String documentType, String documentNumber,
                                      String supplierDocument, String supplierName, BigDecimal base, BigDecimal igv,
                                      BigDecimal total, String status) {
    }

    public record TaxBooks(LocalDate from, LocalDate to,
                           List<SalesRegisterRow> sales, BigDecimal salesBase, BigDecimal salesIgv, BigDecimal salesTotal,
                           List<PurchaseRegisterRow> purchases, BigDecimal purchasesBase, BigDecimal purchasesIgv,
                           BigDecimal purchasesTotal, BigDecimal igvPayable) {
    }
}

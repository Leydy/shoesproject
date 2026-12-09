package pe.shoesproject.accounting.domain.services;

import pe.shoesproject.purchasing.domain.entities.PaymentMethod;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** Cuentas PCGE que usan los asientos automáticos. */
public final class AccountCodes {

    public static final String CASH = "1011";
    public static final String BANK = "1041";
    public static final String RECEIVABLE = "1212";
    public static final String MERCHANDISE = "2011";
    public static final String IGV = "40111";
    public static final String PAYABLE = "4212";
    public static final String CAPITAL = "5011";
    public static final String PURCHASES = "6011";
    public static final String INVENTORY_CHANGE = "6111";
    public static final String INVENTORY_SHRINKAGE = "6591";
    public static final String CASH_SHORTAGE = "6592";
    public static final String COST_OF_SALES = "6911";
    public static final String SALES = "70111";
    public static final String INVENTORY_SURPLUS = "7591";
    public static final String CASH_SURPLUS = "7592";
    public static final String OTHER_INCOME = "7599";
    public static final String CHARGES_ALLOCATED = "7911";
    public static final String ADMIN_EXPENSES = "94";
    public static final String SELLING_EXPENSES = "95";

    public static final BigDecimal IGV_RATE = new BigDecimal("0.18");

    private AccountCodes() {
    }

    /** Efectivo va a Caja; transferencias, Yape, tarjeta, etc. a Cuentas corrientes. */
    public static String forMethod(PaymentMethod method) {
        return method == PaymentMethod.EFECTIVO ? CASH : BANK;
    }

    /** Base imponible de un importe con IGV incluido. */
    public static BigDecimal baseFromGross(BigDecimal gross) {
        return gross.divide(BigDecimal.ONE.add(IGV_RATE), 2, RoundingMode.HALF_UP);
    }

    public static BigDecimal igvOf(BigDecimal base) {
        return base.multiply(IGV_RATE).setScale(2, RoundingMode.HALF_UP);
    }
}

package pe.shoesproject.store.domain.services;

import pe.shoesproject.platform.domain.entities.Company;

import java.util.List;

/** Datos públicos de la tienda de la empresa actual (vitrina, chatbot, comprobantes). */
public record StoreProfile(String name, String legalName, String ruc, String slogan, String whatsapp, String phone,
                           String email, String address, String hours, List<String> paymentMethods, String shipping,
                           int reservationHours) {

    public static StoreProfile of(Company c) {
        return new StoreProfile(c.getTradeName(), c.getLegalName(), c.getRuc(), orEmpty(c.getSlogan()),
                orEmpty(c.getWhatsapp()), orEmpty(c.getPhone()), orEmpty(c.getEmail()), orEmpty(c.getAddress()),
                orEmpty(c.getHours()), c.paymentMethodList(), orEmpty(c.getShipping()), c.getReservationHours());
    }

    private static String orEmpty(String s) {
        return s == null ? "" : s;
    }
}

package pe.shoesproject.store.application.dto;

import jakarta.validation.constraints.Size;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.store.application.dto.StoreDtos.ReservationResponse;

import java.math.BigDecimal;
import java.util.List;

/** Chatbot de ventas guiado (sin IA): una vuelta de conversación por petición. */
public final class SalesChatDtos {

    private SalesChatDtos() {
    }

    /** Tipos de mensaje que devuelve el bot. */
    public static final String TEXT = "TEXT";
    public static final String PRODUCTS = "PRODUCTS";
    public static final String CART = "CART";
    public static final String SUMMARY = "SUMMARY";
    public static final String CONFIRMATION = "CONFIRMATION";

    /**
     * Lo que escribe o elige el cliente. Sin {@code sessionId} se abre una conversación nueva; con el mensaje
     * vacío se repite la pregunta del paso actual (al recargar la página).
     */
    public record ChatTurnRequest(@Size(max = 40) String sessionId, @Size(max = 300) String message) {
    }

    /** Botón de respuesta rápida: se muestra {@code label} y se envía {@code value}. */
    public record ChatOption(String label, String value) {
    }

    public record CartLine(Long baleId, String code, String name, String imageUrl, int quantity, int stock,
                           BigDecimal unitPrice, BigDecimal total) {
    }

    public record Cart(List<CartLine> items, int units, BigDecimal total) {
    }

    public record ChatCustomer(String fullName, String documentNumber, String phone) {
    }

    /**
     * Respuesta del bot.
     *
     * @param state       paso de la conversación (MENU, CATALOGO, CANTIDAD, …)
     * @param type        TEXT, PRODUCTS, CART, SUMMARY o CONFIRMATION
     * @param input       qué se espera escribir: TEXT, NUMBER o TEL (para el teclado del celular)
     * @param reservation la reserva creada, solo al confirmar
     */
    public record ChatTurn(String sessionId, String state, String type, String text, List<ChatOption> options,
                           List<BaleResponseDto> products, Cart cart, ChatCustomer customer,
                           ReservationResponse reservation, String input) {
    }
}

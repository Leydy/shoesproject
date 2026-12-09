package pe.shoesproject.store.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.store.domain.entities.InquiryStatus;
import pe.shoesproject.store.domain.entities.ReservationStatus;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/** DTOs de la tienda en línea (pedidos web, reservas, consultas, seguimiento, chatbot). */
public final class StoreDtos {

    private StoreDtos() {
    }

    /** Límite de unidades por fardo en un pedido web (evita vaciar el stock con pedidos falsos). */
    public static final int MAX_WEB_QTY = 20;
    public static final int MAX_RESERVATION_QTY = 5;

    // ------------------------------------------------------------ pedido web (carrito)

    public record CustomerInfo(
            @NotBlank @Size(max = 150) String fullName,
            @NotBlank @Pattern(regexp = "\\d{8}|\\d{11}", message = "DNI (8 dígitos) o RUC (11 dígitos)") String documentNumber,
            @NotBlank @Pattern(regexp = "[0-9+ ]{6,20}", message = "teléfono no válido") String phone,
            @Email @Size(max = 150) String email,
            @Size(max = 255) String address) {
    }

    public record CheckoutRequest(
            @NotNull @Valid CustomerInfo customer,
            @Size(max = 500) String notes,
            @NotEmpty @Size(max = 30) List<@Valid CartItem> items) {
    }

    public record CartItem(@NotNull Long baleId, @NotNull @Min(1) @Max(MAX_WEB_QTY) Integer quantity) {
    }

    // ------------------------------------------------------------ reservas

    public record ReservationRequest(
            @NotNull Long baleId,
            @NotNull @Min(1) @Max(MAX_RESERVATION_QTY) Integer quantity,
            @NotNull @Valid CustomerInfo customer,
            @Size(max = 500) String notes) {
    }

    public record ReservationResponse(
            Long id, String code, Long baleId, String baleCode, String baleName, Integer quantity,
            BigDecimal unitPrice, BigDecimal total, String customerName, String documentNumber, String phone,
            String email, String notes, ReservationStatus status, LocalDateTime expiresAt, String orderCode,
            LocalDateTime createdAt, List<ReservationLine> items) {
    }

    /** Producto de una reserva. */
    public record ReservationLine(Long baleId, String baleCode, String baleName, String imageUrl, Integer quantity,
                                  BigDecimal unitPrice, BigDecimal total) {
    }

    // ------------------------------------------------------------ consultas

    public record InquiryRequest(
            @NotBlank @Size(max = 150) String name,
            @NotBlank @Email @Size(max = 150) String email,
            @Size(max = 30) String phone,
            Long baleId,
            @NotBlank @Size(min = 5, max = 2000) String message) {
    }

    public record InquiryResponse(
            Long id, String code, String name, String email, String phone, Long baleId, String baleCode,
            String baleName, String message, InquiryStatus status, String answer, LocalDateTime answeredAt,
            LocalDateTime createdAt) {
    }

    public record AnswerRequest(@NotBlank @Size(max = 2000) String answer) {
    }

    // ------------------------------------------------------------ seguimiento

    /** Resultado de buscar un código (pedido PED-, reserva RES- o consulta CON-). */
    public record Tracking(
            String type, String code, String status, LocalDateTime createdAt, LocalDateTime expiresAt,
            BigDecimal total, List<String> lines, String message, String answer, List<String> steps) {
    }

    // ------------------------------------------------------------ información y chatbot

    public record StoreInfo(
            String name, String slogan, String whatsapp, String phone, String email, String address, String hours,
            List<String> paymentMethods, String shipping, int reservationHours, int maxWebQuantity,
            int maxReservationQuantity, String legalName, String ruc) {
    }

    public record ChatRequest(@NotBlank @Size(max = 500) String message) {
    }

    /** Respuesta del asistente: texto, fardos sugeridos y atajos para seguir conversando. */
    public record ChatResponse(String reply, List<BaleResponseDto> bales, List<String> suggestions, String link) {
    }
}

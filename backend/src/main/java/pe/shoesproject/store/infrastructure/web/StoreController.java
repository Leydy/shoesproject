package pe.shoesproject.store.infrastructure.web;

import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.store.application.dto.StoreDtos.*;
import pe.shoesproject.store.domain.services.ChatbotService;
import pe.shoesproject.store.domain.services.StoreService;

/** API pública de la tienda en línea (sin login). */
@Path("/api/v1/store")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@PermitAll
@Tag(name = "Tienda en línea")
public class StoreController {

    @Inject
    StoreService service;

    @Inject
    ChatbotService chatbot;

    @Inject
    pe.shoesproject.store.domain.services.SalesChatService salesChat;

    @GET
    @Path("/info")
    public ApiResponse<StoreInfo> info() {
        return ApiResponse.success("Tienda", service.info());
    }

    /** Confirma el carrito: crea un pedido WEB en estado PENDIENTE. */
    @POST
    @Path("/orders")
    public Response checkout(@Valid CheckoutRequest dto) {
        OrderResponseDto order = service.checkout(dto);
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Pedido registrado", order))
                .build();
    }

    @POST
    @Path("/reservations")
    public Response reserve(@Valid ReservationRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Reserva registrada", service.reserve(dto)))
                .build();
    }

    @POST
    @Path("/inquiries")
    public Response ask(@Valid InquiryRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Consulta enviada", service.ask(dto)))
                .build();
    }

    /** Seguimiento: código PED-/RES-/CON- + DNI/RUC (o correo para consultas). */
    @GET
    @Path("/track")
    public ApiResponse<Tracking> track(@QueryParam("code") String code, @QueryParam("key") String key) {
        return ApiResponse.success("Seguimiento", service.track(code, key));
    }

    @POST
    @Path("/chat")
    public ApiResponse<ChatResponse> chat(@Valid ChatRequest dto) {
        return ApiResponse.success("Asistente", chatbot.reply(dto.message()));
    }

    /** Chatbot de ventas guiado: una vuelta de conversación (estado y pedido en curso guardados por sesión). */
    @POST
    @Path("/chat/session")
    public ApiResponse<pe.shoesproject.store.application.dto.SalesChatDtos.ChatTurn> salesChat(
            @Valid pe.shoesproject.store.application.dto.SalesChatDtos.ChatTurnRequest dto) {
        return ApiResponse.success("Asistente de ventas", salesChat.handle(dto.sessionId(), dto.message()));
    }
}

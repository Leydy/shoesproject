package pe.shoesproject.store.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.store.application.dto.StoreDtos.AnswerRequest;
import pe.shoesproject.store.application.dto.StoreDtos.InquiryResponse;
import pe.shoesproject.store.application.dto.StoreDtos.ReservationResponse;
import pe.shoesproject.store.domain.entities.InquiryStatus;
import pe.shoesproject.store.domain.entities.ReservationStatus;
import pe.shoesproject.store.domain.services.StoreService;

import java.util.List;

/** Gestión desde el panel de las reservas y consultas que llegan por la tienda. */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
@Tag(name = "Reservas y consultas")
public class StoreAdminController {

    @Inject
    StoreService service;

    @GET
    @Path("/reservations")
    public ApiResponse<List<ReservationResponse>> reservations(@QueryParam("status") ReservationStatus status) {
        return ApiResponse.success("Reservas", service.reservations(status));
    }

    @GET
    @Path("/reservations/{id}")
    public ApiResponse<ReservationResponse> reservation(@PathParam("id") Long id) {
        return ApiResponse.success("Reserva", service.reservation(id));
    }

    @POST
    @Path("/reservations/{id}/cancel")
    public ApiResponse<ReservationResponse> cancel(@PathParam("id") Long id) {
        return ApiResponse.success("Reserva cancelada", service.cancelReservation(id));
    }

    @POST
    @Path("/reservations/{id}/convert")
    public ApiResponse<ReservationResponse> convert(@PathParam("id") Long id) {
        return ApiResponse.success("Reserva convertida en pedido", service.convertReservation(id));
    }

    @GET
    @Path("/inquiries")
    public ApiResponse<List<InquiryResponse>> inquiries(@QueryParam("status") InquiryStatus status) {
        return ApiResponse.success("Consultas", service.inquiries(status));
    }

    @PUT
    @Path("/inquiries/{id}/answer")
    public ApiResponse<InquiryResponse> answer(@PathParam("id") Long id, @Valid AnswerRequest dto) {
        return ApiResponse.success("Consulta respondida", service.answer(id, dto));
    }

    @POST
    @Path("/inquiries/{id}/close")
    public ApiResponse<InquiryResponse> close(@PathParam("id") Long id) {
        return ApiResponse.success("Consulta cerrada", service.close(id));
    }
}

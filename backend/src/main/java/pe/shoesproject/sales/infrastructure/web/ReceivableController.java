package pe.shoesproject.sales.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.application.dto.ReceivableDtos.ReceiptRequest;
import pe.shoesproject.sales.application.dto.ReceivableDtos.ReceiptResponse;
import pe.shoesproject.sales.application.dto.ReceivableDtos.Receivables;
import pe.shoesproject.sales.domain.services.ReceivableService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.time.LocalDate;
import java.util.List;

/** Cobranzas y cuentas por cobrar. */
@Path("/api/v1/receivables")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
@Tag(name = "Cobranzas")
public class ReceivableController {

    @Inject
    ReceivableService service;

    @POST
    @Path("/orders/{id}/receipts")
    public ApiResponse<OrderResponseDto> collect(@PathParam("id") Long id, @Valid ReceiptRequest dto) {
        return ApiResponse.success("Cobro registrado", service.collect(id, dto));
    }

    @GET
    @Path("/orders/{id}/receipts")
    public ApiResponse<List<ReceiptResponse>> receiptsOf(@PathParam("id") Long id) {
        return ApiResponse.success("Cobros del pedido", service.receiptsOf(id));
    }

    @POST
    @Path("/receipts/{id}/void")
    public ApiResponse<OrderResponseDto> voidReceipt(@PathParam("id") Long id) {
        return ApiResponse.success("Cobro anulado", service.voidReceipt(id));
    }

    @GET
    @Path("/receipts")
    public ApiResponse<List<ReceiptResponse>> receipts(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Cobros", service.receipts(from, to));
    }

    @GET
    public ApiResponse<Receivables> receivables() {
        return ApiResponse.success("Cuentas por cobrar", service.receivables());
    }
}

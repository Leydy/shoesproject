package pe.shoesproject.purchasing.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.purchasing.application.dto.PurchasingDtos.*;
import pe.shoesproject.purchasing.domain.entities.PaymentCondition;
import pe.shoesproject.purchasing.domain.entities.PurchaseStatus;
import pe.shoesproject.purchasing.domain.services.PurchasingService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.time.LocalDate;
import java.util.List;

/** Proveedores, compras, pagos y cuentas por pagar (solo ADMIN). */
@Path("/api/v1")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Compras y proveedores")
public class PurchasingController {

    @Inject
    PurchasingService service;

    // ---- proveedores
    @GET
    @Path("/suppliers")
    public ApiResponse<List<SupplierResponse>> suppliers(@QueryParam("q") String q) {
        return ApiResponse.success("Proveedores", service.findSuppliers(q));
    }

    @POST
    @Path("/suppliers")
    public Response createSupplier(@Valid SupplierRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Proveedor creado", service.saveSupplier(null, dto))).build();
    }

    @PUT
    @Path("/suppliers/{id}")
    public ApiResponse<SupplierResponse> updateSupplier(@PathParam("id") Long id, @Valid SupplierRequest dto) {
        return ApiResponse.success("Proveedor actualizado", service.saveSupplier(id, dto));
    }

    @DELETE
    @Path("/suppliers/{id}")
    public ApiResponse<Void> deleteSupplier(@PathParam("id") Long id) {
        service.deleteSupplier(id);
        return ApiResponse.success("Proveedor eliminado", null);
    }

    // ---- compras
    @GET
    @Path("/purchases")
    public ApiResponse<List<PurchaseResponse>> purchases(
            @QueryParam("supplierId") Long supplierId, @QueryParam("status") PurchaseStatus status,
            @QueryParam("condition") PaymentCondition condition,
            @QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Compras", service.findPurchases(supplierId, status, condition, from, to));
    }

    @GET
    @Path("/purchases/{id}")
    public ApiResponse<PurchaseResponse> purchase(@PathParam("id") Long id) {
        return ApiResponse.success("Compra", service.findPurchase(id));
    }

    @POST
    @Path("/purchases")
    public Response create(@Valid PurchaseRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Compra registrada", service.create(dto))).build();
    }

    @POST
    @Path("/purchases/{id}/void")
    public ApiResponse<PurchaseResponse> voidPurchase(@PathParam("id") Long id) {
        return ApiResponse.success("Compra anulada", service.voidPurchase(id));
    }

    // ---- pagos
    @POST
    @Path("/purchases/{id}/payments")
    public ApiResponse<PurchaseResponse> pay(@PathParam("id") Long id, @Valid PaymentRequest dto) {
        return ApiResponse.success("Pago registrado", service.pay(id, dto));
    }

    @POST
    @Path("/supplier-payments/{id}/void")
    public ApiResponse<PurchaseResponse> voidPayment(@PathParam("id") Long id) {
        return ApiResponse.success("Pago anulado", service.voidPayment(id));
    }

    @GET
    @Path("/supplier-payments")
    public ApiResponse<List<PaymentResponse>> payments(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Pagos a proveedores", service.findPayments(from, to));
    }

    // ---- cuentas por pagar
    @GET
    @Path("/payables")
    public ApiResponse<Payables> payables() {
        return ApiResponse.success("Cuentas por pagar", service.payables());
    }

    /** Calendario de cuotas pendientes a proveedores. */
    @GET
    @Path("/payables/schedule")
    public ApiResponse<List<ScheduledInstallment>> schedule() {
        return ApiResponse.success("Cuotas por pagar", service.schedule());
    }
}

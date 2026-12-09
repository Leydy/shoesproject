package pe.shoesproject.purchasing.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.purchasing.application.dto.PurchasingDtos.*;
import pe.shoesproject.purchasing.domain.entities.DocumentType;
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
    pe.shoesproject.shared.lookup.DocumentLookupService lookup;

    @Inject
    PurchasingService service;

    // ---- proveedores
    @GET
    @Path("/suppliers")
    public ApiResponse<List<SupplierResponse>> suppliers(@QueryParam("q") String q) {
        return ApiResponse.success("Proveedores", service.findSuppliers(q));
    }

    /** Lista paginada con filtros: q, type (RUC|DNI), active, condition (CONTADO|CREDITO), rango de días de crédito,
     *  balance y purchases (WITH|WITHOUT); sort (name|documentNumber|creditDays|createdAt) y dir (asc|desc). */
    @GET
    @Path("/suppliers/page")
    public ApiResponse<pe.shoesproject.shared.response.PageResponse<SupplierResponse>> supplierPage(
            @QueryParam("q") String q, @QueryParam("type") String type, @QueryParam("active") Boolean active,
            @QueryParam("condition") String condition, @QueryParam("minCreditDays") Integer minCreditDays,
            @QueryParam("maxCreditDays") Integer maxCreditDays, @QueryParam("balance") String balance,
            @QueryParam("purchases") String purchases,
            @QueryParam("page") @DefaultValue("0") int page, @QueryParam("size") @DefaultValue("10") int size,
            @QueryParam("sort") @DefaultValue("name") String sort, @QueryParam("dir") @DefaultValue("asc") String dir) {
        var filter = new PurchasingService.SupplierFilter(q, type, active, condition, minCreditDays, maxCreditDays, balance, purchases);
        return ApiResponse.success("Proveedores", service.pageSuppliers(filter, page, size, sort, dir));
    }

    @GET
    @Path("/suppliers/stats")
    public ApiResponse<SupplierStats> supplierStats() {
        return ApiResponse.success("Indicadores de proveedores", service.supplierStats());
    }

    /** Verifica un RUC/DNI: formato, dígito verificador y si ya existe en la empresa. */
    /**
     * Busca un proveedor por RUC/DNI: en la base local y, si no está, en SUNAT (y lo registra).
     * Si tampoco está en SUNAT, found=false y la pantalla abre el formulario de agregar.
     */
    @POST
    @Path("/suppliers/lookup/{document}")
    @Consumes(MediaType.WILDCARD)
    public ApiResponse<pe.shoesproject.shared.lookup.LookupResult<SupplierResponse>> lookupSupplier(@PathParam("document") String document) {
        var r = lookup.supplier(document);
        return ApiResponse.success(r.message(), r);
    }

    @GET
    @Path("/suppliers/check-document")
    public ApiResponse<DocumentCheck> checkDocument(@QueryParam("documentNumber") String documentNumber,
                                                   @QueryParam("excludeId") Long excludeId) {
        return ApiResponse.success("Verificación", service.checkSupplierDocument(documentNumber, excludeId));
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
    @Path("/purchases/page")
    public ApiResponse<PurchasePage> purchasePage(
            @QueryParam("q") String q, @QueryParam("supplierId") Long supplierId, @QueryParam("status") PurchaseStatus status,
            @QueryParam("condition") PaymentCondition condition, @QueryParam("documentType") DocumentType documentType,
            @QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to, @QueryParam("due") String due,
            @QueryParam("minTotal") java.math.BigDecimal minTotal, @QueryParam("maxTotal") java.math.BigDecimal maxTotal,
            @QueryParam("balance") String balance, @QueryParam("baleId") Long baleId,
            @QueryParam("paymentMethodId") Long paymentMethodId, @QueryParam("lot") String lot,
            @QueryParam("page") @DefaultValue("0") int page, @QueryParam("size") @DefaultValue("10") int size,
            @QueryParam("sort") @DefaultValue("issueDate") String sort, @QueryParam("dir") @DefaultValue("desc") String dir) {
        var filter = new PurchasingService.PurchaseFilter(q, supplierId, status, condition, documentType, from, to, due,
                minTotal, maxTotal, balance, baleId, paymentMethodId, lot);
        return ApiResponse.success("Compras", service.pagePurchases(filter, page, size, sort, dir));
    }

    @GET
    @Path("/purchases/stats")
    public ApiResponse<PurchaseStats> purchaseStats() {
        return ApiResponse.success("Indicadores de compras", service.purchaseStats());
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

    /** Pago de una compra con varias formas de pago a la vez. */
    @POST
    @Path("/purchases/{id}/payments/split")
    public ApiResponse<PurchaseResponse> payMany(@PathParam("id") Long id, @Valid SupplierPayRequest dto) {
        return ApiResponse.success("Pago registrado", service.payMany(id, dto));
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
    /** Pago a un proveedor con varias formas de pago; se aplica a sus cuotas de la más antigua a la más nueva. */
    @POST
    @Path("/suppliers/{id}/payments")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response paySupplier(@PathParam("id") Long id, @Valid SupplierPayRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Pago registrado", service.paySupplier(id, dto))).build();
    }

    /** Estado de cuenta en dos columnas (deudas y pagos), con saldo inicial, final y días de atraso. */
    @GET
    @Path("/payables/ledger")
    public ApiResponse<Ledger> ledger(@QueryParam("supplierId") Long supplierId, @QueryParam("from") LocalDate from,
                                      @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Estado de cuenta", service.ledger(supplierId, from, to));
    }

    @GET
    @Path("/payables/schedule")
    public ApiResponse<List<ScheduledInstallment>> schedule() {
        return ApiResponse.success("Cuotas por pagar", service.schedule());
    }
}

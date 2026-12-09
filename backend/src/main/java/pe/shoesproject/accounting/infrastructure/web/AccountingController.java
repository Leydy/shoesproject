package pe.shoesproject.accounting.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.accounting.application.dto.AccountingDtos.*;
import pe.shoesproject.accounting.domain.entities.EntryOrigin;
import pe.shoesproject.accounting.domain.services.AccountingReportService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.time.LocalDate;
import java.util.List;

/** Plan contable, asientos, libros y estados financieros (solo ADMIN). */
@Path("/api/v1/accounting")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Contabilidad")
public class AccountingController {

    @Inject
    AccountingReportService service;

    // ---- plan contable
    @GET
    @Path("/accounts")
    public ApiResponse<List<AccountResponse>> accounts() {
        return ApiResponse.success("Plan contable", service.accounts());
    }

    @POST
    @Path("/accounts")
    public Response createAccount(@Valid AccountRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Cuenta creada", service.saveAccount(null, dto))).build();
    }

    @PUT
    @Path("/accounts/{id}")
    public ApiResponse<AccountResponse> updateAccount(@PathParam("id") Long id, @Valid AccountRequest dto) {
        return ApiResponse.success("Cuenta actualizada", service.saveAccount(id, dto));
    }

    @DELETE
    @Path("/accounts/{id}")
    public ApiResponse<Void> deleteAccount(@PathParam("id") Long id) {
        service.deleteAccount(id);
        return ApiResponse.success("Cuenta eliminada", null);
    }

    // ---- asientos / libro diario
    @GET
    @Path("/entries")
    public ApiResponse<List<EntryResponse>> journal(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to,
                                                    @QueryParam("origin") EntryOrigin origin) {
        return ApiResponse.success("Libro diario", service.journal(from, to, origin));
    }

    @GET
    @Path("/entries/{id}")
    public ApiResponse<EntryResponse> entry(@PathParam("id") Long id) {
        return ApiResponse.success("Asiento", service.entry(id));
    }

    @POST
    @Path("/entries")
    public Response manual(@Valid ManualEntryRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Asiento registrado", service.manual(dto))).build();
    }

    @POST
    @Path("/entries/{id}/reverse")
    public ApiResponse<EntryResponse> reverse(@PathParam("id") Long id, @Valid ReverseRequest dto) {
        return ApiResponse.success("Asiento extornado", service.reverse(id, dto != null ? dto.reason() : null));
    }

    // ---- libros y estados
    @GET
    @Path("/ledger/{code}")
    public ApiResponse<Ledger> ledger(@PathParam("code") String code, @QueryParam("from") LocalDate from,
                                      @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Libro mayor", service.ledger(code, from, to));
    }

    @GET
    @Path("/trial-balance")
    public ApiResponse<TrialBalance> trialBalance(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to,
                                                  @QueryParam("level") @DefaultValue("2") int level) {
        return ApiResponse.success("Balance de comprobación", service.trialBalance(from, to, level));
    }

    @GET
    @Path("/income-statement")
    public ApiResponse<IncomeStatement> incomeStatement(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Estado de resultados", service.incomeStatement(from, to));
    }

    @GET
    @Path("/balance-sheet")
    public ApiResponse<BalanceSheet> balanceSheet(@QueryParam("to") LocalDate to) {
        return ApiResponse.success("Estado de situación financiera", service.balanceSheet(to));
    }

    @GET
    @Path("/tax-books")
    public ApiResponse<TaxBooks> taxBooks(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Registros de ventas y compras", service.taxBooks(from, to));
    }
}

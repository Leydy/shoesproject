package pe.shoesproject.catalog.infrastructure.web;

import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import org.jboss.resteasy.reactive.RestForm;
import org.jboss.resteasy.reactive.multipart.FileUpload;
import pe.shoesproject.catalog.application.dto.BaleImageDto;
import pe.shoesproject.catalog.application.dto.BaleRequestDto;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.catalog.domain.entities.BaleGrade;
import pe.shoesproject.catalog.domain.services.BaleService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.shared.response.PageResponse;

/** Fardos. Las consultas son públicas (vitrina de la tienda); la edición es solo del ADMIN. */
@Path("/api/v1/bales")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Fardos")
public class BaleController {

    @Inject
    BaleService service;

    @GET
    @PermitAll
    public ApiResponse<PageResponse<BaleResponseDto>> search(
            @QueryParam("q") String q,
            @QueryParam("categoryId") Long categoryId,
            @QueryParam("grade") BaleGrade grade,
            @QueryParam("active") @DefaultValue("false") boolean onlyActive,
            @QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size) {
        var found = service.search(q, categoryId, grade, onlyActive, page, Math.min(size, 500));
        return ApiResponse.success("Fardos", new PageResponse<>(withStorePrices(found.content()), found.page(), found.size(),
                found.totalElements(), found.totalPages()));
    }

    @Inject
    pe.shoesproject.pricing.domain.services.PriceListService priceLists;

    @Inject
    pe.shoesproject.catalog.domain.repositories.BaleRepository bales;

    /** Agrega el precio de la tienda (el más caro asignado hoy) y el más bajo. */
    private java.util.List<BaleResponseDto> withStorePrices(java.util.List<BaleResponseDto> list) {
        if (list.isEmpty()) return list;
        var entities = bales.list("id in ?1", list.stream().map(BaleResponseDto::id).toList());
        var prices = priceLists.storePrices(entities);
        return list.stream().map(b -> {
            var r = prices.get(b.id());
            return r == null ? b : b.withStorePrices(r[0], r[1]);
        }).toList();
    }

    @Inject
    pe.shoesproject.catalog.domain.services.BaleListService list;

    /**
     * Lista paginada del panel con filtros: q, categoryId, grade, active, stock (IN|OUT|LOW en la sucursal actual),
     * tax (afectación IGV) y lots; sort (name|code|price|stock|category|createdAt) y dir.
     */
    @GET
    @Path("/page")
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<PageResponse<BaleResponseDto>> page(
            @QueryParam("q") String q, @QueryParam("categoryId") Long categoryId, @QueryParam("grade") BaleGrade grade,
            @QueryParam("active") Boolean active, @QueryParam("stock") String stock, @QueryParam("tax") String tax,
            @QueryParam("lots") Boolean lots,
            @QueryParam("page") @DefaultValue("0") int page, @QueryParam("size") @DefaultValue("10") int size,
            @QueryParam("sort") @DefaultValue("name") String sort, @QueryParam("dir") @DefaultValue("asc") String dir) {
        var f = new pe.shoesproject.catalog.domain.services.BaleListService.BaleFilter(q, categoryId, grade, active, stock, tax, lots);
        return ApiResponse.success("Fardos", list.page(f, page, size, sort, dir));
    }

    /** Indicadores de la lista de fardos (stock de la sucursal actual). */
    @GET
    @Path("/stats")
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<pe.shoesproject.catalog.domain.services.BaleListService.BaleStats> stats() {
        return ApiResponse.success("Indicadores de fardos", list.stats());
    }

    /** Lo escaneado con la lectora: código de barras, código del fardo o código de lote. */
    @GET
    @Path("/scan/{code}")
    @jakarta.annotation.security.RolesAllowed({"ADMIN", "VENDEDOR"})
    public ApiResponse<BaleService.ScanResult> scan(@PathParam("code") String code) {
        return ApiResponse.success("Encontrado", service.scan(code));
    }

    @GET
    @Path("/{id}")
    @PermitAll
    public ApiResponse<BaleResponseDto> get(@PathParam("id") Long id) {
        return ApiResponse.success("Fardo", withStorePrices(java.util.List.of(service.findById(id))).get(0));
    }

    @POST
    @RolesAllowed(Roles.ADMIN)
    public Response create(@Valid BaleRequestDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Fardo creado", service.create(dto)))
                .build();
    }

    @PUT
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<BaleResponseDto> update(@PathParam("id") Long id, @Valid BaleRequestDto dto) {
        return ApiResponse.success("Fardo actualizado", service.update(id, dto));
    }

    @DELETE
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        service.delete(id);
        return ApiResponse.success("Fardo eliminado", null);
    }

    // ---- Galería de imágenes (URL externa o archivo subido; la primera es la principal) ----

    @Inject
    pe.shoesproject.catalog.domain.services.BaleImageService images;

    /** Imágenes de todos los fardos (fardo → URLs en orden). Pública: la vitrina muestra varias fotos por tarjeta. */
    @GET
    @Path("/gallery")
    @PermitAll
    public ApiResponse<java.util.Map<Long, java.util.List<String>>> gallery() {
        return ApiResponse.success("Galería", images.gallery());
    }

    /** Imágenes del fardo en orden (pública: la usa la ficha de la tienda). */
    @GET
    @Path("/{id}/images")
    @PermitAll
    public ApiResponse<java.util.List<BaleImageDto>> images(@PathParam("id") Long id) {
        return ApiResponse.success("Imágenes", images.list(id));
    }

    /** Sube una o varias imágenes (campo multipart {@code files}): JPG, PNG, WEBP o GIF de hasta 5 MB, máximo 12 por fardo. */
    @POST
    @Path("/{id}/images/upload")
    @Consumes(MediaType.MULTIPART_FORM_DATA)
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<java.util.List<BaleImageDto>> upload(@PathParam("id") Long id,
                                                            @RestForm("files") java.util.List<FileUpload> files) {
        return ApiResponse.success("Imágenes subidas", images.upload(id, files));
    }

    @POST
    @Path("/{id}/images/url")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<java.util.List<BaleImageDto>> addUrl(@PathParam("id") Long id, BaleImageDto.UrlRequest body) {
        return ApiResponse.success("Imagen agregada", images.addUrl(id, body == null ? null : body.url()));
    }

    /** Nuevo orden (ids de todas las imágenes); la primera queda como principal. */
    @PUT
    @Path("/{id}/images/order")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<java.util.List<BaleImageDto>> reorder(@PathParam("id") Long id, java.util.List<Long> ids) {
        return ApiResponse.success("Orden guardado", images.reorder(id, ids));
    }

    @DELETE
    @Path("/images/{imageId}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<java.util.List<BaleImageDto>> deleteImage(@PathParam("imageId") Long imageId) {
        return ApiResponse.success("Imagen eliminada", images.delete(imageId));
    }

    /** Archivo de una imagen subida (público, sin login: lo usan la tienda y las etiquetas img). */
    @GET
    @Path("/images/{imageId}/file")
    @PermitAll
    @Produces(MediaType.WILDCARD)
    public Response file(@PathParam("imageId") Long imageId) {
        var found = images.file(imageId);
        if (found.isEmpty()) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        var f = found.get();
        return Response.ok(f.content(), f.contentType())
                .header("Cache-Control", "public, max-age=31536000, immutable")
                .header("X-Content-Type-Options", "nosniff")
                .build();
    }
}

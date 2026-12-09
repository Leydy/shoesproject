package pe.shoesproject.shared.lookup;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.jboss.logging.Logger;
import pe.shoesproject.customers.application.dto.CustomerRequestDto;
import pe.shoesproject.customers.application.dto.CustomerResponseDto;
import pe.shoesproject.customers.domain.services.CustomerService;
import pe.shoesproject.purchasing.application.dto.PurchasingDtos.SupplierRequest;
import pe.shoesproject.purchasing.application.dto.PurchasingDtos.SupplierResponse;
import pe.shoesproject.purchasing.domain.services.PurchasingService;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.validation.PeruDocuments;

import java.util.Optional;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * Busca proveedores y clientes por RUC/DNI: primero en la base local y, si no están, en SUNAT;
 * lo que se encuentra en SUNAT se registra al momento. Si SUNAT no lo encuentra (o no responde),
 * el resultado lo dice para que la pantalla abra el formulario de agregar.
 * La consulta a SUNAT va fuera de transacción para no bloquear la base mientras espera.
 */
@ApplicationScoped
public class DocumentLookupService {

    private static final Logger LOG = Logger.getLogger(DocumentLookupService.class);

    @Inject
    SunatScraper sunat;

    @Inject
    PurchasingService purchasing;

    @Inject
    CustomerService customers;

    /** Solo consulta SUNAT (para completar un formulario), sin registrar nada. */
    public LookupResult<Void> consult(String document) {
        String doc = valid(document);
        try {
            Optional<PersonData> d = sunat.find(doc);
            return d.map(x -> new LookupResult<Void>(doc, true, false, "SUNAT", true, null, x,
                            (x.type().equals("RUC") ? "RUC" : "DNI") + " encontrado en SUNAT", x.warning()))
                    .orElseGet(() -> new LookupResult<>(doc, false, false, "NONE", true, null, null, notFound(doc), null));
        } catch (LookupUnavailableException e) {
            return new LookupResult<>(doc, false, false, "NONE", false, null, null, e.getMessage(), null);
        }
    }

    public LookupResult<SupplierResponse> supplier(String document) {
        String doc = valid(document);
        return findOrCreate(doc,
                () -> purchasing.supplierByDocument(doc),
                d -> purchasing.saveSupplier(null, new SupplierRequest(doc, cut(d.name(), 150), null, null, null,
                        cut(d.address(), 255), 0, true)),
                s -> s.active() ? null : "El proveedor está desactivado",
                "proveedor");
    }

    public LookupResult<CustomerResponseDto> customer(String document) {
        String doc = valid(document);
        return findOrCreate(doc,
                () -> customers.findByDocument(doc),
                d -> customers.create(new CustomerRequestDto(cut(d.name(), 150), doc, null, null, cut(d.address(), 255), true)),
                c -> Boolean.FALSE.equals(c.active()) ? "El cliente está desactivado" : null,
                "cliente");
    }

    private <T> LookupResult<T> findOrCreate(String doc, Supplier<T> local, Function<PersonData, T> create,
                                             Function<T, String> localWarning, String what) {
        T found = local.get();
        if (found != null) {
            return new LookupResult<>(doc, true, false, "LOCAL", true, found, null, "Ya está registrado", localWarning.apply(found));
        }
        Optional<PersonData> data;
        try {
            data = sunat.find(doc);
        } catch (LookupUnavailableException e) {
            return new LookupResult<>(doc, false, false, "NONE", false, null, null, e.getMessage(), null);
        }
        if (data.isEmpty()) {
            return new LookupResult<>(doc, false, false, "NONE", true, null, null, notFound(doc), null);
        }
        PersonData d = data.get();
        try {
            T created = create.apply(d);
            LOG.infof("%s %s registrado desde SUNAT: %s", what, doc, d.name());
            return new LookupResult<>(doc, true, true, "SUNAT", true, created, d,
                    "Se trajo de SUNAT y se registró como " + what, d.warning());
        } catch (BusinessException e) {
            // Otro usuario lo registró al mismo tiempo: se devuelve el existente
            T again = local.get();
            if (again != null) {
                return new LookupResult<>(doc, true, false, "LOCAL", true, again, d, "Ya está registrado", localWarning.apply(again));
            }
            return new LookupResult<>(doc, false, false, "NONE", true, null, d, e.getMessage(), d.warning());
        }
    }

    private static String valid(String document) {
        String doc = document == null ? "" : document.replaceAll("\\s", "");
        String error = PeruDocuments.validate(doc);
        if (error != null) {
            throw new BusinessException(error);
        }
        return doc;
    }

    private static String notFound(String doc) {
        return doc.length() == 8
                ? "SUNAT no tiene registrado ese DNI (solo aparecen personas con RUC): regístralo a mano"
                : "SUNAT no encontró ese RUC: regístralo a mano";
    }

    private static String cut(String s, int max) {
        return s == null ? null : s.length() <= max ? s : s.substring(0, max);
    }
}

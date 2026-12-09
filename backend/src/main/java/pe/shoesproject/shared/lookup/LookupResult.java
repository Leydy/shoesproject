package pe.shoesproject.shared.lookup;

/**
 * Resultado de buscar un proveedor o cliente por RUC/DNI.
 *
 * @param source  LOCAL (ya estaba registrado), SUNAT (se trajo de internet y se registró) o NONE (no se encontró)
 * @param online  falso si no se pudo consultar SUNAT (sin internet, captcha, desactivado)
 * @param data    lo que devolvió SUNAT (para completar el formulario si no se pudo registrar)
 * @param warning aviso del RUC (de baja, no habido…) o del registro local (desactivado)
 */
public record LookupResult<T>(String documentNumber, boolean found, boolean created, String source, boolean online,
                              T entity, PersonData data, String message, String warning) {
}

package pe.shoesproject.shared.lookup;

/**
 * Datos de un RUC o DNI consultados en SUNAT: nombre o razón social, dirección fiscal, estado y condición.
 * Para un DNI solo hay nombre.
 */
public record PersonData(String documentNumber, String type, String name, String address, String status,
                         String condition, String source, String commercialName, String taxpayerType) {

    public PersonData(String documentNumber, String type, String name, String address, String status,
                      String condition, String source) {
        this(documentNumber, type, name, address, status, condition, source, null, null);
    }

    /** Aviso si el RUC no está ACTIVO o HABIDO (se registra igual, pero conviene saberlo). */
    public String warning() {
        if (status != null && !status.equalsIgnoreCase("ACTIVO")) {
            return "RUC en estado " + status;
        }
        if (condition != null && !condition.equalsIgnoreCase("HABIDO")) {
            return "Contribuyente " + condition;
        }
        return null;
    }
}

package pe.shoesproject.shared.validation;

/** Validación local de documentos peruanos: RUC (dígito verificador SUNAT) y DNI. */
public final class PeruDocuments {

    private static final int[] RUC_WEIGHTS = {5, 4, 3, 2, 7, 6, 5, 4, 3, 2};

    private PeruDocuments() {
    }

    /** DNI: 8 dígitos. */
    public static boolean isValidDni(String doc) {
        return doc != null && doc.matches("\\d{8}");
    }

    /**
     * RUC: 11 dígitos, prefijo de contribuyente válido (10 persona natural, 15/16/17 otros, 20 persona jurídica)
     * y dígito verificador (módulo 11).
     */
    public static boolean isValidRuc(String ruc) {
        if (ruc == null || !ruc.matches("\\d{11}")) return false;
        String prefix = ruc.substring(0, 2);
        if (!(prefix.equals("10") || prefix.equals("15") || prefix.equals("16") || prefix.equals("17") || prefix.equals("20"))) {
            return false;
        }
        int sum = 0;
        for (int i = 0; i < 10; i++) {
            sum += (ruc.charAt(i) - '0') * RUC_WEIGHTS[i];
        }
        int check = 11 - (sum % 11);
        if (check == 10) check = 0;
        if (check == 11) check = 1;
        return check == ruc.charAt(10) - '0';
    }

    /** Tipo según la longitud ("RUC", "DNI") o null si no es ninguno. */
    public static String typeOf(String doc) {
        if (doc == null) return null;
        return switch (doc.length()) {
            case 8 -> "DNI";
            case 11 -> "RUC";
            default -> null;
        };
    }

    /** Mensaje de error, o null si el documento es válido. */
    public static String validate(String doc) {
        if (doc == null || doc.isBlank()) return "Ingresa el RUC o DNI";
        if (!doc.matches("\\d+")) return "Solo se permiten dígitos";
        String type = typeOf(doc);
        if (type == null) return "El RUC tiene 11 dígitos y el DNI 8";
        if (type.equals("RUC") && !isValidRuc(doc)) return "RUC no válido: prefijo o dígito verificador incorrecto";
        return null;
    }
}

package pe.shoesproject.catalog.application.dto;

/** Imagen de un fardo. {@code url} es la ruta para mostrarla; {@code source} es URL (externa) o FILE (subida). */
public record BaleImageDto(Long id, String url, String source, String fileName, String contentType, Integer position) {

    /** Cuerpo para agregar una imagen por URL. */
    public record UrlRequest(String url) {
    }
}

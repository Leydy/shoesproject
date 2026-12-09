package pe.shoesproject.catalog.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import org.jboss.resteasy.reactive.multipart.FileUpload;
import pe.shoesproject.catalog.application.dto.BaleImageDto;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.entities.BaleImage;
import pe.shoesproject.catalog.domain.repositories.BaleImageRepository;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.util.*;

/**
 * Galería de imágenes de cada fardo (URL externa o archivo subido). La primera es la principal y se copia en
 * {@code Bale.imageUrl}, así la tienda y el resto del sistema siguen usando ese campo.
 */
@ApplicationScoped
public class BaleImageService {

    public static final int MAX_IMAGES = 12;
    public static final long MAX_BYTES = 5L * 1024 * 1024;
    public static final int MAX_URL = 1000;
    private static final Set<String> TYPES = Set.of("image/jpeg", "image/png", "image/webp", "image/gif");

    @Inject
    BaleRepository bales;

    @Inject
    BaleImageRepository images;

    @Inject
    EntityManager em;

    /** Archivo subido listo para servir. */
    public record ImageFile(byte[] content, String contentType) {
    }

    /** URLs de las imágenes de cada fardo de la empresa (fardo → imágenes en orden). */
    @Transactional
    public java.util.Map<Long, List<String>> gallery() {
        java.util.Map<Long, List<String>> out = new java.util.LinkedHashMap<>();
        images.all().forEach(i -> out.computeIfAbsent(i.getBaleId(), k -> new java.util.ArrayList<>()).add(i.publicUrl()));
        return out;
    }

    @Transactional
    public List<BaleImageDto> list(Long baleId) {
        bale(baleId);
        return images.byBale(baleId).stream().map(BaleImageService::toDto).toList();
    }

    @Transactional
    public List<BaleImageDto> addUrl(Long baleId, String rawUrl) {
        Bale bale = lockedBale(baleId);
        List<BaleImage> current = images.byBale(baleId);
        checkRoom(current.size(), 1);
        BaleImage img = new BaleImage();
        img.setBaleId(baleId);
        img.setUrl(validUrl(rawUrl));
        img.setPosition(nextPosition(current));
        images.persist(img);
        current.add(img);
        return sync(bale, current);
    }

    @Transactional
    public List<BaleImageDto> upload(Long baleId, List<FileUpload> files) {
        if (files == null || files.isEmpty()) {
            throw new BusinessException("Selecciona al menos una imagen");
        }
        Bale bale = lockedBale(baleId);
        List<BaleImage> current = images.byBale(baleId);
        checkRoom(current.size(), files.size());
        // Primero se validan todas: o entran todas o ninguna
        List<BaleImage> added = new ArrayList<>();
        int pos = nextPosition(current);
        for (FileUpload f : files) {
            String name = fileName(f.fileName());
            if (f.size() > MAX_BYTES) {
                throw new BusinessException("La imagen " + name + " pesa más de 5 MB");
            }
            byte[] bytes;
            try {
                bytes = Files.readAllBytes(f.uploadedFile());
            } catch (IOException e) {
                throw new BusinessException("No se pudo leer la imagen " + name);
            }
            if (bytes.length == 0) {
                throw new BusinessException("La imagen " + name + " está vacía");
            }
            if (bytes.length > MAX_BYTES) {
                throw new BusinessException("La imagen " + name + " pesa más de 5 MB");
            }
            String type = sniff(bytes);
            String declared = f.contentType() == null ? "" : f.contentType().toLowerCase(Locale.ROOT).split(";")[0].trim();
            boolean declaredOk = declared.isEmpty() || declared.equals("application/octet-stream")
                    || TYPES.contains(declared.equals("image/jpg") ? "image/jpeg" : declared);
            if (type == null || !declaredOk) {
                throw new BusinessException("El archivo " + name + " no es una imagen JPG, PNG, WEBP o GIF");
            }
            BaleImage img = new BaleImage();
            img.setBaleId(baleId);
            img.setContent(bytes);
            img.setContentType(type);
            img.setFileName(name);
            img.setPosition(pos++);
            added.add(img);
        }
        added.forEach(images::persist);
        images.flush(); // para tener los ids (la URL pública de la principal)
        current.addAll(added);
        return sync(bale, current);
    }

    /** Nuevo orden: los ids de todas las imágenes del fardo; la primera queda como principal. */
    @Transactional
    public List<BaleImageDto> reorder(Long baleId, List<Long> ids) {
        Bale bale = lockedBale(baleId);
        List<BaleImage> current = images.byBale(baleId);
        if (ids == null || ids.size() != current.size() || !new HashSet<>(ids).equals(
                new HashSet<>(current.stream().map(BaleImage::getId).toList()))) {
            throw new BusinessException("El orden debe incluir todas las imágenes del fardo");
        }
        Map<Long, BaleImage> byId = new HashMap<>();
        current.forEach(i -> byId.put(i.getId(), i));
        List<BaleImage> ordered = ids.stream().map(byId::get).toList();
        return sync(bale, new ArrayList<>(ordered));
    }

    @Transactional
    public List<BaleImageDto> delete(Long imageId) {
        BaleImage img = images.findByIdOptional(imageId)
                .orElseThrow(() -> new NotFoundException("Imagen no encontrada: " + imageId));
        Bale bale = lockedBale(img.getBaleId());
        images.delete(img);
        List<BaleImage> rest = new ArrayList<>(images.byBale(bale.getId()));
        rest.removeIf(i -> i.getId().equals(imageId));
        return sync(bale, rest);
    }

    /**
     * Mantiene la galería tras crear o editar el fardo con el campo antiguo {@code imageUrl}: sin imágenes, esa URL
     * pasa a ser la primera; con imágenes, la principal manda (se ignora lo enviado).
     */
    public void afterSave(Bale bale) {
        List<BaleImage> current = images.byBale(bale.getId());
        if (current.isEmpty()) {
            String url = bale.getImageUrl() == null ? "" : bale.getImageUrl().trim();
            if (url.isEmpty()) {
                bale.setImageUrl(null);
                return;
            }
            BaleImage img = new BaleImage();
            img.setBaleId(bale.getId());
            img.setUrl(url);
            img.setPosition(0);
            images.persist(img);
            bale.setImageUrl(url);
        } else {
            bale.setImageUrl(current.get(0).publicUrl());
        }
    }

    /** Archivo subido, sin filtro de empresa: la imagen de un producto es pública y se pide por su id. */
    public Optional<ImageFile> file(Long imageId) {
        @SuppressWarnings("unchecked")
        List<Object[]> rows = em.createNativeQuery(
                        "select content, content_type from bale_images where id = ?1 and content is not null and active = true")
                .setParameter(1, imageId)
                .getResultList();
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        Object[] r = rows.get(0);
        return Optional.of(new ImageFile((byte[]) r[0], (String) r[1]));
    }

    private List<BaleImageDto> sync(Bale bale, List<BaleImage> ordered) {
        for (int i = 0; i < ordered.size(); i++) {
            ordered.get(i).setPosition(i);
        }
        bale.setImageUrl(ordered.isEmpty() ? null : ordered.get(0).publicUrl());
        return ordered.stream().map(BaleImageService::toDto).toList();
    }

    private static BaleImageDto toDto(BaleImage i) {
        return new BaleImageDto(i.getId(), i.publicUrl(), i.getUrl() != null ? "URL" : "FILE", i.getFileName(),
                i.getContentType(), i.getPosition());
    }

    private Bale bale(Long id) {
        return bales.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + id));
    }

    private Bale lockedBale(Long id) {
        return bales.findByIdOptional(id, jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + id));
    }

    private static void checkRoom(int current, int adding) {
        if (current + adding > MAX_IMAGES) {
            throw new BusinessException("Máximo " + MAX_IMAGES + " imágenes por fardo (ya tiene " + current + ")");
        }
    }

    private static int nextPosition(List<BaleImage> current) {
        return current.stream().mapToInt(BaleImage::getPosition).max().orElse(-1) + 1;
    }

    private static String validUrl(String raw) {
        String url = raw == null ? "" : raw.trim();
        if (url.isEmpty()) {
            throw new BusinessException("Escribe la URL de la imagen");
        }
        if (url.length() > MAX_URL) {
            throw new BusinessException("La URL es demasiado larga (máximo " + MAX_URL + " caracteres)");
        }
        try {
            URI uri = new URI(url);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            if (!(scheme.equals("http") || scheme.equals("https")) || uri.getHost() == null || uri.getHost().isBlank()) {
                throw new BusinessException("La URL debe empezar con http:// o https://");
            }
        } catch (java.net.URISyntaxException e) {
            throw new BusinessException("La URL de la imagen no es válida");
        }
        return url;
    }

    private static String fileName(String raw) {
        String n = raw == null || raw.isBlank() ? "imagen" : raw.replaceAll("^.*[/\\\\]", "").trim();
        return n.length() > 255 ? n.substring(n.length() - 255) : n;
    }

    /** Tipo real según los primeros bytes (no se confía solo en lo que dice el navegador). */
    private static String sniff(byte[] b) {
        if (b.length >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') {
            return "image/png";
        }
        if (b.length >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (b.length >= 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8') {
            return "image/gif";
        }
        if (b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
            return "image/webp";
        }
        return null;
    }
}

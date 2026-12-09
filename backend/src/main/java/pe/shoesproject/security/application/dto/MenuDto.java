package pe.shoesproject.security.application.dto;

import java.util.List;

/** Menú lateral del usuario actual: grupos con sus opciones permitidas. */
public record MenuDto(Long id, String title, String subtitle, String icon, List<Item> children) {

    public record Item(Long id, String title, String icon, String link) {
    }
}

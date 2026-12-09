package pe.shoesproject.store.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.store.domain.entities.ChatSession;

import java.util.Optional;

@ApplicationScoped
public class ChatSessionRepository implements PanacheRepositoryBase<ChatSession, String> {

    /** Sesión de la empresa actual (la consulta aplica el filtro por empresa; findById no). */
    public Optional<ChatSession> findOwn(String id) {
        return find("id = ?1", id).firstResultOptional();
    }
}

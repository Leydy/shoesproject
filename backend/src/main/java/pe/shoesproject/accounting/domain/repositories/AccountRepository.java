package pe.shoesproject.accounting.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.accounting.domain.entities.Account;

import java.util.Optional;

@ApplicationScoped
public class AccountRepository implements PanacheRepository<Account> {

    public Optional<Account> findByCode(String code) {
        return find("code", code.trim()).firstResultOptional();
    }
}

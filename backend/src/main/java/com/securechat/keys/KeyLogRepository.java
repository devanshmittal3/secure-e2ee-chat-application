package com.securechat.keys;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface KeyLogRepository extends JpaRepository<KeyLogEntry, Long> {

    List<KeyLogEntry> findByUserIdOrderByIdAsc(UUID userId);

    Optional<KeyLogEntry> findFirstByUserIdOrderByIdDesc(UUID userId);
}

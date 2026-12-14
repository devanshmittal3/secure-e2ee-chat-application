package com.securechat.keys;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/**
 * One public-key change. entryHash = SHA-256(prevHash | userId | publicKey | createdAtMillis),
 * so the app can detect if the server rewrites or deletes history.
 */
@Entity
@Table(name = "key_log")
public class KeyLogEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "public_key", nullable = false, length = 64)
    private String publicKey;

    @Column(name = "prev_hash", nullable = false, length = 64)
    private String prevHash;

    @Column(name = "entry_hash", nullable = false, length = 64)
    private String entryHash;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected KeyLogEntry() {
    }

    public KeyLogEntry(UUID userId, String publicKey, String prevHash, String entryHash, Instant createdAt) {
        this.userId = userId;
        this.publicKey = publicKey;
        this.prevHash = prevHash;
        this.entryHash = entryHash;
        this.createdAt = createdAt;
    }

    public Long getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getPublicKey() { return publicKey; }
    public String getPrevHash() { return prevHash; }
    public String getEntryHash() { return entryHash; }
    public Instant getCreatedAt() { return createdAt; }
}

package com.securechat.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "users")
public class User {

    @Id
    private UUID id;

    @Column(nullable = false, unique = true, length = 32)
    private String username;

    @Column(name = "password_hash", nullable = false, length = 100)
    private String passwordHash;

    /** Base64 X25519 public key (32 bytes). Null until the app uploads it. */
    @Column(name = "public_key", length = 64)
    private String publicKey;

    @Column(name = "key_updated_at")
    private Instant keyUpdatedAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected User() {
    }

    public User(String username, String passwordHash) {
        this.id = UUID.randomUUID();
        this.username = username;
        this.passwordHash = passwordHash;
        this.createdAt = Instant.now();
    }

    public UUID getId() { return id; }
    public String getUsername() { return username; }
    public String getPasswordHash() { return passwordHash; }
    public String getPublicKey() { return publicKey; }
    public Instant getKeyUpdatedAt() { return keyUpdatedAt; }
    public Instant getCreatedAt() { return createdAt; }

    public void setPublicKey(String publicKey, Instant when) {
        this.publicKey = publicKey;
        this.keyUpdatedAt = when;
    }
}

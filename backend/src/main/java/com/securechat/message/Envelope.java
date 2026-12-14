package com.securechat.message;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/** An encrypted message waiting for delivery. The server cannot read nonce + ciphertext. */
@Entity
@Table(name = "envelopes")
public class Envelope {

    @Id
    private UUID id;

    @Column(name = "sender_id", nullable = false)
    private UUID senderId;

    @Column(name = "recipient_id", nullable = false)
    private UUID recipientId;

    @Column(nullable = false, length = 64)
    private String nonce;

    @Column(nullable = false, columnDefinition = "text")
    private String ciphertext;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected Envelope() {
    }

    public Envelope(UUID senderId, UUID recipientId, String nonce, String ciphertext) {
        this.id = UUID.randomUUID();
        this.senderId = senderId;
        this.recipientId = recipientId;
        this.nonce = nonce;
        this.ciphertext = ciphertext;
        this.createdAt = Instant.now();
    }

    public UUID getId() { return id; }
    public UUID getSenderId() { return senderId; }
    public UUID getRecipientId() { return recipientId; }
    public String getNonce() { return nonce; }
    public String getCiphertext() { return ciphertext; }
    public Instant getCreatedAt() { return createdAt; }
}

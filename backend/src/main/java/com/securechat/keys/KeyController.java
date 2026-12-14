package com.securechat.keys;

import com.securechat.common.Hashing;
import com.securechat.user.User;
import com.securechat.user.UserRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/keys")
public class KeyController {

    public static final String GENESIS = "0".repeat(64);

    public record UploadKeyRequest(@NotBlank String publicKey) {
    }

    public record KeyLogDto(long id, String publicKey, String prevHash, String entryHash, long createdAtMillis) {
    }

    private final UserRepository users;
    private final KeyLogRepository keyLog;

    public KeyController(UserRepository users, KeyLogRepository keyLog) {
        this.users = users;
        this.keyLog = keyLog;
    }

    /** The app uploads its X25519 public key (32 bytes, base64). The private key never leaves the phone. */
    @PutMapping
    @Transactional
    public KeyLogDto upload(@AuthenticationPrincipal UUID me, @Valid @RequestBody UploadKeyRequest req) {
        byte[] raw;
        try {
            raw = Base64.getDecoder().decode(req.publicKey());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Public key is not valid base64");
        }
        if (raw.length != 32) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Public key must be 32 bytes");
        }
        User user = users.findById(me)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));

        KeyLogEntry last = keyLog.findFirstByUserIdOrderByIdDesc(me).orElse(null);
        if (last != null && last.getPublicKey().equals(req.publicKey())) {
            return toDto(last); // unchanged, nothing to log
        }
        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        String prev = last == null ? GENESIS : last.getEntryHash();
        String hash = entryHash(prev, me, req.publicKey(), now.toEpochMilli());
        KeyLogEntry entry = keyLog.save(new KeyLogEntry(me, req.publicKey(), prev, hash, now));
        user.setPublicKey(req.publicKey(), now);
        users.save(user);
        return toDto(entry);
    }

    @GetMapping("/log/{userId}")
    public List<KeyLogDto> log(@PathVariable UUID userId) {
        return keyLog.findByUserIdOrderByIdAsc(userId).stream().map(KeyController::toDto).toList();
    }

    public static String entryHash(String prevHash, UUID userId, String publicKey, long createdAtMillis) {
        return Hashing.sha256Hex(prevHash + "|" + userId + "|" + publicKey + "|" + createdAtMillis);
    }

    private static KeyLogDto toDto(KeyLogEntry e) {
        return new KeyLogDto(e.getId(), e.getPublicKey(), e.getPrevHash(), e.getEntryHash(),
                e.getCreatedAt().toEpochMilli());
    }
}

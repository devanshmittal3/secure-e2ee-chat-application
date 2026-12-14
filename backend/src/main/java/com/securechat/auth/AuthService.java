package com.securechat.auth;

import com.securechat.common.Hashing;
import com.securechat.user.User;
import com.securechat.user.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Locale;
import java.util.UUID;

@Service
public class AuthService {

    public record Tokens(String accessToken, String refreshToken, long expiresIn, UUID userId, String username) {
    }

    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository users;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwt;
    private final Duration refreshTtl;

    public AuthService(UserRepository users, RefreshTokenRepository refreshTokens, PasswordEncoder passwordEncoder,
                       JwtService jwt, JwtProperties props) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.passwordEncoder = passwordEncoder;
        this.jwt = jwt;
        this.refreshTtl = Duration.ofDays(props.refreshTtlDays());
    }

    @Transactional
    public Tokens register(String rawUsername, String password) {
        String username = rawUsername.trim().toLowerCase(Locale.ROOT);
        if (users.existsByUsername(username)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Username is already taken");
        }
        User user = users.save(new User(username, passwordEncoder.encode(password)));
        return issue(user);
    }

    @Transactional
    public Tokens login(String rawUsername, String password) {
        String username = rawUsername.trim().toLowerCase(Locale.ROOT);
        User user = users.findByUsername(username).orElse(null);
        // Same message for "no such user" and "wrong password", so attackers cannot discover usernames.
        if (user == null || !passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid username or password");
        }
        return issue(user);
    }

    /** Rotation: each refresh token works once. Re-use of an old token revokes every session of that user. */
    // noRollbackFor: the "revoke all sessions" step must be saved even though we then reject the request.
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Tokens refresh(String rawRefreshToken) {
        RefreshToken stored = refreshTokens.findByTokenHash(Hashing.sha256Hex(rawRefreshToken))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token"));
        if (stored.isRevoked()) {
            refreshTokens.revokeAllForUser(stored.getUserId());
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Refresh token was already used");
        }
        if (stored.getExpiresAt().isBefore(Instant.now())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Refresh token expired");
        }
        stored.revoke();
        User user = users.findById(stored.getUserId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User no longer exists"));
        return issue(user);
    }

    @Transactional
    public void logout(String rawRefreshToken) {
        refreshTokens.findByTokenHash(Hashing.sha256Hex(rawRefreshToken)).ifPresent(RefreshToken::revoke);
    }

    private Tokens issue(User user) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String refresh = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        refreshTokens.save(new RefreshToken(user.getId(), Hashing.sha256Hex(refresh), Instant.now().plus(refreshTtl)));
        String access = jwt.issueAccessToken(user.getId(), user.getUsername());
        return new Tokens(access, refresh, jwt.accessTtlSeconds(), user.getId(), user.getUsername());
    }
}

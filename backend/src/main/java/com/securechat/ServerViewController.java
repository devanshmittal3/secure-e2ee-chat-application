package com.securechat;

import com.securechat.message.Envelope;
import com.securechat.message.EnvelopeRepository;
import com.securechat.user.User;
import com.securechat.user.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Demo page that shows EXACTLY what the server stores, to prove it cannot read messages.
 * Open: https://<server>/server-view?key=<DEMO_KEY>. Without the right key it answers 404.
 */
@RestController
public class ServerViewController {

    private static final DateTimeFormatter TIME =
            DateTimeFormatter.ofPattern("dd MMM HH:mm:ss").withZone(ZoneId.of("Asia/Kolkata"));

    private final EnvelopeRepository envelopes;
    private final UserRepository users;
    private final String demoKey;

    public ServerViewController(EnvelopeRepository envelopes, UserRepository users,
                                @Value("${app.demo-key:}") String demoKey) {
        this.envelopes = envelopes;
        this.users = users;
        this.demoKey = demoKey;
    }

    @GetMapping(value = "/server-view", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> view(@RequestParam(name = "key", required = false) String key) {
        if (demoKey.isBlank() || key == null || !MessageDigest.isEqual(
                demoKey.getBytes(StandardCharsets.UTF_8), key.getBytes(StandardCharsets.UTF_8))) {
            return ResponseEntity.status(404).body("Not found");
        }

        List<Envelope> stored = envelopes.findAll(
                PageRequest.of(0, 50, Sort.by(Sort.Direction.DESC, "createdAt"))).getContent();
        List<User> allUsers = users.findAll(Sort.by("username"));
        Map<UUID, String> names = allUsers.stream()
                .collect(Collectors.toMap(User::getId, User::getUsername));
        Set<UUID> unused = Set.of();

        StringBuilder rows = new StringBuilder();
        for (Envelope e : stored) {
            String ct = e.getCiphertext();
            rows.append("<tr><td>").append(TIME.format(e.getCreatedAt()))
                .append("</td><td>").append(esc(names.getOrDefault(e.getSenderId(), "?")))
                .append(" &rarr; ").append(esc(names.getOrDefault(e.getRecipientId(), "?")))
                .append("</td><td class='mono'>").append(esc(e.getNonce()))
                .append("</td><td class='mono'>").append(esc(ct.length() > 90 ? ct.substring(0, 90) + "…" : ct))
                .append("<br><span class='muted'>").append(ct.length()).append(" characters</span></td></tr>");
        }
        if (stored.isEmpty()) {
            rows.append("<tr><td colspan='4' class='empty'>No messages stored right now. ")
                .append("Delivered messages are deleted from the server immediately.</td></tr>");
        }

        StringBuilder userRows = new StringBuilder();
        for (User u : allUsers) {
            String pk = u.getPublicKey();
            userRows.append("<tr><td>").append(esc(u.getUsername()))
                    .append("</td><td class='mono'>").append(pk == null ? "<span class='muted'>none yet</span>" : esc(pk))
                    .append("</td><td class='mono'>").append(esc(u.getPasswordHash().substring(0, 7)))
                    .append("… <span class='muted'>(BCrypt hash, not the password)</span></td></tr>");
        }

        String html = """
            <!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <meta http-equiv="refresh" content="4">
            <title>SecureChat — Server View</title>
            <style>
              body{font-family:system-ui,sans-serif;background:#F4F5FA;color:#1B1D28;margin:0;padding:24px}
              h1{color:#283593;margin:0 0 4px} h2{margin-top:32px}
              .note{background:#E8F5E9;color:#1B5E20;padding:12px 16px;border-radius:10px;max-width:900px}
              table{border-collapse:collapse;background:#fff;width:100%%;max-width:1100px;margin-top:12px}
              th,td{border-bottom:1px solid #E1E3EC;padding:8px 10px;text-align:left;vertical-align:top;font-size:14px}
              th{background:#3949AB;color:#fff}
              .mono{font-family:monospace;word-break:break-all}
              .muted{color:#6B7083;font-size:12px}
              .empty{color:#6B7083;text-align:center;padding:20px}
            </style></head><body>
            <h1>🔒 SecureChat — Server View</h1>
            <p class="muted">Everything this server has stored, live. The page refreshes every 4 seconds.</p>
            <div class="note">Messages are encrypted on the phone (X25519 + XChaCha20-Poly1305) before they are sent.
            The server stores only the ciphertext below, and deletes it as soon as the recipient's phone confirms delivery.
            It has no private keys, so it cannot decrypt anything.</div>
            <h2>Messages waiting for delivery (%d)</h2>
            <table><tr><th>Time (IST)</th><th>From &rarr; To</th><th>Nonce</th><th>Ciphertext (what the server sees)</th></tr>%s</table>
            <h2>Users (%d)</h2>
            <table><tr><th>Username</th><th>Public key (safe to share)</th><th>Password</th></tr>%s</table>
            </body></html>
            """.formatted(stored.size(), rows, allUsers.size(), userRows);
        return ResponseEntity.ok().contentType(MediaType.TEXT_HTML).body(html);
    }

    private static String esc(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&#39;");
    }
}

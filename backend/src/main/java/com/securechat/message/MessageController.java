package com.securechat.message;

import com.securechat.socket.ChatSocketHandler;
import com.securechat.user.UserRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/messages")
public class MessageController {

    public record SendRequest(
            @NotNull UUID recipientId,
            @NotBlank @Size(max = 64) String nonce,
            @NotBlank @Size(max = 65536, message = "Message is too large") String ciphertext) {
    }

    public record AckRequest(@NotEmpty @Size(max = 500) List<UUID> ids) {
    }

    public record EnvelopeDto(UUID id, UUID senderId, UUID recipientId, String nonce, String ciphertext,
                              long createdAtMillis) {
        public static EnvelopeDto of(Envelope e) {
            return new EnvelopeDto(e.getId(), e.getSenderId(), e.getRecipientId(), e.getNonce(),
                    e.getCiphertext(), e.getCreatedAt().toEpochMilli());
        }
    }

    public record SendResponse(UUID id, long createdAtMillis) {
    }

    private final EnvelopeRepository envelopes;
    private final UserRepository users;
    private final ChatSocketHandler sockets;

    public MessageController(EnvelopeRepository envelopes, UserRepository users, ChatSocketHandler sockets) {
        this.envelopes = envelopes;
        this.users = users;
        this.sockets = sockets;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SendResponse send(@AuthenticationPrincipal UUID me, @Valid @RequestBody SendRequest req) {
        if (!users.existsById(req.recipientId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Recipient not found");
        }
        Envelope saved = envelopes.save(new Envelope(me, req.recipientId(), req.nonce(), req.ciphertext()));
        sockets.pushEnvelope(EnvelopeDto.of(saved)); // instant delivery if the recipient is online
        return new SendResponse(saved.getId(), saved.getCreatedAt().toEpochMilli());
    }

    @GetMapping("/pending")
    public List<EnvelopeDto> pending(@AuthenticationPrincipal UUID me) {
        return envelopes.findByRecipientIdOrderByCreatedAtAsc(me, PageRequest.of(0, 500))
                .stream().map(EnvelopeDto::of).toList();
    }

    @PostMapping("/ack")
    @Transactional
    public void ack(@AuthenticationPrincipal UUID me, @Valid @RequestBody AckRequest req) {
        envelopes.deleteForRecipient(me, req.ids());
    }
}

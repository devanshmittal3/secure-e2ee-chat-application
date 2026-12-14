package com.securechat.socket;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.securechat.message.MessageController.EnvelopeDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Real-time delivery. The phone connects to wss://host/ws?token=JWT and receives
 * {"type":"envelope","envelope":{...}} the moment a message arrives for it.
 * Sending still goes through POST /api/v1/messages, so a message is never lost if the socket drops.
 */
@Component
public class ChatSocketHandler extends TextWebSocketHandler {

    private static final Logger log = LoggerFactory.getLogger(ChatSocketHandler.class);

    private final Map<UUID, Set<WebSocketSession>> sessions = new ConcurrentHashMap<>();
    private final ObjectMapper json;

    public ChatSocketHandler(ObjectMapper json) {
        this.json = json;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession raw) {
        UUID userId = (UUID) raw.getAttributes().get(JwtHandshakeInterceptor.USER_ID);
        WebSocketSession safe = new ConcurrentWebSocketSessionDecorator(raw, 10_000, 512 * 1024);
        raw.getAttributes().put("safe", safe);
        sessions.computeIfAbsent(userId, k -> ConcurrentHashMap.newKeySet()).add(safe);
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws IOException {
        // The app sends "ping" every 25 s to keep the connection (and the free server) awake.
        if ("ping".equals(message.getPayload())) {
            WebSocketSession safe = (WebSocketSession) session.getAttributes().get("safe");
            (safe != null ? safe : session).sendMessage(new TextMessage("pong"));
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession raw, CloseStatus status) {
        UUID userId = (UUID) raw.getAttributes().get(JwtHandshakeInterceptor.USER_ID);
        Object safe = raw.getAttributes().get("safe");
        Set<WebSocketSession> set = sessions.get(userId);
        if (set != null) {
            set.remove(safe);
            if (set.isEmpty()) {
                sessions.remove(userId, set);
            }
        }
    }

    public void pushEnvelope(EnvelopeDto envelope) {
        Set<WebSocketSession> set = sessions.get(envelope.recipientId());
        if (set == null || set.isEmpty()) {
            return; // offline: the envelope waits in the database until GET /messages/pending
        }
        String payload;
        try {
            payload = json.writeValueAsString(Map.of("type", "envelope", "envelope", envelope));
        } catch (IOException e) {
            log.warn("Could not serialise envelope", e);
            return;
        }
        for (WebSocketSession s : set) {
            try {
                if (s.isOpen()) {
                    s.sendMessage(new TextMessage(payload));
                }
            } catch (IOException | IllegalStateException e) {
                log.debug("Push failed; the app will fetch it from /pending", e);
            }
        }
    }
}

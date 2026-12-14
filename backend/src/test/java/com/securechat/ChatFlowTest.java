package com.securechat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Base64;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** End-to-end API test: register, upload keys, send, fetch, acknowledge. Uses in-memory H2. */
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:chat;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "app.jwt.secret=test-secret-test-secret-test-secret-123456"
})
class ChatFlowTest {

    @Autowired
    MockMvc mvc;
    @Autowired
    ObjectMapper json;

    private JsonNode call(org.springframework.test.web.servlet.RequestBuilder req, int expected) throws Exception {
        String body = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return body.isEmpty() ? null : json.readTree(body);
    }

    private JsonNode register(String name) throws Exception {
        return call(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + name + "\",\"password\":\"password123\"}"), 201);
    }

    private static String key() {
        byte[] k = new byte[32];
        new java.security.SecureRandom().nextBytes(k);
        return Base64.getEncoder().encodeToString(k);
    }

    @Test
    void fullMessageFlow() throws Exception {
        JsonNode alice = register("alice");
        JsonNode bob = register("bob");
        String aliceToken = "Bearer " + alice.get("accessToken").asText();
        String bobToken = "Bearer " + bob.get("accessToken").asText();
        String bobId = bob.get("userId").asText();

        // No token -> 401
        call(get("/api/v1/messages/pending"), 401);

        // Keys
        call(put("/api/v1/keys").header("Authorization", bobToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"publicKey\":\"" + key() + "\"}"), 200);
        call(put("/api/v1/keys").header("Authorization", bobToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"publicKey\":\"not-a-key\"}"), 400);
        JsonNode found = call(get("/api/v1/users/search?q=bo").header("Authorization", aliceToken), 200);
        assertThat(found.get(0).get("username").asText()).isEqualTo("bob");
        assertThat(found.get(0).get("publicKey").isNull()).isFalse();

        // Send, then Bob fetches, then acks
        call(post("/api/v1/messages").header("Authorization", aliceToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recipientId\":\"" + bobId + "\",\"nonce\":\"bm9uY2U=\",\"ciphertext\":\"Y2lwaGVy\"}"), 201);
        JsonNode pending = call(get("/api/v1/messages/pending").header("Authorization", bobToken), 200);
        assertThat(pending).hasSize(1);
        assertThat(pending.get(0).get("ciphertext").asText()).isEqualTo("Y2lwaGVy");

        // Alice cannot delete Bob's envelopes
        String envId = pending.get(0).get("id").asText();
        call(post("/api/v1/messages/ack").header("Authorization", aliceToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"ids\":[\"" + envId + "\"]}"), 200);
        assertThat(call(get("/api/v1/messages/pending").header("Authorization", bobToken), 200)).hasSize(1);

        call(post("/api/v1/messages/ack").header("Authorization", bobToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"ids\":[\"" + envId + "\"]}"), 200);
        assertThat(call(get("/api/v1/messages/pending").header("Authorization", bobToken), 200)).isEmpty();

        // Unknown recipient
        call(post("/api/v1/messages").header("Authorization", aliceToken).contentType(MediaType.APPLICATION_JSON)
                .content("{\"recipientId\":\"" + UUID.randomUUID() + "\",\"nonce\":\"a\",\"ciphertext\":\"b\"}"), 404);
    }

    @Test
    void refreshTokenRotatesAndReuseIsRejected() throws Exception {
        JsonNode carol = register("carol");
        String r1 = carol.get("refreshToken").asText();
        JsonNode next = call(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\":\"" + r1 + "\"}"), 200);
        assertThat(next.get("refreshToken").asText()).isNotEqualTo(r1);
        // Re-using the old token fails and revokes the new one too
        call(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\":\"" + r1 + "\"}"), 401);
        call(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\":\"" + next.get("refreshToken").asText() + "\"}"), 401);
    }

    @Test
    void loginRules() throws Exception {
        register("dave");
        call(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"dave\",\"password\":\"password123\"}"), 409);
        call(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"dave\",\"password\":\"wrong-password\"}"), 401);
        call(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"DAVE\",\"password\":\"password123\"}"), 200);
        call(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"x\",\"password\":\"short\"}"), 400);
    }
}

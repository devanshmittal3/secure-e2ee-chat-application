package com.securechat.config;

import com.securechat.socket.ChatSocketHandler;
import com.securechat.socket.JwtHandshakeInterceptor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {

    private final ChatSocketHandler handler;
    private final JwtHandshakeInterceptor interceptor;

    public WebSocketConfig(ChatSocketHandler handler, JwtHandshakeInterceptor interceptor) {
        this.handler = handler;
        this.interceptor = interceptor;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        // Mobile apps send no browser Origin header, so any origin is allowed; the JWT is what protects it.
        registry.addHandler(handler, "/ws").addInterceptors(interceptor).setAllowedOriginPatterns("*");
    }
}

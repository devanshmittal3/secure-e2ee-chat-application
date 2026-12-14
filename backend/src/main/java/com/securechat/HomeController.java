package com.securechat;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class HomeController {

    @GetMapping("/")
    public Map<String, String> home() {
        return Map.of(
                "service", "SecureChat backend",
                "status", "running",
                "note", "API only. Messages are end-to-end encrypted; this server stores ciphertext only.");
    }
}

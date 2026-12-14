package com.securechat.user;

import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    public record UserDto(UUID id, String username, String publicKey) {
        static UserDto of(User u) {
            return new UserDto(u.getId(), u.getUsername(), u.getPublicKey());
        }
    }

    private final UserRepository users;

    public UserController(UserRepository users) {
        this.users = users;
    }

    @GetMapping("/me")
    public UserDto me(@AuthenticationPrincipal UUID me) {
        return UserDto.of(find(me));
    }

    @GetMapping("/search")
    public List<UserDto> search(@AuthenticationPrincipal UUID me, @RequestParam("q") String q) {
        String prefix = q.trim().toLowerCase(Locale.ROOT);
        if (prefix.isEmpty()) {
            return List.of();
        }
        return users.findByUsernameStartingWithAndIdNotOrderByUsername(prefix, me, PageRequest.of(0, 20))
                .stream().map(UserDto::of).toList();
    }

    @GetMapping("/{id}")
    public UserDto get(@PathVariable UUID id) {
        return UserDto.of(find(id));
    }

    private User find(UUID id) {
        return users.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
    }
}

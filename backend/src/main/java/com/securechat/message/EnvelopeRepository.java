package com.securechat.message;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface EnvelopeRepository extends JpaRepository<Envelope, UUID> {

    List<Envelope> findByRecipientIdOrderByCreatedAtAsc(UUID recipientId, Pageable pageable);

    /** Only the recipient may delete (acknowledge) its own envelopes. */
    @Modifying
    @Query("delete from Envelope e where e.recipientId = :recipient and e.id in :ids")
    int deleteForRecipient(@Param("recipient") UUID recipient, @Param("ids") Collection<UUID> ids);
}

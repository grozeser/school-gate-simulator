package demo.gate.passages;

import demo.gate.devices.Devices;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class Passages {
    private final JdbcClient db;
    private final Devices devices;

    Passages(JdbcClient db, Devices devices) {
        this.db = db;
        this.devices = devices;
    }

    @Transactional
    public boolean accept(Passage event) {
        devices.requireKnown(event.deviceId());
        int inserted = db.sql("""
            INSERT INTO passages (event_id, device_id, occurred_at, direction, card_id)
            VALUES (:event, :device, :occurred, :direction, :card)
            ON CONFLICT (event_id) DO NOTHING
            """)
            .param("event", event.eventId()).param("device", event.deviceId())
            .param("occurred", event.occurredAt().atOffset(ZoneOffset.UTC))
            .param("direction", event.direction().name()).param("card", event.cardId()).update();

        if (inserted == 0 && !event.equals(find(event.eventId()).event())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        devices.seen(event.deviceId());
        return inserted == 1;
    }

    private Entry find(UUID eventId) {
        return db.sql("SELECT * FROM passages WHERE event_id = :id")
            .param("id", eventId).query(Passages::mapEntry).single();
    }

    List<Entry> list(String device, Instant from, Instant to, int limit) {
        return db.sql("""
            SELECT * FROM passages
            WHERE (CAST(:device AS text) IS NULL OR device_id = :device)
              AND (CAST(:from AS timestamptz) IS NULL OR occurred_at >= :from)
              AND (CAST(:to AS timestamptz) IS NULL OR occurred_at < :to)
            ORDER BY occurred_at DESC, event_id DESC
            LIMIT :limit
            """)
            .param("device", device)
            .param("from", from == null ? null : from.atOffset(ZoneOffset.UTC))
            .param("to", to == null ? null : to.atOffset(ZoneOffset.UTC))
            .param("limit", limit).query(Passages::mapEntry).list();
    }

    private static Entry mapEntry(ResultSet row, int index) throws SQLException {
        var event = new Passage(row.getObject("event_id", UUID.class), row.getString("device_id"),
            row.getObject("occurred_at", OffsetDateTime.class).toInstant(),
            Passage.Direction.valueOf(row.getString("direction")), row.getString("card_id"));
        return new Entry(event, row.getObject("received_at", OffsetDateTime.class).toInstant());
    }

    record Entry(Passage event, Instant receivedAt) {}
}

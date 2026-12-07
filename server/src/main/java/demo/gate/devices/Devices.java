package demo.gate.devices;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class Devices {
    private final JdbcClient db;

    public Devices(JdbcClient db) {
        this.db = db;
    }

    public void requireKnown(String id) {
        boolean exists = db.sql("SELECT EXISTS (SELECT 1 FROM devices WHERE device_id = :id)")
            .param("id", id).query(Boolean.class).single();
        if (!exists) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    public void seen(String id) {
        int changed = db.sql("UPDATE devices SET last_seen_at = clock_timestamp() WHERE device_id = :id")
            .param("id", id).update();
        if (changed == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    List<DeviceStatus> list() {
        return db.sql("SELECT * FROM devices ORDER BY device_id")
            .query((row, index) -> {
                var lastSeen = row.getObject("last_seen_at", OffsetDateTime.class);
                return new DeviceStatus(row.getString("device_id"), row.getString("label"),
                    lastSeen == null ? null : lastSeen.toInstant());
            }).list();
    }

    record DeviceStatus(String deviceId, String label, Instant lastSeenAt) {}
}

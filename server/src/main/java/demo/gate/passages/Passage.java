package demo.gate.passages;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.time.Instant;
import java.util.UUID;

record Passage(
    @JsonProperty("event_id") @NotNull UUID eventId,
    @JsonProperty("device_id") @NotNull @Pattern(regexp = "gate-demo-[0-9]{2}") String deviceId,
    @JsonProperty("occurred_at") @NotNull Instant occurredAt,
    @NotNull Direction direction,
    @JsonProperty("card_id") @NotNull @Pattern(regexp = "DEMO-CARD-[0-9]{3}") String cardId
) {
    enum Direction {
        ENTRY, EXIT;

        @JsonCreator
        static Direction parse(String value) {
            return valueOf(value);
        }
    }
}

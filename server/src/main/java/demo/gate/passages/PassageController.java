package demo.gate.passages;

import io.opentelemetry.api.trace.Span;
import jakarta.validation.Valid;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/passages")
class PassageController {
    private static final Logger LOG = LoggerFactory.getLogger(PassageController.class);
    private final Passages passages;

    PassageController(Passages passages) {
        this.passages = passages;
    }

    @PostMapping
    ResponseEntity<Ack> accept(@Valid @RequestBody Passage event) {
        var span = Span.current();
        span.setAttribute("gate.event_id", event.eventId().toString());
        if (event.eventId().equals(new UUID(0, 0))
            || !event.occurredAt().equals(event.occurredAt().truncatedTo(ChronoUnit.MILLIS))
            || event.occurredAt().isBefore(Instant.EPOCH)
            || event.occurredAt().isAfter(Instant.parse("2100-01-01T00:00:00Z"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }

        boolean created = passages.accept(event);
        String result = created ? "created" : "duplicate";
        span.setAttribute("gate.result", result);
        span.addEvent(created ? "passage.committed" : "passage.already_committed");
        LOG.info("event_id={} result={} trace_id={}", event.eventId(), result, span.getSpanContext().getTraceId());
        return ResponseEntity.status(created ? HttpStatus.CREATED : HttpStatus.OK)
            .body(new Ack(event.eventId(), result));
    }

    @GetMapping
    List<Passages.Entry> list(@RequestParam(required = false) String device,
                              @RequestParam(required = false) Instant from,
                              @RequestParam(required = false) Instant to,
                              @RequestParam(defaultValue = "100") int limit) {
        if (limit < 1 || limit > 500 || (from != null && to != null && !from.isBefore(to))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return passages.list(device, from, to, limit);
    }

    record Ack(UUID eventId, String result) {}
}

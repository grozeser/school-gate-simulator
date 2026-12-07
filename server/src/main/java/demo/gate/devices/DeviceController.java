package demo.gate.devices;

import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/devices")
class DeviceController {
    private final Devices devices;

    DeviceController(Devices devices) {
        this.devices = devices;
    }

    @GetMapping
    Snapshot list() {
        return new Snapshot(Instant.now(), devices.list());
    }

    @PostMapping("/{id}/heartbeat")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void heartbeat(@PathVariable String id) {
        devices.seen(id);
    }

    record Snapshot(Instant serverTime, List<Devices.DeviceStatus> devices) {}
}

package demo.gate;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ArchitectureTest {
    @Test
    void moduleDependencies() {
        ApplicationModules.of(GateApplication.class).verify();
    }
}

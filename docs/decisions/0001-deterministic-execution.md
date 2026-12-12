# ADR 0001: Separate AI decisions from deterministic execution

Status: accepted. The AI returns Zod-validated storyboards; it never controls shell or JavaScript execution. Capture and render interpret known contracts. This limits flexibility but makes runs auditable, reproducible, and safer for private applications.

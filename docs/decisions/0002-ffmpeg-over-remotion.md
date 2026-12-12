# ADR 0002: Use FFmpeg for initial rendering

Status: accepted. FFmpeg is invoked with argument arrays and no shell interpolation. It provides deterministic media operations without a React rendering runtime or automated-video licensing ambiguity. The trade-off is a lower-level composition API.

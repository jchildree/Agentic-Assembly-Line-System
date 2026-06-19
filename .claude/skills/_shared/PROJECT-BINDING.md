# Project Binding

Shared resolution order for skills that need to find a project-specific path (ADR directory, vault, registry file, etc.) before acting:

1. User names a path explicitly.
2. `CLAUDE.md` or `AGENTS.md` in the working directory declares a field for it (e.g. `adr-path:`, `wiki-path:`).
3. Search up from the working directory for the expected marker file (e.g. `INDEX.md`, a known directory name).
4. Apply the skill's stated default path if it exists.
5. If none found: halt and ask before proceeding.

Each skill states its own marker file and default path. State the resolved path on first invocation per session.

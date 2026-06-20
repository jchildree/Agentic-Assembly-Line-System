# Vault Path Resolution

Shared fallback order for skills that read or write the Obsidian vault (per ADR-013, the vault is the canonical location, not flat `docs/` copies):

1. Check Memory for a saved vault preference. Skip resolution if already directed earlier this session.
2. Repo vault path: `docs/Obsidian Vault/[project-name]/`, where project-name is the working directory basename.
3. Legacy global path, if one was configured before this project adopted the repo vault.
4. If none found: ask the user where the vault lives, then save the answer.

Each skill states its own directory structure under the resolved vault path (entities/, concepts/, sources/, etc.) - this file only covers finding the vault root.

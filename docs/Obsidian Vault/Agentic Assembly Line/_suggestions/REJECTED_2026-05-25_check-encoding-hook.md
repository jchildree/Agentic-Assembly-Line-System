---
confidence: HIGH
source: .claude/hooks/check-encoding.js (full file)
suggested: 2026-05-25
topic: hooks/check-encoding
---

# Suggestion: Check-Encoding Hook Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/Check-Encoding Hook.md`:

```markdown
# Check-Encoding Hook

**File:** `.claude/hooks/check-encoding.js`
**Type:** PostToolUse (fires after Write and Edit)
**Exit code 2:** blocks Claude from proceeding

## What It Blocks

Any file containing:

| Character | Unicode | Message |
|-----------|---------|---------|
| En-dash | U+2013 | use ASCII hyphen instead |
| Em-dash | U+2014 | use -- or --- instead |
| Left smart quote | U+2018 | use ASCII single quote |
| Right smart quote | U+2019 | use ASCII single quote |
| Left double quote | U+201C | use ASCII double quote |
| Right double quote | U+201D | use ASCII double quote |
| UTF-8 BOM | EF BB BF | breaks JSON.parse and PowerShell 5.1 |

## Scope

Fires on every Write and Edit tool call. Binary file extensions are skipped (png, jpg, pdf, zip, exe, dll, etc.).

## Behavior

Hook reads the written file after each tool call. If a violation is found, it writes the offending character and fix suggestion to stdout and exits 2, blocking Claude. Claude must fix the character before the session continues.

## Why This Exists

Windows PowerShell 5.1 compatibility. Em-dashes and smart quotes are silently inserted by autocorrect and some editors. They cause JSON.parse failures in hook scripts and confuse PowerShell heredoc handling. The hook is the enforcement point -- no manual review required.

## Fix Pattern

Replace with ASCII equivalents:
- Em-dash (`--`) instead of U+2014
- Hyphen (`-`) instead of U+2013
- Straight quotes (`'`, `"`) instead of smart variants
```

## Why

The check-encoding hook blocked multiple Write/Edit calls during vault note creation in this session. It is a non-obvious project invariant with real impact on agent behavior. Any agent writing files in this project needs to know these constraints exist and what the fix is. HIGH confidence -- extracted directly from hook source code.

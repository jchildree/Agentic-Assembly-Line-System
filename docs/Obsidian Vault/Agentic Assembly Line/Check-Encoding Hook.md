# Check-Encoding Hook

**File:** `.claude/hooks/check-encoding.js`
**Type:** PostToolUse (fires after Write and Edit)
**Exit code 2:** blocks Claude from proceeding

## What It Blocks

| Character | Unicode | Fix |
|-----------|---------|-----|
| En-dash | U+2013 | ASCII hyphen `-` |
| Em-dash | U+2014 | `--` or `---` |
| Left smart quote | U+2018 | ASCII single quote `'` |
| Right smart quote | U+2019 | ASCII single quote `'` |
| Left double quote | U+201C | ASCII double quote `"` |
| Right double quote | U+201D | ASCII double quote `"` |
| UTF-8 BOM | EF BB BF | Remove BOM |

## Scope

Fires on every Write and Edit tool call. Binary file extensions are skipped (png, jpg, pdf, zip, exe, dll, etc.).

## Behavior

Hook reads the written file after each tool call. On violation: writes the offending character and fix suggestion to stdout, exits 2, blocks Claude. Claude must fix the character before the session continues.

## Why This Exists

Windows PowerShell 5.1 compatibility. Em-dashes and smart quotes are silently inserted by autocorrect and some editors. They cause `JSON.parse` failures in hook scripts and confuse PowerShell heredoc handling. Hook is the enforcement point -- no manual review required.

---

## Related Notes

- [[AAL Project Overview]]
- [[Wiki Memory Inject Hook]]

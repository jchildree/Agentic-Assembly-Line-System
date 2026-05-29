# Repo Migration Note (2026-05-28)

This repo moved off OneDrive to avoid `.git` corruption from cloud sync.

- Old path: `C:\Users\GreenSide\OneDrive\Desktop\Agentic Assembly-Line System`
- New path: `C:\Users\GreenSide\repos\Agentic Assembly-Line System` (canonical)

The new repo has the full history (initial commit + `.gitattributes`), the pre-push determinism gate installed, hook paths rewritten to the new location, and Claude project memory migrated to the new path key.

## Outstanding manual step: delete the old OneDrive copy

The old directory could not be deleted automatically because the Claude Code session (and VS Code) held it as a working directory / open folder -- an OS lock. Delete it yourself once nothing is using it:

1. Close the Claude Code session that was running in the old path.
2. In VS Code: File > Close Folder (or quit VS Code).
3. Reopen Claude Code / VS Code on the NEW path (binds hooks + memory correctly).
4. From a shell NOT inside the old folder, run:

```powershell
Remove-Item -LiteralPath "C:\Users\GreenSide\OneDrive\Desktop\Agentic Assembly-Line System" -Recurse -Force
```

Or delete it in File Explorer.

## After deletion

- Confirm the old path is gone and only `C:\Users\GreenSide\repos\Agentic Assembly-Line System` remains.
- Delete this file once the cleanup is complete.

# Install the Agentic Assembly Line desktop app

The desktop app signs in with your account and runs pipelines on the hosted service.

## Download

Open the download page: https://api.greensidegaming.org/web/download.html

The page detects your OS and lists the installer for Windows (x64) and macOS (Apple silicon arm64
and Intel x64), with the file name, size and SHA-512 checksum. Files are served from
https://api.greensidegaming.org/releases/.

## Windows install

1. Run `Agentic-Assembly-Line-<version>-x64.exe` (exact name shown on the download page).
2. Accept the installer prompts. You may change the install folder.
3. Launch "Agentic Assembly Line" from the Start menu.

Uninstall: Settings, Apps, select the app, Uninstall.

## macOS install

1. Open `Agentic-Assembly-Line-<version>-arm64.dmg` (Apple silicon) or `...-x64.dmg` (Intel).
2. Drag the app into Applications.
3. Launch it from Applications.

Uninstall: delete the app from Applications.

## Verify the checksum

The download page shows the SHA-512 value (base64) published in the release feed. Each GitHub
release also carries `SHA256SUMS.txt` with SHA-256 hex digests of every file.

PowerShell 7:

```powershell
$p = "$env:USERPROFILE\Downloads\Agentic-Assembly-Line-0.1.0-x64.exe"
$h = [System.Security.Cryptography.SHA512]::HashData([System.IO.File]::ReadAllBytes($p))
[Convert]::ToBase64String($h)
```

macOS Terminal:

```bash
openssl dgst -sha512 -binary ~/Downloads/Agentic-Assembly-Line-0.1.0-arm64.dmg | openssl base64 -A
```

The output must match the SHA-512 value on the download page character for character. If it
differs, do not open the installer. Download again; if it still differs, report it. Use the file
names shown on the download page; the examples use 0.1.0 names.

## First-run warnings

Windows (SmartScreen):

1. Run the installer. If Windows shows "Windows protected your PC", click **More info**.
2. Click **Run anyway**. Only do this for the installer you downloaded from the download page.
3. Warnings appear for new or unsigned builds. Signed releases show them less often as reputation builds.

macOS (Gatekeeper):

1. Open the .dmg and drag the app into Applications.
2. If macOS says the app cannot be opened, open **System Settings**, then **Privacy and Security**, scroll to the Security section, and click **Open Anyway**.
3. Notarized releases open without this step. The message means the build is not notarized.

## Troubleshooting

- Download page shows "temporarily unavailable": the update feed could not be read. Try again later.
- Checksum mismatch: delete the file and download again.
- App cannot connect: check your internet connection and that a firewall is not blocking the sign-in window.

## Supported systems

- Windows: Windows 10 or later, 64-bit (x64).
- macOS: Apple silicon (arm64) and Intel (x64) builds are provided. Pick the one that matches your Mac.
- 4 GB RAM minimum, 500 MB free disk space.
- Internet connection required for sign-in and hosted runs.

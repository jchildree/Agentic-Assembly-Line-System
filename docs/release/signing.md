# Desktop App Code Signing and Notarization Runbook

Scope: Electron app in app/ (productName "Agentic Assembly Line", appId com.aal.desktop).
Owner-only steps are marked [OWNER]. No automation can perform them.
Costs and lead times are approximate at time of writing; verify current pricing at purchase.

## 0. Decision summary

| Platform | Path | Cost (approx.) | Lead time (approx.) | Automated in CI |
|----------|------|----------------|---------------------|-----------------|
| macOS | Developer ID Application cert + notarytool (API key) | USD 99/yr Apple Developer Program | individual: days; organization (needs D-U-N-S): days to weeks | yes (mac job) |
| Windows | Azure Trusted Signing (recommended) | roughly USD 10/month basic tier | identity validation: days to weeks | yes (win job) |
| Windows | OV or EV cert from a cloud HSM vendor (DigiCert KeyLocker, SSL.com eSigner, etc.) | roughly USD 300-700/yr | 1-2 weeks incl. org validation | no, follow-up task |

Why no .pfx for Windows: since 2023 the CA/Browser Forum requires code-signing keys to live in an
HSM. New OV/EV certificates cannot be exported as files. Azure Trusted Signing and cloud HSM vendors
sign remotely.

## 1. Apple (macOS)

1. [OWNER] Enroll at developer.apple.com (Apple Developer Program). For an organization, obtain a
   D-U-N-S number first.
2. [OWNER] Create a Developer ID Application certificate: Xcode > Settings > Accounts > Manage
   Certificates > + > Developer ID Application, or use the developer portal with a CSR.
3. [OWNER] Export the certificate and private key from Keychain Access as a .p12 with a strong
   password. Keep the password for CSC_KEY_PASSWORD.
4. [OWNER] Create an App Store Connect Team API key: App Store Connect > Users and Access >
   Integrations > Team Keys > Generate, role Developer. Download the AuthKey_<KEYID>.p8 file once.
   Record the Key ID and the Issuer ID shown on that page.
5. [OWNER] Record the Team ID from developer.apple.com > Membership details.
6. Encode the secrets (run on the owner machine, never commit the output):
   - macOS: `base64 -i DeveloperIDApplication.p12 | pbcopy`
   - Git Bash on Windows: `base64 -w0 DeveloperIDApplication.p12`
   - `base64 -w0 AuthKey_XXXX.p8` for APPLE_API_KEY_P8 (the CI job decodes it to a file).
7. [OWNER] Add repository secrets: CSC_LINK, CSC_KEY_PASSWORD, APPLE_API_KEY_P8, APPLE_API_KEY_ID,
   APPLE_API_ISSUER, APPLE_TEAM_ID.

Notes: electron-builder notarizes via @electron/notarize. An app-specific password (APPLE_ID set)
still works but the API key is preferred because it is not tied to a personal Apple ID.

## 2. Windows (Azure Trusted Signing, recommended)

1. [OWNER] Create an Azure subscription and a Trusted Signing account (region chosen here; the
   endpoint is https://<region>.codesigning.azure.net, e.g. eus for East US).
2. [OWNER] Complete identity validation for the publisher. Expect days to weeks.
3. [OWNER] Create a certificate profile of type Public Trust. Record the profile name, the account
   name, and the publisher name (must match the validated organization/individual name).
4. [OWNER] Create an Entra ID app registration (service principal) and a client secret. Record
   tenant ID, client ID, client secret.
5. [OWNER] Assign the role "Trusted Signing Certificate Profile Signer" on the certificate profile
   to the service principal.
6. [OWNER] Add repository secrets AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET.
7. [OWNER] Add repository variables AZURE_TS_ENDPOINT, AZURE_TS_ACCOUNT, AZURE_TS_PROFILE,
   AZURE_PUBLISHER_NAME.

## 3. Windows (OV/EV via cloud HSM, follow-up)

Not automated by this plan. If chosen: buy the certificate, complete organization validation,
install the vendor client on the signing machine, and sign by one of two routes:
- signtool with the vendor's CSP/KSP (for example DigiCert KeyLocker), or
- a custom electron-builder `win.sign` hook calling the vendor CLI.
Open a follow-up plan to add the hook and a CI runner that can reach the vendor.

## 4. Local builds

- Unsigned developer build (no certs needed): `cd app && npm run dist:unsigned`
- Signed mac build locally: set CSC_LINK, CSC_KEY_PASSWORD, APPLE_API_KEY, APPLE_API_KEY_ID,
  APPLE_API_ISSUER, APPLE_TEAM_ID, then `cd app && npm run dist:mac`
- Verify: `cd app && npm run verify:signature -- --target "dist/mac-universal/Agentic Assembly Line.app"`
  (adjust the path to the built .app or the .exe)

## 5. Release checklist

- [ ] Tag vX.Y.Z on main. Workflow `release-desktop` runs with REQUIRE_SIGNING=1.
- [ ] Both matrix jobs pass signature verification (no --allow-unsigned).
- [ ] Download the artifacts; on macOS run `spctl --assess --type execute -vv` on the app.
- [ ] On Windows, right-click the .exe > Properties > Digital Signatures shows the publisher.
- [ ] Updater plan has consumed latest.yml and latest-mac.yml.

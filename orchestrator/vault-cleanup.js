const fs = require('fs');
const path = require('path');

function cleanupVault(vaultRoot, projectSlug) {
  const projDir = path.join(vaultRoot, projectSlug);
  if (fs.existsSync(projDir)) {
    fs.rmSync(projDir, { recursive: true, force: true });
  }
}

module.exports = { cleanupVault };

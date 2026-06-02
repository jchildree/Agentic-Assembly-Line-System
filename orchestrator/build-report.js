function buildCompletionReport({ runId, projectSlug, summary, artifacts, openIssues }) {
  const artifactRows = artifacts.map(a =>
    `<tr><td>${esc(a.path)}</td><td><code>${esc(a.sha256.slice(0, 12))}...</code></td></tr>`
  ).join('\n');

  const issueItems = openIssues.map(i => `<li>${esc(i)}</li>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Build Completion Report -- ${esc(projectSlug)}</title></head>
<body>
<h1>Build Completion Report</h1>
<p><strong>Project:</strong> ${esc(projectSlug)}</p>
<p><strong>Run ID:</strong> ${esc(runId)}</p>
<h2>Summary</h2>
<p>${esc(summary)}</p>
<h2>Artifacts</h2>
<table>
<thead><tr><th>Path</th><th>SHA-256 (prefix)</th></tr></thead>
<tbody>
${artifactRows || '<tr><td colspan="2">No artifacts.</td></tr>'}
</tbody>
</table>
<h2>Open Non-Blocking Issues</h2>
${issueItems ? `<ul>${issueItems}</ul>` : '<p>None.</p>'}
</body>
</html>`;
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = { buildCompletionReport };

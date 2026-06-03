function buildQAReport({ runId, projectSlug, verdict, findings, openIssues, buildReportRef }) {
  const verdictLabel = { approved: 'APPROVED', blocked: 'BLOCKED', questions: 'QUESTIONS FOR INPUT AI' };
  const verdictClass = { approved: 'approved', blocked: 'blocked', questions: 'questions' };

  const findingRows = (findings || []).map(f =>
    `<tr><td>${esc(f.severity || 'info')}</td><td>${esc(f.description)}</td></tr>`
  ).join('\n');

  const issueItems = (openIssues || []).map(i => `<li>${esc(i)}</li>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>QA Report -- ${esc(projectSlug)}</title>
<style>
  .approved { color: #2a7d2a; } .blocked { color: #b00; } .questions { color: #804000; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #ccc; padding: 6px 10px; text-align: left; }
</style>
</head>
<body>
<h1>QA Report</h1>
<p><strong>Project:</strong> ${esc(projectSlug)}</p>
<p><strong>Run ID:</strong> ${esc(runId)}</p>
<p><strong>Verdict:</strong> <span class="${verdictClass[verdict] || ''}">${esc(verdictLabel[verdict] || verdict)}</span></p>
${buildReportRef ? `<p><strong>Build Report:</strong> ${esc(buildReportRef)}</p>` : ''}
<h2>Findings</h2>
<table>
<thead><tr><th>Severity</th><th>Description</th></tr></thead>
<tbody>
${findingRows || '<tr><td colspan="2">No findings.</td></tr>'}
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

module.exports = { buildQAReport };

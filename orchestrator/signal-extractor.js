function extractSignal(text, action) {
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        const candidate = text.slice(start, i + 1);
        try {
          const parsed = JSON.parse(candidate);
          if (parsed.action === action) return parsed;
        } catch { /* not valid JSON, keep scanning */ }
        start = -1;
      }
    }
  }
  return {};
}

module.exports = { extractSignal };

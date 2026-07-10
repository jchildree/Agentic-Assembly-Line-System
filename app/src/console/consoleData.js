// Static reference data transcribed verbatim from
// docs/design_handoff_ouroboros_console/Ouroboros Console.dc.html (script block).
// Design copy keeps its original typography (em-dashes, curly quotes, middots).

export const AG = {
  orchestrator: { name: 'Orchestrator', kicker: 'STATE MACHINE', provider: 'Node.js · local', color: '#8A8AB0', status: 'DISPATCHING',
    role: 'Owns the run state machine, adapter lifecycle, cost reporting and the vault write-gate. It runs no inference itself — it only choreographs the three lanes and sets AAL_AGENT_ID for the ACL hook.',
    write: '{slug}/handover/**  ·  _metadata.yml', read: '**  (everything)' },
  input: { name: 'Input AI', kicker: 'REQUIREMENTS', provider: 'Gemini · TBD (ADR-001A)', color: '#00D4FF', status: 'IDLE',
    role: 'Gathers requirements, writes docs / ADRs / designs, maintains the vault and asks the Owner clarifying questions under a per-phase question budget.',
    write: 'memory/input/**  ·  {slug}/memory/input/**', read: 'memory/**  ·  {slug}/docs/**  ·  handover/**' },
  build: { name: 'Build AI', kicker: 'IMPLEMENTATION', provider: 'Claude · Claude Code', color: '#39B549', status: 'RUNNING',
    role: 'Reads the Input handover, scaffolds folders lazily and writes code in the Input-declared languages only. No scope creep, no unrequested files.',
    write: 'memory/build/**  ·  {slug}/memory/build/**', read: 'memory/input/**  ·  memory/build/**  ·  {slug}/docs/**' },
  qa: { name: 'QA AI', kicker: 'CURMUDGEON REVIEW', provider: 'OpenAI · GPT', color: '#9B6BE7', status: 'IDLE',
    role: 'Reviews Build against Input in curmudgeon mode, files categorized reports and gates the phase transition. Its private memory is ACL-isolated so it never softens.',
    write: 'memory/qa/**  (private, ACL)  ·  {slug}/docs/**', read: '{slug}/memory/**  ·  docs/**  ·  handover/**' },
  uat: { name: 'UAT Create', kicker: 'ACCEPTANCE PACKAGING', provider: 'Local · scripted', color: '#FFB300', status: 'IDLE',
    role: 'Packages user-acceptance scripts, runs the UAT loop and prepares an Owner hand-off the human can open with zero extra context in under fifteen minutes.',
    write: '{slug}/uat/**', read: '{slug}/docs/**  ·  handover/**' },
  owner: { name: 'Owner UAT', kicker: 'HUMAN GATE', provider: 'Joseph Childree', color: '#1E9AFF', status: 'WAITING',
    role: 'Executes the UAT package, ratifies ADRs and signs off pass / fail. The human stays in this loop on purpose — AI-driven UAT is explicitly out of scope for v1.0.',
    write: 'ADR ratification  ·  UAT sign-off', read: '{slug}/uat/**  ·  docs/**' },
  vault: { name: 'Obsidian Vault', kicker: 'LLM WIKI · SHARED MEMORY', provider: 'Markdown + YAML · git', color: '#39B549', status: '3 ZONES',
    role: 'The single shared state substrate. Per-lane write-scopes are enforced by vault-acl.js reading .vault-acl.json, so no agent can ever step outside its lane.',
    write: 'memory/{input,build,qa}/  ·  {slug}/memory/**', read: 'ACL-gated per agent' }
};

export const EDGES = [
  'M360 110 A210 210 0 0 1 542 215',
  'M542 215 A210 210 0 0 1 542 425',
  'M542 425 A210 210 0 0 1 360 530',
  'M360 530 A210 210 0 0 1 178 425',
  'M178 425 A210 210 0 0 1 178 215',
  'M178 215 A210 210 0 0 1 360 110'
];

export const NODE_POS = {
  orchestrator: [360, 110], input: [542, 215], build: [542, 425],
  qa: [360, 530], uat: [178, 425], owner: [178, 215], vault: [360, 320]
};

export const NODE_BORDERS = {
  orchestrator: '#3A3A55', input: '#14384A', build: '#1B3A22',
  qa: '#2A1E45', uat: '#3A2E10', owner: '#143050'
};

export const RAIL_DEF = [
  { id: 'canvas', glyph: '◈', label: 'Canvas', tint: '#39B549' },
  { id: 'memories', glyph: '▤', label: 'Memory', tint: '#00D4FF' },
  { id: 'bots', glyph: '▚', label: 'Bots', tint: '#9B6BE7' },
  { id: 'chats', glyph: '▭', label: 'Chats', tint: '#1E9AFF' },
  { id: 'files', glyph: '▧', label: 'Files', tint: '#FFB300' },
  { id: 'costs', glyph: '$', label: 'Costs', tint: '#39B549' }
];

export const MODULE_TITLES = {
  canvas: ['Assembly Line', 'Live run topology · NGON Update'],
  memories: ['Memory', 'LLM Wiki · Obsidian vault'],
  bots: ['Bots', 'Provider lane configuration'],
  chats: ['Chats', 'Steer an agent directly'],
  files: ['Files', 'Work directory · NGON Update'],
  costs: ['Costs', 'Spend & cap enforcement'],
  settings: ['Config', 'Appearance & governance']
};

export const VAULT_ZONES = [
  { path: 'memory/input/', color: '#00D4FF', write: 'input+build', read: 'all', count: 12, latest: 'requirements-ngon.md · 3m ago' },
  { path: 'memory/build/', color: '#39B549', write: 'build', read: 'input+build+qa', count: 8, latest: 'scaffold-notes.md · 1m ago' },
  { path: 'memory/qa/', color: '#9B6BE7', write: 'qa only 🔒', read: 'qa only', count: 5, latest: 'review-log.md · private' },
  { path: 'NGON Update/memory/input/', color: '#00D4FF', write: 'input', read: 'all', count: 4, latest: 'adr-draft-003.md · 5m ago' },
  { path: 'NGON Update/handover/', color: '#8A8AB0', write: 'orchestrator', read: 'all', count: 3, latest: 'PHASE-03-INPUT-TO-BUILD.md' },
  { path: 'NGON Update/docs/', color: '#FFB300', write: 'input+qa', read: 'all', count: 9, latest: 'phase-registry.md · synced' }
];

export const BOT_CARDS = [
  { lane: 'INPUT LANE', name: 'Gemini', model: 'gemini · perMIn $0.075', color: '#00D4FF', border: '#14384A', pillBg: '#08161C', status: 'TBD ADR-001A', rin: '$0.075', rout: '$0.300', cost: '$0.0022' },
  { lane: 'BUILD LANE', name: 'Claude', model: 'claude · Claude Code', color: '#39B549', border: '#1B3A22', pillBg: '#0A1810', status: 'ACTIVE', rin: '$0.003', rout: '$0.015', cost: '$0.0000' },
  { lane: 'QA LANE', name: 'OpenAI', model: 'gpt · curmudgeon', color: '#9B6BE7', border: '#2A1E45', pillBg: '#140C24', status: 'IDLE', rin: '$0.005', rout: '$0.015', cost: '$0.0000' }
];

export const COST_LANES = [
  { name: 'Input AI', prov: 'Gemini', usd: '0.0022', color: '#00D4FF', bar: '100%' },
  { name: 'Build AI', prov: 'Claude', usd: '0.0000', color: '#39B549', bar: '2%' },
  { name: 'QA AI', prov: 'OpenAI', usd: '0.0000', color: '#9B6BE7', bar: '2%' }
];

export const OTHER_MAP = {
  chats: { hint: 'AGENT THREADS · steer a lane between invocations', rows: [
    { label: 'Build AI — “scaffold only the js lane, no python”', meta: 'Claude · 2m', color: '#39B549' },
    { label: 'Input AI — “tighten ADR-003 envelope schema”', meta: 'Gemini · 6m', color: '#00D4FF' },
    { label: 'QA AI — read-only, review thread', meta: 'OpenAI · locked', color: '#9B6BE7' } ] },
  files: { hint: 'WORK DIRECTORY · chokidar live tree', rows: [
    { label: 'docs/', meta: 'dir', color: '#FFB300' },
    { label: 'vault/NGON Update/handover/', meta: 'dir', color: '#8A8AB0' },
    { label: 'src/ngon/index.js', meta: 'file · +42', color: '#39B549' },
    { label: 'PHASE-03-INPUT-TO-BUILD.md', meta: 'envelope', color: '#00D4FF' },
    { label: 'cost-report.json', meta: 'file', color: '#6B6B8A' } ] },
  settings: { hint: 'APPEARANCE & GOVERNANCE', rows: [
    { label: 'Theme · Dark (Ouroboros)', meta: 'active', color: '#39B549' },
    { label: 'Accent · Green', meta: 'active', color: '#39B549' },
    { label: 'Loader · Organic', meta: 'set', color: '#00D4FF' },
    { label: 'UAT default · Manual (ADR-006)', meta: 'locked', color: '#FFB300' },
    { label: 'Cost cap default · $5.00', meta: 'editable', color: '#1E9AFF' } ] }
};

export const DEFAULT_LOG_TAIL = [
  { text: '[AAL] STATE BUILD_RUNNING', color: '#39B549' },
  { text: '[build] reading INPUT→BUILD envelope', color: '#8A8AB0' },
  { text: '[build] scaffolding declared langs: js', color: '#8A8AB0' },
  { text: '[acl]  write memory/build/notes.md ✓', color: '#4FB87A' },
  { text: '[cost] lane build $0.0000 · run $0.0022', color: '#6B6B8A' }
];

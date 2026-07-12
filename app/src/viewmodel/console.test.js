import {
  STAGES, LABELS, STATE_NAMES, LANE_COLORS,
  stageIndexFromState, effectiveIdx, stateColor, nodeFlags, scrubStops,
  inspectorSelection, railItems, capPct, laneBars, costStats,
  logTailFromLogs, fileRowsFromTree, playNextIdx, playPrevIdx,
  agentLiveStatus, botCards,
} from './console.js';

describe('stageIndexFromState', () => {
  test('maps each state name to its index', () => {
    STATE_NAMES.forEach((name, i) => expect(stageIndexFromState(name)).toBe(i));
  });
  test('unknown or missing state -> -1', () => {
    expect(stageIndexFromState('ABORTED')).toBe(-1);
    expect(stageIndexFromState(null)).toBe(-1);
  });
});

describe('effectiveIdx', () => {
  test('manual override wins over live state', () => {
    expect(effectiveIdx('QA_RUNNING', 4)).toBe(4);
    expect(effectiveIdx('QA_RUNNING', 0)).toBe(0);
  });
  test('falls back to live state when manual is null', () => {
    expect(effectiveIdx('QA_RUNNING', null)).toBe(2);
  });
  test('defaults to 0 with no live state and no manual', () => {
    expect(effectiveIdx(null, null)).toBe(0);
    expect(effectiveIdx('ABORTED', null)).toBe(0);
  });
});

describe('stateColor', () => {
  test('lane color per stage', () => {
    expect(stateColor(0)).toBe('#00D4FF');
    expect(stateColor(1)).toBe('#39B549');
    expect(stateColor(4)).toBe('#1E9AFF');
  });
  test('green at complete (idx>=5)', () => {
    expect(stateColor(5)).toBe('#39B549');
  });
});

describe('nodeFlags', () => {
  test('active node matches stage, orchestrator never done', () => {
    const f = nodeFlags(1);
    expect(f.build.active).toBe(true);
    expect(f.build.done).toBe(false);
    expect(f.input.active).toBe(false);
    expect(f.input.done).toBe(true);
    expect(f.qa.done).toBe(false);
    expect(f.orchestrator.done).toBe(false);
  });
  test('idx 0: nothing done, input active', () => {
    const f = nodeFlags(0);
    expect(f.input.active).toBe(true);
    expect(Object.values(f).every(v => !v.done)).toBe(true);
  });
  test('idx 5: all lanes done, none active', () => {
    const f = nodeFlags(5);
    expect(Object.values(f).every(v => !v.active)).toBe(true);
    expect(f.owner.done).toBe(true);
    expect(f.orchestrator.done).toBe(false);
  });
});

describe('scrubStops', () => {
  test('active stop: lane dot, white ring, glow, colored label', () => {
    const s = scrubStops(1)[1];
    expect(s).toMatchObject({
      label: 'Build', dot: '#39B549', ring: '#FFFFFF',
      glow: '0 0 10px #39B549', txt: '#39B549', index: 1,
    });
  });
  test('done stop: lane dot+ring, no glow, light text', () => {
    const s = scrubStops(2)[0];
    expect(s).toMatchObject({ dot: '#00D4FF', ring: '#00D4FF', glow: 'none', txt: '#B9B9CC' });
  });
  test('future stop: dark dot, neutral ring, faint text', () => {
    const s = scrubStops(0)[3];
    expect(s).toMatchObject({ dot: '#12141F', ring: '#2A2C40', glow: 'none', txt: '#55576E' });
  });
  test('six stops with Done green at the end', () => {
    const stops = scrubStops(5);
    expect(stops).toHaveLength(6);
    expect(stops[5]).toMatchObject({ label: 'Done', dot: '#39B549' });
  });
});

describe('inspectorSelection', () => {
  test('explicit selection wins', () => {
    expect(inspectorSelection('qa', 1)).toBe('qa');
  });
  test('defaults to active stage agent', () => {
    expect(inspectorSelection(null, 1)).toBe('build');
  });
  test('defaults to vault when complete', () => {
    expect(inspectorSelection(null, 5)).toBe('vault');
  });
});

describe('railItems', () => {
  const railDef = [
    { id: 'canvas', glyph: 'a', label: 'Canvas', tint: '#39B549' },
    { id: 'costs', glyph: 'b', label: 'Costs', tint: '#00D4FF' },
  ];
  test('active item keeps tint, inactive greyed', () => {
    const items = railItems('canvas', railDef);
    expect(items[0]).toMatchObject({ active: true, tint: '#39B549' });
    expect(items[1]).toMatchObject({ active: false, tint: '#7E7E9E' });
  });
});

describe('capPct', () => {
  test('ratio as percent string', () => {
    expect(capPct(1, 4)).toBe('25%');
  });
  test('clamps at 100%', () => {
    expect(capPct(9, 4)).toBe('100%');
  });
  test('cap <= 0 -> 0%', () => {
    expect(capPct(1, 0)).toBe('0%');
    expect(capPct(1, -2)).toBe('0%');
  });
});

describe('laneBars', () => {
  test('normalizes to max lane with 2% floor', () => {
    const bars = laneBars({ input: 0.0022, build: 0, qa: 0 });
    expect(bars.input).toMatchObject({ usd: '0.0022', bar: '100%' });
    expect(bars.build).toMatchObject({ usd: '0.0000', bar: '2%' });
  });
  test('empty totals -> empty object', () => {
    expect(laneBars({})).toEqual({});
  });
});

describe('costStats', () => {
  const entries = [
    { totalUsd: 0.01, cacheSavingsUsd: 0.002, lanes: { input: 0.006, build: 0.004 } },
    { totalUsd: 0.02, cacheSavingsUsd: 0, lanes: { input: 0.02 } },
  ];
  test('sums totals, savings, and per-lane spend', () => {
    const s = costStats(entries);
    expect(s.totalUsd).toBeCloseTo(0.03);
    expect(s.cacheSavedUsd).toBeCloseTo(0.002);
    expect(s.laneTotals.input).toBeCloseTo(0.026);
    expect(s.laneTotals.build).toBeCloseTo(0.004);
  });
  test('empty ledger -> zeros', () => {
    expect(costStats([])).toEqual({ totalUsd: 0, cacheSavedUsd: 0, laneTotals: {} });
  });
});

describe('logTailFromLogs', () => {
  test('takes last n lines and color-codes them', () => {
    const logs = [
      'noise',
      '[AAL] STATE BUILD_RUNNING',
      '[acl] write memory/build/notes.md ok',
      '[cost] lane build $0.0000',
      'ERROR: adapter failed',
      'plain line',
    ];
    const tail = logTailFromLogs(logs, 5);
    expect(tail).toHaveLength(5);
    expect(tail[0]).toEqual({ text: '[AAL] STATE BUILD_RUNNING', color: '#39B549' });
    expect(tail[1].color).toBe('#4FB87A');
    expect(tail[2].color).toBe('#6B6B8A');
    expect(tail[3].color).toBe('#FF6060');
    expect(tail[4].color).toBe('#8A8AB0');
  });
  test('empty logs -> empty array', () => {
    expect(logTailFromLogs([], 5)).toEqual([]);
  });
});

describe('fileRowsFromTree', () => {
  test('dirs amber, md envelopes cyan, files green', () => {
    const rows = fileRowsFromTree([
      { path: 'docs', type: 'dir' },
      { path: 'PHASE-03.md', type: 'file' },
      { path: 'src/index.js', type: 'file' },
    ]);
    expect(rows[0]).toMatchObject({ label: 'docs', meta: 'dir', color: '#FFB300' });
    expect(rows[1]).toMatchObject({ color: '#00D4FF', meta: 'envelope' });
    expect(rows[2]).toMatchObject({ color: '#39B549', meta: 'file' });
  });
});

describe('play stepping', () => {
  test('wraps mod 6 in both directions', () => {
    expect(playNextIdx(5)).toBe(0);
    expect(playNextIdx(1)).toBe(2);
    expect(playPrevIdx(0)).toBe(5);
    expect(playPrevIdx(3)).toBe(2);
  });
});

describe('agentLiveStatus', () => {
  test('marks the active lane', () => {
    expect(agentLiveStatus('build', 1, true)).toBe('RUNNING');
  });
  test('marks completed lanes DONE', () => {
    expect(agentLiveStatus('input', 1, true)).toBe('DONE');
  });
  test('marks future lanes IDLE', () => {
    expect(agentLiveStatus('qa', 1, true)).toBe('IDLE');
  });
  test('active but not running reads SCRUB', () => {
    expect(agentLiveStatus('build', 1, false)).toBe('SCRUB');
  });
  test('orchestrator dispatches while running', () => {
    expect(agentLiveStatus('orchestrator', 1, true)).toBe('DISPATCHING');
    expect(agentLiveStatus('orchestrator', 1, false)).toBe('IDLE');
  });
  test('vault is always ACL-gated', () => {
    expect(agentLiveStatus('vault', 0, false)).toBe('ACL-GATED');
  });
});

describe('botCards', () => {
  const defs = [{ key: 'input', lane: 'INPUT LANE' }, { key: 'build', lane: 'BUILD LANE' }];
  test('binds status and lane cost from live data', () => {
    const cards = botCards(defs, 1, true, { build: 0.0123 });
    expect(cards[0].status).toBe('DONE');
    expect(cards[1].status).toBe('RUNNING');
    expect(cards[1].cost).toBe('$0.0123');
    expect(cards[0].cost).toBe('$0.0000');
  });
});

describe('constants', () => {
  test('stage arrays aligned', () => {
    expect(STAGES).toHaveLength(6);
    expect(LABELS).toHaveLength(6);
    expect(STATE_NAMES).toHaveLength(6);
    expect(LANE_COLORS.build).toBe('#39B549');
  });
});

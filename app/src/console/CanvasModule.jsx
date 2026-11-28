import React, { useRef, useState, useEffect } from 'react';
import { EDGES, NODE_POS, NODE_BORDERS, AG } from './consoleData.js';
import { stateColor, nodeFlags, scrubStops, LANE_COLORS } from '../viewmodel/console.js';
import './CanvasModule.css';

const NODE_KEYS = ['orchestrator', 'input', 'build', 'qa', 'uat', 'owner'];

function TopologySvg({ idx }) {
  const color = stateColor(idx);
  return (
    <svg
      key={idx}
      className="oc-canvas-svg"
      viewBox="0 0 720 640"
      width="100%"
      height="100%"
    >
      <path d="M360 320 L542 215" stroke="#1C2A22" strokeWidth="1.5" />
      <path d="M360 320 L542 425" stroke="#1C2A22" strokeWidth="1.5" />
      <path d="M360 320 L360 530" stroke="#1C2A22" strokeWidth="1.5" />
      <path d="M360 320 L178 425" stroke="#191B2C" strokeWidth="1.2" strokeDasharray="3 5" />
      <path d="M360 320 L178 215" stroke="#191B2C" strokeWidth="1.2" strokeDasharray="3 5" />
      <path d="M360 320 L360 110" stroke="#191B2C" strokeWidth="1.2" strokeDasharray="3 5" />
      <path d="M360 110 A210 210 0 0 1 542 215" fill="none" stroke="#20233A" strokeWidth="2" />
      <path d="M542 215 A210 210 0 0 1 542 425" fill="none" stroke="#20233A" strokeWidth="2" />
      <path d="M542 425 A210 210 0 0 1 360 530" fill="none" stroke="#20233A" strokeWidth="2" />
      <path d="M360 530 A210 210 0 0 1 178 425" fill="none" stroke="#20233A" strokeWidth="2" />
      <path d="M178 425 A210 210 0 0 1 178 215" fill="none" stroke="#20233A" strokeWidth="2" />
      <path d="M178 215 A210 210 0 0 1 360 110" fill="none" stroke="#20233A" strokeWidth="2" />
      <path
        id="oc-active-edge"
        d={EDGES[idx % EDGES.length]}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeDasharray="7 11"
        style={{
          animation: 'oc-dashflow .9s linear infinite',
          filter: 'drop-shadow(0 0 6px ' + color + ')',
        }}
      />
      <circle r="4" fill={color} style={{ filter: 'drop-shadow(0 0 6px ' + color + ')' }}>
        <animateMotion dur="2s" begin="0s" repeatCount="indefinite">
          <mpath href="#oc-active-edge" />
        </animateMotion>
      </circle>
      <circle r="3" fill="#FFFFFF" opacity="0.9">
        <animateMotion dur="2s" begin="0.7s" repeatCount="indefinite">
          <mpath href="#oc-active-edge" />
        </animateMotion>
      </circle>
      <circle r="3.5" fill={color} opacity="0.7">
        <animateMotion dur="2s" begin="1.3s" repeatCount="indefinite">
          <mpath href="#oc-active-edge" />
        </animateMotion>
      </circle>
    </svg>
  );
}

function NodeCard({ k, flags, onSelect }) {
  const [x, y] = NODE_POS[k];
  const ag = AG[k];
  const laneColor = LANE_COLORS[k] || ag.color;
  const haloHeight = k === 'orchestrator' ? 78 : 82;
  return (
    <div
      className="oc-node"
      style={{ left: x + 'px', top: y + 'px' }}
      onClick={() => onSelect(k)}
    >
      {flags.active && (
        <div
          className="oc-node-halo"
          style={{
            width: '164px',
            height: haloHeight + 'px',
            border: '1px solid ' + laneColor,
            boxShadow: '0 0 30px ' + laneColor,
          }}
        />
      )}
      <div className="oc-node-card" style={{ borderColor: NODE_BORDERS[k] }}>
        {flags.done && (
          <div className="oc-node-check" style={{ background: ag.color }}>
            {'✓'}
          </div>
        )}
        <div className="oc-node-kicker-row">
          <span className="oc-node-swatch" style={{ background: ag.color }} />
          <span className="oc-node-kicker" style={{ color: ag.color }}>{ag.kicker}</span>
        </div>
        <div className="oc-node-name">{ag.name}</div>
        <div className="oc-node-provider">{ag.provider}</div>
      </div>
    </div>
  );
}

function VaultHub({ onSelect }) {
  const [x, y] = NODE_POS.vault;
  return (
    <div
      className="oc-vault"
      style={{ left: x + 'px', top: y + 'px' }}
      onClick={() => onSelect('vault')}
    >
      <div className="oc-vault-ring" />
      <div className="oc-vault-card">
        <div className="oc-vault-kicker">LLM WIKI</div>
        <div className="oc-vault-title">VAULT</div>
        <div className="oc-vault-chips">
          <span className="oc-vault-chip" style={{ color: '#00D4FF' }}>input</span>
          <span className="oc-vault-chip" style={{ color: '#39B549' }}>build</span>
          <span className="oc-vault-chip is-qa" style={{ color: '#9B6BE7' }}>
            {'qa\u{1F512}'}
          </span>
        </div>
      </div>
    </div>
  );
}

function Scrubber({ idx, onScrub }) {
  const stops = scrubStops(idx);
  return (
    <div className="oc-scrubber">
      {stops.map((s, i) => (
        <React.Fragment key={s.label}>
          <div className="oc-scrub-stop" onClick={() => onScrub(s.index)}>
            <div
              className="oc-scrub-dot"
              style={{ background: s.dot, border: '1px solid ' + s.ring, boxShadow: s.glow }}
            />
            <span className="oc-scrub-label" style={{ color: s.txt }}>{s.label}</span>
          </div>
          {i < stops.length - 1 && <div className="oc-scrub-line" />}
        </React.Fragment>
      ))}
    </div>
  );
}

export default function CanvasModule({ idx, selected, onSelect, onScrub }) {
  const flags = nodeFlags(idx);
  const stageRef = useRef(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setScale(Math.min(width / 720, height / 640, 1));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div className="oc-canvas-stage" ref={stageRef}>
      <div className="oc-canvas-watermark">{'ASSEMBLY LINE - LIVE TOPOLOGY'}</div>
      <div className="oc-canvas-frame" style={{ transform: 'scale(' + scale + ')', transformOrigin: 'center center' }}>
        <TopologySvg idx={idx} />
        <VaultHub onSelect={onSelect} />
        {NODE_KEYS.map(k => (
          <NodeCard key={k} k={k} flags={flags[k]} onSelect={onSelect} />
        ))}
      </div>
      <Scrubber idx={idx} onScrub={onScrub} />
    </div>
  );
}

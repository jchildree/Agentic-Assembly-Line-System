import { useEffect, useState } from 'react';
import { getSpinDurationMs } from './loadingProgress';
import OrganicLoader from './OrganicLoader';
import './LoadingScreen.css';

const RAMP_MS = 1800;
const EXPAND_MS = 600;
const REVEAL_MS = 2000;

export default function LoadingScreen({ brandName, onComplete, loaderId = 'l01' }) {
  const [percent, setPercent] = useState(0);
  const [phase, setPhase] = useState('spin');

  useEffect(() => {
    let raf;
    let start;
    const tick = (now) => {
      if (start === undefined) start = now;
      const next = Math.min(100, Math.round(((now - start) / RAMP_MS) * 100));
      setPercent(next);
      if (next < 100) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (percent < 100) return;
    setPhase('expand');
    const toReveal = setTimeout(() => setPhase('reveal'), EXPAND_MS);
    const toComplete = setTimeout(() => onComplete(), EXPAND_MS + REVEAL_MS);
    return () => {
      clearTimeout(toReveal);
      clearTimeout(toComplete);
    };
  }, [percent, onComplete]);

  return (
    <div
      className={`loading-overlay phase-${phase}`}
      style={{ backgroundImage: "url('./ourobores-icon.png')" }}
    >
      <div
        className="loading-logo"
        style={{ '--spin-duration': `${getSpinDurationMs(percent)}ms` }}
      >
        <OrganicLoader name={loaderId} size={120} title="Loading Ourobores" />
      </div>
      <div className="loading-brand">{brandName}</div>
    </div>
  );
}

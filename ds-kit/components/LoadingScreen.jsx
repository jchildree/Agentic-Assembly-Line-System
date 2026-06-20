import { useEffect, useState } from 'react';
import '../styles/components.css';

const RAMP_MS = 1800;
const EXPAND_MS = 600;
const REVEAL_MS = 2000;
const SPIN_MS_SLOW = 1400;
const SPIN_MS_FAST = 300;

function getSpinDurationMs(percent) {
  const clamped = Math.max(0, Math.min(100, percent));
  return Math.round(SPIN_MS_SLOW - (clamped / 100) * (SPIN_MS_SLOW - SPIN_MS_FAST));
}

/**
 * Full-screen brand loading overlay. A logo spins faster as progress ramps to
 * 100%, then expands and reveals the app. Calls `onComplete` when finished.
 * @category Feedback
 */
export function LoadingScreen({ brandName = 'OUROBORES', logoSrc, onComplete = () => {} }) {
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
    <div className={`loading-overlay phase-${phase}`}>
      {logoSrc
        ? <img src={logoSrc} alt={brandName} className="loading-logo" style={{ '--spin-duration': `${getSpinDurationMs(percent)}ms` }} />
        : <div className="loading-logo loading-logo-fallback" style={{ '--spin-duration': `${getSpinDurationMs(percent)}ms` }} />}
      <div className="loading-brand">{brandName}</div>
    </div>
  );
}

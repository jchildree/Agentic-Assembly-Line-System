import { useEffect, useState } from 'react';
// Namespace import required: loadingProgress.js is CommonJS; Rollup (vite build) can't statically resolve named imports from it.
import * as loadingProgress from './loadingProgress';
import './LoadingScreen.css';

const { getLoadingPercent, getSpinDurationMs } = loadingProgress;

const EXPAND_MS = 600;
const REVEAL_MS = 2000;

export default function LoadingScreen({ stageId, brandName, onComplete }) {
  const [phase, setPhase] = useState('spin');
  const percent = getLoadingPercent(stageId);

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
      <img
        src="ourobores-icon.png"
        alt="Ourobores"
        className="loading-logo"
        style={{ '--spin-duration': `${getSpinDurationMs(percent)}ms` }}
      />
      <div className="loading-brand">{brandName}</div>
    </div>
  );
}

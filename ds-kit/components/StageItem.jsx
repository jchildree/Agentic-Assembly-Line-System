import '../styles/components.css';

/**
 * One row in a pipeline stage list: a status dot plus a label. `state` drives
 * the color -- muted when idle, glowing cyan when active, green when done.
 * @category Feedback
 */
export function StageItem({ label, state = 'idle' }) {
  const cls = state === 'active' ? 'stage stage-active' : state === 'done' ? 'stage stage-done' : 'stage';
  return (
    <div className={cls}>
      <span className="stage-dot" />
      <span>{label}</span>
    </div>
  );
}

import '../styles/components.css';

/**
 * Terminal-style outcome badge for a finished run. `ok` toggles the green
 * success treatment vs the red failure treatment.
 * @category Feedback
 */
export function ExitBadge({ ok = true, children }) {
  return (
    <div className={`exit-badge ${ok ? 'exit-ok' : 'exit-fail'}`}>
      {children || (ok ? 'EXIT 0' : 'EXIT 1')}
    </div>
  );
}

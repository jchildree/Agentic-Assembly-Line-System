import '../styles/components.css';

/**
 * Labeled text input. The uppercase Orbitron label sits above a monospace
 * field with the cyan focus ring. Extra props pass through to the `<input>`.
 * @category Forms
 */
export function Input({ label, ...rest }) {
  return (
    <div className="form">
      {label && <label className="field-label">{label}</label>}
      <input className="field-input" {...rest} />
    </div>
  );
}

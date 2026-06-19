import '../styles/components.css';

/**
 * Primary action button in the Ourobores terminal style. `variant` selects the
 * gradient/solid treatment; renders a native `<button>` so all button props pass through.
 * @category Forms
 */
export function Button({ variant = 'start', children, ...rest }) {
  return (
    <button className={`btn btn-${variant}`} {...rest}>
      {children}
    </button>
  );
}

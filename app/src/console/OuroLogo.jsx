import './OuroLogo.css';

export default function OuroLogo({ size = 44 }) {
  return (
    <div className="ouro-logo" style={{ width: size, height: size }}>
      <img className="ouro-logo-ring" src="./ouro-ring.png" alt="" />
      <img className="ouro-logo-center" src="./ouro-center.png" alt="Ouroboros" />
    </div>
  );
}

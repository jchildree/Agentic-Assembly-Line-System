import { normalizeLoaderId } from './loaderRegistry';
import './OrganicLoaders.css';

const BASE = 104;

export default function OrganicLoader({ name = 'l01', size = 104, className = '', title = 'Loading' }) {
  const id = normalizeLoaderId(name);
  const scale = size / BASE;
  return (
    <span
      className={`organic-loader ${className}`.trim()}
      style={{ width: size, height: size }}
      role="img"
      aria-label={title}
    >
      <span className="organic-loader-inner" style={{ '--ol-scale': scale }}>
        {shapeFor(id)}
      </span>
    </span>
  );
}

function shapeFor(id) {
  switch (id) {
    case 'l01':
      return (
        <svg className="l01" width="104" height="104" viewBox="-52 -52 104 104">
          <path className="stroke" strokeWidth="6" d="M40,-23 A46,46 0 1,1 12,-44" />
        </svg>
      );
    case 'l02':
      return (
        <svg className="l02" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke" strokeWidth="2" opacity=".12" r="46" />
          <path className="stroke snake" strokeWidth="5" d="M0,-46 A46,46 0 1,1 -0.01,-46" />
        </svg>
      );
    case 'l03':
      return (
        <svg className="l03" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke r3" strokeWidth="3" r="46" />
          <circle className="stroke r2" strokeWidth="3" r="46" />
          <circle className="stroke r1" strokeWidth="3" r="46" />
        </svg>
      );
    case 'l04':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l04"><path className="stroke" strokeWidth="6" d="M0,-46 A46,46 0 1,1 -0.01,-46" /></g>
        </svg>
      );
    case 'l05':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l05"><path className="stroke" strokeWidth="4"
            d="M0,0 m0,-4 a4,4 0 1,1 -0.1,0 M0,0 m0,-13 a13,13 0 1,1 -0.1,0 M0,0 m0,-23 a23,23 0 1,1 -0.1,0 M0,0 m0,-34 a34,34 0 1,1 -0.1,0 M0,0 m0,-45 a45,45 0 1,1 -0.1,0" /></g>
        </svg>
      );
    case 'l06':
      return (
        <svg className="l06" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke ring" strokeWidth="8" r="43" />
        </svg>
      );
    case 'l07':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l07"><path className="stroke" strokeWidth="5"
            d="M0,-46 C26,-46 46,-26 46,0 C46,26 26,46 0,46 C-26,46 -46,26 -46,0 C-46,-26 -26,-46 0,-46 Z" /></g>
        </svg>
      );
    case 'l08':
      return (
        <svg className="l08" width="104" height="104" viewBox="-52 -52 104 104">
          <path className="stroke a" strokeWidth="5" d="M0,-44 A44,44 0 0,1 38,22" />
          <path className="stroke b" strokeWidth="5" d="M0,44 A44,44 0 0,1 -38,-22" />
        </svg>
      );
    case 'l09':
      return (
        <svg className="l09" width="104" height="104" viewBox="0 0 120 120">
          <circle className="s1" r="7"   fill="currentColor" />
          <circle className="s2" r="6.2" fill="currentColor" />
          <circle className="s3" r="5.4" fill="currentColor" />
          <circle className="s4" r="4.6" fill="currentColor" />
          <circle className="s5" r="3.8" fill="currentColor" />
          <circle className="s6" r="3"   fill="currentColor" />
        </svg>
      );
    case 'l10':
      return <div className="l10"><div className="sweep" /></div>;
    case 'l11':
      return <div className="l11"><span /><span /><span /></div>;
    case 'l12':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l12"><path className="stroke" strokeWidth="5" d="M0,-46 A46,46 0 1,1 -0.01,-46" /></g>
        </svg>
      );
    case 'l13': {
      const N = 12, R = 40;
      const dots = Array.from({ length: N }, (_, i) => {
        const a = (i / N) * Math.PI * 2 - Math.PI / 2;
        return (
          <circle
            key={i}
            cx={(Math.cos(a) * R).toFixed(2)}
            cy={(Math.sin(a) * R).toFixed(2)}
            r="4.5"
            fill="currentColor"
            style={{ animationDelay: `${(-(i / N) * 1.5).toFixed(3)}s` }}
          />
        );
      });
      return <svg className="l13" width="104" height="104" viewBox="-52 -52 104 104">{dots}</svg>;
    }
    case 'l14':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l14">
            <path className="stroke" strokeWidth="6" d="M0,-44 A22,22 0 0,1 0,0 A22,22 0 0,0 0,44 A44,44 0 0,0 0,-44 Z" />
          </g>
        </svg>
      );
    case 'l15':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l15"><path className="stroke" strokeWidth="5" d="M0,-46 A46,46 0 1,1 -0.01,-46" /></g>
        </svg>
      );
    case 'l16':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l16">
            <path className="stroke" strokeWidth="4" opacity=".5" d="M0,-44 A44,44 0 0,1 31,31" />
            <circle className="drop" cx="0" cy="-44" r="7" fill="currentColor" />
          </g>
        </svg>
      );
    case 'l17':
      return (
        <svg className="l17" width="104" height="104" viewBox="-52 -52 104 104">
          <path className="stroke o" strokeWidth="5" d="M0,-46 A46,46 0 0,1 40,23" />
          <path className="stroke i" strokeWidth="5" d="M0,-28 A28,28 0 0,1 -24,14" />
        </svg>
      );
    case 'l18':
      return (
        <div className="l18">
          <svg width="156" height="104" viewBox="0 0 156 104">
            <path className="stroke" strokeWidth="5"
              d="M0,52 Q13,20 26,52 T52,52 T78,52 T104,52 T130,52 T156,52" />
          </svg>
        </div>
      );
    case 'l19':
      return (
        <svg className="l19" width="104" height="104" viewBox="-52 -52 104 104">
          <circle className="stroke glow" strokeWidth="10" r="40" opacity=".15" />
          <circle className="stroke" strokeWidth="5" r="40" />
        </svg>
      );
    case 'l20':
      return (
        <svg width="104" height="104" viewBox="-52 -52 104 104">
          <g className="l20">
            <path className="stroke" strokeWidth="2" opacity=".12"
              d="M0,-44 C24,-46 48,-22 44,2 C46,26 22,46 0,44 C-26,46 -46,24 -44,-2 C-46,-26 -24,-46 0,-44 Z" />
            <path className="stroke flow" strokeWidth="5"
              d="M0,-44 C24,-46 48,-22 44,2 C46,26 22,46 0,44 C-26,46 -46,24 -44,-2 C-46,-26 -24,-46 0,-44 Z" />
          </g>
        </svg>
      );
    default:
      return shapeFor('l01');
  }
}

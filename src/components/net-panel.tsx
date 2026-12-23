import {useId} from 'react';
import {ArrowDownRight, ArrowUpRight, Plus} from 'lucide-react';

const number = new Intl.NumberFormat('tr-TR', {maximumFractionDigits: 2});
const signed = new Intl.NumberFormat('tr-TR', {maximumFractionDigits: 2, signDisplay: 'exceptZero'});

export function NetSummary({latest, average, change, changeLabel, count, monthly = false}: {
  latest: number; average: boolean; change: number | null; changeLabel: string; count: number; monthly?: boolean;
}) {
  return <div className={`net-summary ${monthly ? 'monthly-exam-summary' : 'exam-chart-summary'}`} aria-live="polite">
    <div className="net-result">
      <span className="sr-only">{average ? 'Son ortalama' : 'Son net'}</span>
      <strong>{number.format(latest)}</strong>
      <span>{average ? 'net ort.' : 'net'}</span>
    </div>
    <div className="net-change" hidden={change === null}>
      <strong className={change && change < 0 ? 'net-loss' : undefined}>
        {change !== null && change > 0 && <ArrowUpRight aria-hidden="true"/>}
        {change !== null && change < 0 && <ArrowDownRight aria-hidden="true"/>}
        {change === null ? '—' : signed.format(change)}
      </strong>
      <span>{changeLabel}</span>
    </div>
    <div className="net-count">
      <strong>{count}{monthly && ' deneme'}</strong>
      <span>{monthly ? 'Bu ay' : 'Deneme sayısı'}</span>
    </div>
  </div>;
}

// Decorative contours only, independent from the real score coordinates.
export function NetHorizon({single = false}: {single?: boolean}) {
  const id = useId();
  return <svg className="net-horizon" aria-hidden="true" viewBox="0 0 1000 300" preserveAspectRatio="none">
    <defs>
      <linearGradient id={id + '-ridge'} x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stopColor="var(--net-tide)" stopOpacity=".2"/>
        <stop offset=".43" stopColor="var(--net-tide)"/>
        <stop offset=".735" stopColor="var(--net-line)"/>
        <stop offset="1" stopColor="var(--net-tide)"/>
      </linearGradient>
      <radialGradient id={id + '-sky'}>
        <stop stopColor="var(--net-line)" stopOpacity=".65"/>
        <stop offset=".4" stopColor="var(--net-line)" stopOpacity=".19"/>
        <stop offset="1" stopColor="var(--net-tide)" stopOpacity="0"/>
      </radialGradient>
    </defs>
    {!single && <ellipse cx="737" cy="113" rx="300" ry="112" fill={`url(#${id}-sky)`}/>}
    {[
      'M0 288 C238 280 376 174 465 162 C534 152 542 105 615 136 S738 62 806 81 C920 112 898 21 1010 39',
      'M0 282 C188 280 307 227 424 203 C524 177 521 182 609 154 S712 104 809 130 S926 115 1010 86',
      'M0 280 C175 261 237 173 341 211 S451 181 541 197 C620 215 655 115 737 115 S890 175 1010 126',
      'M0 274 C163 188 212 323 364 244 S567 233 669 235 S911 162 1010 227',
    ].map((path, layer) => <g key={path}>
      <path d={path + ' L1010 310 H0Z'} fill="var(--net-base)"/>
      {Array.from({length: 24}, (_, index) => {
        const t = index / 23;
        return <path key={index} d={path} fill="none" stroke={`url(#${id}-ridge)`} strokeWidth={index ? .85 : 1.5}
          vectorEffect="non-scaling-stroke" opacity={(layer === 2 ? .95 : .38) * (1 - t) ** 2}
          transform={`translate(${-55 * t} ${245 * t}) scale(${1 + t * .11} ${1 - t * .55})`}/>;
      })}
    </g>)}
    {!single && <g fill="var(--net-line)">
      <circle cx="737" cy="115" r="15" opacity=".12"/>
      <circle cx="737" cy="115" r="9" opacity=".28"/>
      <circle cx="737" cy="115" r="5" fill="var(--net-tip)"/>
    </g>}
  </svg>;
}

export function NetEmpty({title, text, onAdd}: {title: string; text: string; onAdd?: () => void}) {
  return <div className="net-empty">
    <NetHorizon/>
    <div>
      <h3>{title}</h3>
      <p>{text}</p>
      {onAdd && <button type="button" className="net-add" onClick={onAdd}><Plus size={19} aria-hidden="true"/>Deneme ekle</button>}
    </div>
  </div>;
}

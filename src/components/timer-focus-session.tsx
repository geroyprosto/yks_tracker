import {useId, type CSSProperties} from 'react';
import {ChevronUp, Clock3, ListChecks, X} from 'lucide-react';

// Only shorten the display. Keep free-form titles and the saved session intact.
export function describeFocus(title: string, subject: string | null, studyType: string) {
  const [first, ...notes] = title.trim().split(/\s+\|\s+/);
  const schedule = first.match(/^(\d{1,2}[.:]\d{2}\s*[-–—]\s*\d{1,2}[.:]\d{2})\s+(.+)$/);
  const main = schedule?.[2] ?? first;
  const course = main.match(/^((?:TYT|AYT)\s+.{1,40}?)\s+[–—-]\s+(.+)$/);
  const heading = course?.[2] ?? main;
  const label = course?.[1] ?? subject;
  const normalized = heading.toLocaleLowerCase('tr-TR');
  const metadata = [label, studyType].filter(part => part && !normalized.includes(part.toLocaleLowerCase('tr-TR')));
  return {heading, metadata: metadata.join('  ·  '), time: schedule?.[1], notes};
}

export function FocusDetails({plan}: {plan: ReturnType<typeof describeFocus>}) {
  const popoverId = useId();
  const titleId = useId();
  const {time, heading, metadata, notes} = plan;
  return <div className="focus-details">
    <button type="button" className="focus-details-toggle" popoverTarget={popoverId} aria-label="Oturum ayrıntıları">
      <ListChecks size={18} aria-hidden="true" />
      <span>Oturum ayrıntıları</span>
      {time && <span className="focus-schedule">{time}</span>}
      <ChevronUp size={15} aria-hidden="true" />
    </button>
    <section id={popoverId} popover="auto" className="focus-details-panel" aria-labelledby={titleId}>
      <div className="focus-details-head">
        <span id={titleId}>Oturum ayrıntıları</span>
        <button type="button" aria-label="Ayrıntıları kapat" popoverTarget={popoverId} popoverTargetAction="hide"><X size={18} /></button>
      </div>
      {metadata && <p>{metadata}</p>}
      <h3>{heading}</h3>
      {time && <p className="focus-details-time"><Clock3 size={16} />{time}</p>}
      {notes.map((note, index) => {
        const steps = note.split(/\s+\+\s+(?=\d+\s*dk\b)/i);
        return steps.length === 1 ? <p key={index}>{note}</p>
          : <ol key={index}>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>;
      })}
    </section>
  </div>;
}

type FocusClockProps = {
  hours: number;
  minutes: number;
  seconds: number;
  showHours: boolean;
  target: number | null;
  ready: boolean;
};

export function FocusClock({hours, minutes, seconds, showHours, target, ready}: FocusClockProps) {
  const units = [
    ...(showHours ? [{unit: 'hours', value: hours}] : []),
    {unit: 'minutes', value: minutes},
    {unit: 'seconds', value: seconds},
  ];
  const label = (showHours ? hours + ' saat ' : '') + minutes + ' dakika ' + seconds + ' saniye';
  // As on the dashboard dial, the ruler spans one minute or the entire countdown.
  const elapsed = hours * 3600 + minutes * 60 + seconds;
  const progress = target ? Math.max(0, 1 - elapsed / target) : seconds / 60;
  return <div className="focus-clock">
    <div className="focus-digits" role="timer" aria-live="off" aria-label={label} data-units={units.length}>
      {units.map(({unit, value}) => <div className="focus-digit-unit" data-unit={unit} key={unit} aria-hidden="true">
        <span className="focus-digit-value">
          {String(value).padStart(2, '0').split('').map((digit, index) => <span key={index}>{digit}</span>)}
        </span>
      </div>)}
    </div>
    {!ready && <div aria-hidden="true" className="focus-scale" data-reset={!target && seconds === 0}
      style={{'--progress': progress} as CSSProperties}>
      <div className="focus-scale-ticks"><span /></div>
      <div className="focus-scale-marker" />
    </div>}
  </div>;
}

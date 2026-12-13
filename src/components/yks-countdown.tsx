'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, PencilLine } from 'lucide-react';
import { Card } from './primitives';
import { formatDay, localDate } from '@/lib/ui';
import { addCalendarDays, countdownParts, istanbulDayStart } from '@/lib/yks-countdown';

type Clock = { now: number; sampleDate: string };

type Props = {
  examDate: string | null;
  preview: boolean;
  examYear: number;
  onSetDate: () => void;
};

export function YksCountdown({ examDate, preview, examYear, onSetDate }: Props) {
  const [clock, setClock] = useState<Clock | null>(null);

  useEffect(() => {
    if (!examDate && !preview) return;
    // The first server and client render both show placeholders; the browser
    // supplies its current instant only after hydration to avoid a time mismatch.
    const sampleDate = addCalendarDays(localDate(), 180) ?? '';
    const tick = () => setClock({ now: Date.now(), sampleDate });
    const animation = window.requestAnimationFrame(tick);
    const interval = window.setInterval(tick, 1000);
    return () => {
      window.cancelAnimationFrame(animation);
      window.clearInterval(interval);
    };
  }, [examDate, preview]);

  const sample = !examDate && preview;
  const targetDate = examDate || (sample ? clock?.sampleDate : null);
  const target = targetDate ? istanbulDayStart(targetDate) : null;
  const remaining = clock && target !== null ? countdownParts(target, clock.now) : null;
  const elapsed = clock !== null && target !== null && clock.now >= target;
  const invalidDate = Boolean(examDate) && target === null;
  const units = [
    { label: 'Gün', value: remaining ? String(remaining.days).padStart(2, '0') : '--' },
    { label: 'Saat', value: remaining ? String(remaining.hours).padStart(2, '0') : '--' },
    { label: 'Dakika', value: remaining ? String(remaining.minutes).padStart(2, '0') : '--' },
    { label: 'Saniye', value: remaining ? String(remaining.seconds).padStart(2, '0') : '--' },
  ];

  const dateLabel = target !== null && targetDate
    ? formatDay(targetDate, { day: 'numeric', month: 'long', year: 'numeric' })
    : invalidDate ? 'Geçersiz sınav tarihi' : 'Tarih seçilmedi';
  const disclosure = sample
    ? 'Örnek tarih · Resmî YKS tarihi değildir.'
    : invalidDate ? 'Tarihi yeniden seç.'
    : elapsed ? 'Seçtiğin sınav günü başladı.'
    : target !== null ? 'Gün başlangıcı · 00.00 TSİ' : 'Tarih seçince geri sayım başlar.';
  const action = examDate && !invalidDate ? 'Düzenle' : 'Tarih seç';
  const accessibleTime = remaining
    ? `${remaining.days} gün, ${remaining.hours} saat, ${remaining.minutes} dakika, ${remaining.seconds} saniye`
    : 'Sınav tarihi bekleniyor';

  return <Card className="today-widget yks-countdown-card">
    <header className="today-widget-head">
      <h2><CalendarDays aria-hidden="true"/>Sınava kalan zaman</h2>
      <span className="countdown-year">YKS {examYear}</span>
    </header>
    <div className="countdown-grid" role="timer" aria-live="off" aria-label={accessibleTime}>
      {units.map(unit => <div className="countdown-unit" key={unit.label}>
        <strong className="countdown-value" data-digits={unit.value.length}>{unit.value}</strong>
        <span className="countdown-label">{unit.label}</span>
      </div>)}
    </div>
    <div className="countdown-meta">
      <div><strong>{dateLabel}</strong><span>{disclosure}</span></div>
      <button className="today-widget-link" type="button" onClick={onSetDate}
        aria-label={'Sınav tarihini ayarla · ' + action}><PencilLine size={16} aria-hidden="true"/>{action}</button>
    </div>
  </Card>;
}

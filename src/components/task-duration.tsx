'use client';

import {useRef, useState} from 'react';
import {Check, ChevronDown, Clock3, X} from 'lucide-react';
import type {Task} from '@/lib/domain/types';
import {durationOptions} from '@/lib/daily-tasks';
import type {CommandFn} from '@/lib/ui';
import styles from './tasks.module.css';

export function TaskDuration({task, busy, command}: {task: Task; busy: boolean; command: CommandFn}) {
  const [custom, setCustom] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  function close() {
    setCustom(false);
    if (custom) requestAnimationFrame(() => select.current?.focus());
  }
  async function save(minutes: number) {
    if (busy || saving) return;
    setFailed(false);
    if (minutes === task.planned_minutes) return close();
    setSaving(true);
    try {
      const saved = await command('task.update', {
        id: task.id, expected_revision: task.revision, planned_minutes: minutes,
      });
      if (saved) close();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return <div className={styles.duration} aria-busy={saving}>
    {custom ? <form onSubmit={e => {
      e.preventDefault();
      if (input.current) void save(input.current.valueAsNumber);
    }} onKeyDown={e => { if (e.key === 'Escape') close(); }}>
      <input type="number" aria-label={'Özel süre (dk) · '+task.title} required min="0" max="1440"
        defaultValue={task.planned_minutes} disabled={busy || saving} ref={input} autoFocus onFocus={e => e.target.select()}/>
      <button type="submit" aria-label="Süreyi kaydet" disabled={busy || saving}><Check size={17}/></button>
      <button type="button" aria-label="Vazgeç" onClick={close}><X size={16}/></button>
    </form> : <label>
      <Clock3 size={15} aria-hidden="true"/>
      <select ref={select} aria-label={'Planlanan süre · '+task.title} disabled={busy || saving}
        value={task.planned_minutes} onChange={e => {
          if (e.target.value === 'custom') setCustom(true);
          else void save(Number(e.target.value));
        }}>
        {durationOptions(task.planned_minutes).map(value => <option key={value} value={value}>{value} dk</option>)}
        <option value="custom">Özel süre…</option>
      </select>
      <ChevronDown size={15} aria-hidden="true"/>
    </label>}
    {failed && <small role="alert">Süre kaydedilemedi.</small>}
  </div>;
}

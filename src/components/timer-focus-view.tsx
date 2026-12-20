'use client';

import {useEffect, useId, useRef, useState, type ReactNode} from 'react';
import {BookOpen, Check, ImageOff, Images, Minimize2, Pause, Play, Scan, Square, Timer, X} from 'lucide-react';
import {describeFocus, FocusClock, FocusDetails} from './timer-focus-session';

export type FocusOrigin = {left: number; top: number; width: number; height: number};

type TimerFocusViewProps = {
  seconds: number;
  mode: 'stopwatch' | 'countdown';
  targetSeconds: number | null;
  title: string;
  subject: string | null;
  studyType: string;
  status: 'ready' | 'running' | 'paused' | 'done';
  preview: boolean;
  busy: boolean;
  origin: FocusOrigin | null;
  onMinimize: () => void;
  onPauseResume: () => void;
  onStart: (instant: number) => void;
  canStart: boolean;
  onFinish: () => Promise<boolean>;
  canFinish: boolean;
  setup?: ReactNode;
  review?: ReactNode;
  error?: string;
};

type FinishSnapshot = Pick<TimerFocusViewProps, 'seconds' | 'mode' | 'targetSeconds' | 'title' | 'subject' | 'studyType' | 'status' | 'preview' | 'setup' | 'review'>;

function reducedMotion() {
  return document.documentElement.dataset.reduced === 'true'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function collapsedFrame(origin: FocusOrigin | null) {
  // Hint at the source without stretching the entire screen to the card's aspect ratio.
  const x = origin ? (origin.left + origin.width / 2) / window.innerWidth - .5 : 0;
  const y = origin ? (origin.top + origin.height / 2) / window.innerHeight - .5 : .5;
  return {transform: `translate(${x * 18}px, ${y * 18}px) scale(.985)`, opacity: 0};
}

const expandedFrame = {transform: 'none', opacity: 1};
const sceneryKey = 'yksim-focus-scenery';

function readScenery() {
  try { return localStorage.getItem(sceneryKey) !== 'off'; }
  catch { return true; }
}

export function TimerFocusView(props: TimerFocusViewProps) {
  const {busy, origin, onMinimize, onPauseResume, onStart, canStart, onFinish, canFinish, error} = props;
  const [scenery, setScenery] = useState(readScenery);
  const [simpleMode, setSimpleMode] = useState(false);
  const [finishSnapshot, setFinishSnapshot] = useState<FinishSnapshot | null>(null);
  const [finishError, setFinishError] = useState('');
  const finishingRef = useRef(false);
  const {seconds, mode, targetSeconds, title, subject, studyType, status, preview, setup, review} = finishSnapshot ?? props;
  const finishing = finishSnapshot !== null;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<Animation | null>(null);
  const closingRef = useRef(false);
  const initialOrigin = useRef(origin);
  const descriptionId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [clipped, setClipped] = useState(false);
  const simpleTriggerRef = useRef<HTMLButtonElement>(null);
  const simpleCloseRef = useRef<HTMLButtonElement>(null);
  const openedSimpleRef = useRef(false);

  useEffect(() => {
    if (simpleMode) {
      openedSimpleRef.current = true;
      simpleCloseRef.current?.focus({preventScroll: true});
    } else if (openedSimpleRef.current) {
      simpleTriggerRef.current?.focus({preventScroll: true});
    }
  }, [simpleMode]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const screen = screenRef.current;
    if (!dialog || !screen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closingRef.current = false;
    dialog.showModal();
    const firstInput = dialog.querySelector<HTMLElement>('.timer-setup [data-initial-focus]')
      ?? dialog.querySelector<HTMLElement>('.timer-setup input:not([type="hidden"]), .timer-setup select');
    (firstInput ?? dialog.querySelector<HTMLElement>('.focus-pause, .focus-finish'))?.focus({preventScroll: true});
    if (!reducedMotion()) {
      const animation = screen.animate([collapsedFrame(initialOrigin.current), expandedFrame], {
        duration: 240, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both',
      });
      animationRef.current = animation;
      animation.onfinish = () => { animation.cancel(); animationRef.current = null; };
    }
    return () => {
      if (animationRef.current) {
        animationRef.current.onfinish = null;
        animationRef.current.cancel();
        animationRef.current = null;
      }
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus({preventScroll: true});
    };
  }, []);

  function minimize(afterFinish = false) {
    if (closingRef.current || (finishingRef.current && !afterFinish)) return;
    closingRef.current = true;
    const screen = screenRef.current;
    const currentTransform = screen ? getComputedStyle(screen).transform : 'none';
    const currentOpacity = screen ? getComputedStyle(screen).opacity : '1';
    if (animationRef.current) {
      animationRef.current.onfinish = null;
      animationRef.current.cancel();
    }
    if (!screen || reducedMotion()) {
      onMinimize();
      return;
    }
    const animation = screen.animate([
      {transform: currentTransform, opacity: currentOpacity},
      collapsedFrame(initialOrigin.current),
    ], {duration: 160, easing: 'ease-in', fill: 'forwards'});
    animationRef.current = animation;
    animation.onfinish = () => {
      animation.onfinish = null;
      onMinimize();
    };
  }

  async function finish() {
    if (finishingRef.current || busy || !canFinish) return;
    finishingRef.current = true;
    setFinishError('');
    setFinishSnapshot({seconds, mode, targetSeconds, title, subject, studyType, status, preview, setup, review});
    try {
      if (await onFinish()) {
        minimize(true);
        return;
      }
    } catch {
      setFinishError('Oturum bitirilemedi. Lütfen yeniden dene.');
    }
    finishingRef.current = false;
    setFinishSnapshot(null);
  }

  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const showHours = mode === 'countdown' ? (targetSeconds ?? safeSeconds) >= 3600 : safeSeconds >= 3600;
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor(safeSeconds / 60) % 60;
  const remainder = safeSeconds % 60;
  const ready = status === 'ready';
  const paused = status === 'paused';
  const canToggle = (paused || status === 'running') && !busy && !finishing;
  const modeLabel = mode === 'countdown' ? 'Geri sayım' : 'Kronometre';
  const statusLabel = status === 'done' ? 'Süre doldu' : paused ? 'Duraklatıldı' : ready ? 'Odak alanı' : modeLabel;
  const plan = describeFocus(title, subject, studyType);
  const showDetails = !ready && (plan.time || plan.notes.length > 0 || clipped);

  // Free-form titles only need a disclosure when wrapping hides some of the text.
  useEffect(() => {
    const heading = headingRef.current;
    if (!heading) return;
    const observer = new ResizeObserver(() => setClipped(heading.scrollHeight > heading.clientHeight + 1));
    observer.observe(heading);
    return () => observer.disconnect();
  }, [plan.heading, ready, simpleMode]);

  function toggleScenery() {
    setScenery(!scenery);
    try { localStorage.setItem(sceneryKey, scenery ? 'off' : 'on'); }
    catch { /* The toggle also works without persistent storage. */ }
  }

  return <dialog ref={dialogRef} className="timer-focus-dialog" aria-label={simpleMode ? 'Sade mod' : 'Odak ekranı'}
    aria-describedby={simpleMode ? undefined : descriptionId}
    onKeyDown={event => {
      if (!canToggle || simpleMode || event.key !== ' ' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if ((event.target as HTMLElement).closest('button, input, select, textarea, [popover], [contenteditable]')) return;
      event.preventDefault();
      if (!event.repeat && !closingRef.current) onPauseResume();
    }}
    onCancel={event => {event.preventDefault(); if (simpleMode) setSimpleMode(false); else minimize();}}>
    <div ref={screenRef} className={`timer-focus-screen${simpleMode ? ' timer-focus-screen--simple' : ''}`} data-status={status} data-scenery={scenery}>
      {simpleMode ? <div className="simple-timer">
        <button ref={simpleCloseRef} type="button" className="simple-timer-close" aria-label="Sade modu kapat" title="Sade modu kapat (Esc)" onClick={() => setSimpleMode(false)}><X size={13} aria-hidden="true" /></button>
        <div className="simple-timer-content">
          <div className="simple-timer-digits" role="timer" aria-live="off" aria-label={`${hours} saat ${minutes} dakika ${remainder} saniye`}>
            {[
              {unit: 'hours', value: hours},
              {unit: 'minutes', value: minutes},
              {unit: 'seconds', value: remainder},
            ].map(({unit, value}) => <div className="simple-digit-unit" data-unit={unit} key={unit} aria-hidden="true"><span className="simple-digit-value">{String(value).padStart(2, '0')}</span></div>)}
          </div>
          {(error || finishError) && <p className="simple-timer-error" role="alert">{error || finishError}</p>}
          {review && status !== 'ready' && <div className="simple-timer-review">{review}</div>}
          <div className="simple-timer-actions">
            {status !== 'done' && <button type="button" className="simple-timer-control" aria-label={status === 'ready' ? 'Başlat' : status === 'paused' ? 'Sürdür' : 'Duraklat'} title={status === 'ready' ? 'Başlat' : status === 'paused' ? 'Sürdür' : 'Duraklat'} onClick={status === 'ready' ? () => onStart(Date.now()) : onPauseResume} disabled={busy || finishing || (status === 'ready' && !canStart)}>{status === 'running' ? <Pause size={22} fill="currentColor" aria-hidden="true" /> : <Play size={22} fill="currentColor" aria-hidden="true" />}</button>}
            {(status === 'paused' || status === 'done') && <button type="button" className="simple-timer-control" aria-label="Bitir" title={preview ? 'Örnek sayacı bitir' : 'Bitir ve kaydet'} onClick={() => void finish()} disabled={busy || finishing || !canFinish}><X size={24} strokeWidth={2.5} aria-hidden="true" /></button>}
          </div>
          {status === 'ready' && !canStart && <p className="simple-timer-hint">Başlamak için odak ekranında bir ders seç.</p>}
          {preview && <p className="simple-timer-preview">Örnek sayaç · Süre kaydedilmez.</p>}
        </div>
      </div> : <>
      <header className="focus-screen-topbar">
        <div className="focus-brand">
          <Timer size={23} aria-hidden="true" />YKSim
          <span className="focus-status" role="status">
            {status === 'done' ? <Check size={16} /> : paused ? <Pause size={13} fill="currentColor" /> : !ready && <i />}
            {statusLabel}
            {status === 'running' && <span className="sr-only">çalışıyor</span>}
          </span>
        </div>
        <div className="focus-topbar-actions">
          <button type="button" className="focus-scenery-toggle" aria-label="Manzara" aria-pressed={scenery}
            title={scenery ? 'Manzarayı gizle' : 'Manzarayı göster'} onClick={toggleScenery}>
            {scenery ? <Images size={19} /> : <ImageOff size={19} />}
          </button>
          <button ref={simpleTriggerRef} type="button" className="focus-simple-trigger" onClick={() => setSimpleMode(true)}>
            <Scan size={18} aria-hidden="true" />Sade mod
          </button>
          <button type="button" className="focus-minimize" onClick={() => minimize()} disabled={finishing} aria-label="Sayacı küçült" title="Sayacı küçült (Esc)">
            <Minimize2 size={19} /><span>Küçült</span>
          </button>
        </div>
      </header>
      <div className="focus-timer-body" key={ready ? 'setup' : 'session'}>
        <div className="focus-timer-main">
          {!ready && <div className="focus-timer-heading">
            {plan.metadata && <p><BookOpen size={17} aria-hidden="true" />{plan.metadata}</p>}
            <h2 ref={headingRef}>{plan.heading || 'Serbest çalışma'}</h2>
          </div>}
          <FocusClock hours={hours} minutes={minutes} seconds={remainder} showHours={showHours}
            target={mode === 'countdown' ? targetSeconds : null} ready={ready} />
          {ready && <p className="focus-mode-label">{modeLabel}</p>}
          {(error || finishError) && <p className="focus-timer-error" role="alert">{error || finishError}</p>}
          {review && <div className="focus-review">{review}</div>}
          {!ready && <div className="focus-timer-actions">
            {status !== 'done' && <button type="button" className="focus-pause" autoFocus onClick={onPauseResume} disabled={!canToggle}
              aria-label={paused ? 'Sayacı sürdür' : 'Sayacı duraklat'} aria-keyshortcuts="Space">
              {paused ? <Play size={20} fill="currentColor" /> : <Pause size={20} fill="currentColor" />}
              {paused ? 'Sürdür' : 'Duraklat'}
            </button>}
            <button type="button" className="focus-finish" onClick={() => void finish()} disabled={busy || finishing || !canFinish} aria-label="Sayacı bitir">
              <Square size={16} fill="currentColor" />{status === 'done' && !preview ? 'Bitir ve kaydet' : 'Bitir'}
            </button>
          </div>}
          <p id={descriptionId} className={preview || paused ? 'focus-timer-note' : 'sr-only'}>
            {preview ? 'Örnek sayaç · Süre kaydedilmez.' : ready ? 'Odak oturumunu ayarla.' : status === 'done' ? 'Hedef süre tamamlandı.' : 'Mola süresi çalışmana eklenmez.'}
          </p>
        </div>
        {ready && setup}
      </div>
      <footer className="focus-screen-footer">
        {showDetails && <FocusDetails plan={plan} />}
        <div className="focus-shortcuts" aria-hidden="true">
          {!ready && status !== 'done' && <span><kbd>Boşluk</kbd>{paused ? 'Sürdür' : 'Duraklat'}</span>}
          <span><kbd>Esc</kbd>Küçült</span>
        </div>
      </footer>
      </>}
    </div>
  </dialog>;
}

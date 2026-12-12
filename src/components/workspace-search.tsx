'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowUpRight, BookOpen, ListTodo, Search, X, type LucideIcon} from 'lucide-react';
import type {AppState} from '@/lib/domain/types';
import {formatDay, masteryLabels} from '@/lib/ui';
import {isRetainedTask} from '@/lib/task-lifetime';
import {isExcludedTytSubject} from '@/lib/topic-visibility';
import {matchesSearchTerms, normalizeSearchText, searchTerms} from '@/lib/search-text';
import type {PageId} from './dashboard';
import styles from './workspace-search.module.css';

type Page = {id: PageId; label: string; icon: LucideIcon};
type Result = Page & {record?: string; description?: string};
type Props = {
  pages: readonly Page[]; state: AppState; today: string; showYks: boolean;
  navigate: (page: PageId, record?: string) => void;
};

export function WorkspaceSearch(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
          !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      if (document.querySelector('dialog[open], .sidebar.is-open, [aria-modal=true]')) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  return <>
    <button ref={trigger} type="button" className={styles.trigger} onClick={() => setOpen(true)}
      aria-label="Çalışma alanında ara" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k">
      <Search size={17}/><span>Ara</span><kbd>Ctrl K</kbd>
    </button>
    {open && <SearchDialog {...props} close={() => { setOpen(false); trigger.current?.focus(); }}/>}
  </>;
}

function SearchDialog({state, pages, showYks, today, navigate, close}: Props & {close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const canShowTasks = pages.some(p => p.id === 'tasks');
  const canShowTopics = showYks && pages.some(p => p.id === 'topics');
  // Index only visible names and subjects, never notes or journal entries.
  const tasks = useMemo(() => canShowTasks ? state.tasks
    .filter(t => isRetainedTask(t, today))
    .map(t => ({t, text: normalizeSearchText([t.title, t.exam, t.subject, t.study_type].join(' '))}))
    .sort(({t:a}, {t:b}) => Number(a.progress === 1) - Number(b.progress === 1)
      || Number(b.plan_date === today) - Number(a.plan_date === today)
      || (a.progress === 1 ? b.plan_date.localeCompare(a.plan_date) : a.plan_date.localeCompare(b.plan_date))) : [],
    [canShowTasks, state.tasks, today]);
  const topics = useMemo(() => canShowTopics ? state.topics
    .filter(t => t.exam !== 'TYT' || !isExcludedTytSubject(t.subject))
    .map(t => ({t, text: normalizeSearchText([t.name, t.exam, t.subject].join(' '))})) : [],
    [canShowTopics, state.topics]);
  const terms = searchTerms(query);
  const results: Result[] = pages.filter(p => matchesSearchTerms(normalizeSearchText(p.label), terms));
  let truncated = false;
  if (terms.length) {
    const taskMatches = tasks.filter(item => matchesSearchTerms(item.text, terms));
    const topicMatches = topics.filter(item => matchesSearchTerms(item.text, terms));
    truncated = taskMatches.length > 8 || topicMatches.length > 8;
    for (const {t} of taskMatches.slice(0, 8)) {
      const day = t.plan_date === today ? 'Bugün' : formatDay(t.plan_date, {day:'numeric',month:'short',year:'numeric'});
      results.push({id:'tasks', icon:ListTodo, label:t.title, record:t.id,
        description:['Görev', day, t.subject, t.progress === 1 ? 'Tamamlandı' : 'Açık'].filter(Boolean).join(' · ')});
    }
    for (const {t} of topicMatches.slice(0, 8)) {
      results.push({id:'topics', icon:BookOpen, label:t.name, record:t.id,
        description:['Konu', t.exam, t.subject, masteryLabels[t.mastery]].join(' · ')});
    }
  }
  const active = Math.min(index, results.length - 1);
  const dismiss = () => {
    dialog.current?.close();
    close();
  };
  const choose = (result: Result) => {
    dismiss();
    navigate(result.id, result.record);
  };
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector('input')?.focus();
    return () => element.close();
  }, []);
  useEffect(() => {
    dialog.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
  }, [active, query]);
  const placeholder = [canShowTasks && 'Görev', canShowTopics && 'konu', 'sayfa'].filter(Boolean).join(', ');
  return <dialog ref={dialog} className={styles.dialog} aria-label="Çalışma alanında ara" onCancel={event => {event.preventDefault(); dismiss();}}>
    <div className={styles.input}>
      <Search size={19}/>
      <input role="combobox" aria-label="Arama" placeholder={placeholder + ' ara…'} autoComplete="off"
        aria-controls="workspace-options" aria-expanded="true" aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? 'workspace-option-' + active : undefined}
        value={query} onChange={e => {setQuery(e.target.value); setIndex(0);}}
        onKeyDown={e => {
          if (!results.length || e.nativeEvent.isComposing) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setIndex((active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
          }
          if (e.key === 'Enter') {e.preventDefault(); choose(results[active]);}
        }}/>
      <button className="icon-button" type="button" aria-label="Aramayı kapat" onClick={dismiss}><X size={19}/></button>
    </div>
    <ul role="listbox" id="workspace-options" className={styles.results} aria-label="Arama sonuçları">
      {results.map((result, i) => <li key={result.id + (result.record ?? '')} id={'workspace-option-' + i}
        role="option" aria-selected={active === i} onClick={() => choose(result)}>
        <result.icon size={18}/>
        <div>{result.label}{result.description && <small>{result.description}</small>}</div>
        <ArrowUpRight size={16}/>
      </li>)}
    </ul>
    <p role="status">{!results.length ? 'Eşleşme yok. Daha kısa bir ifade dene.' :
      truncated ? 'İlk eşleşmeler gösteriliyor. Aramanı daraltabilirsin.' :
      terms.length ? results.length + ' sonuç' : 'Bölümler'}</p>
  </dialog>;
}

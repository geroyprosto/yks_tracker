import {useId, useMemo, useRef, useState} from 'react';
import {ArrowUpRight, ChevronDown, NotebookPen} from 'lucide-react';
import type {ExamRecord, Topic} from '@/lib/domain/types';
import {examReview, previousSection, reviewPrompt, reviewTopics, type ReviewSection} from '@/lib/exam-review';
import {formatDay, type CommandFn} from '@/lib/ui';
import {Card, Empty} from './primitives';
import {Modal} from './modal';
import styles from './exam-review.module.css';

const dateLabel = (exam: ExamRecord) => formatDay(exam.exam_date, {day: 'numeric', month: 'short', year: 'numeric'});
const delta = (value: number) => value === 0 ? 'değişmedi' : value > 0 ? `${value} arttı` : `${-value} azaldı`;
type TopicLink = {topics: Topic[]; onOpenTopic?: (id: string) => void};

function SectionGuide({exam, section, archive, topics, onOpenTopic}: TopicLink & {
  exam: ExamRecord; section: ReviewSection; archive: ExamRecord[];
}) {
  const [topicId, setTopicId] = useState('');
  const previous = useMemo(() => previousSection(exam, section, archive), [exam, section, archive]);
  const options = useMemo(() => onOpenTopic ? reviewTopics(exam.format_code, section.label, topics) : [],
    [exam.format_code, section.label, topics, onOpenTopic]);
  const selected = options.find(topic => topic.id === topicId);
  return <div className={styles.guide}>
    {previous && <div>
      <p className={styles.prior}>Önceki sonuç · {dateLabel(previous.exam)} · {previous.exam.name} <strong>{previous.counts.wrong} yanlış · {previous.counts.blank} boş</strong></p>
      <p>Yanlış sayın {delta(section.wrong - previous.counts.wrong)}, boş sayın {delta(section.blank - previous.counts.blank)}.</p>
    </div>}
    <p>{reviewPrompt(section)}</p>
    {!!(section.wrong || section.blank) && onOpenTopic && options.length > 0 && <div className={styles.jump}>
      <select aria-label={section.label + ' için tekrar konusu'} value={selected?.id ?? ''} onChange={event => setTopicId(event.target.value)}>
        <option value="">Tekrar edeceğin konuyu seç</option>
        {options.map(topic => <option value={topic.id} key={topic.id}>
          {topic.exam} · {topic.name}{topic.review_requested && ' · Tekrar listemde'}
        </option>)}
      </select>
      <button type="button" className="button secondary" disabled={!selected} onClick={() => selected && onOpenTopic(selected.id)}>
        Konularım’da aç <ArrowUpRight size={15} aria-hidden="true"/>
      </button>
    </div>}
  </div>;
}

function SectionReview({exam, archive, topics, onOpenTopic}: TopicLink & {exam: ExamRecord; archive: ExamRecord[]}) {
  const {rows, missing, totals} = useMemo(() => examReview(exam), [exam]);
  const [expanded, setExpanded] = useState<string | null>(rows[0]?.key ?? null);
  const prefix = useId();
  if (!rows.length) return <p className={styles.hint}>
    Bu kayıtta derslerin doğru, yanlış ve boş sayıları eksik. Yalnızca netten kaç soru yanlış ya da boş kaldığı hesaplanamaz.
  </p>;
  return <>
    <div className={styles.totals} aria-live="polite">
      <span><i className={styles.correct}/><strong>{totals.correct}</strong> doğru</span>
      <span><i className={styles.wrong}/><strong>{totals.wrong}</strong> yanlış</span>
      <span><i className={styles.blank}/><strong>{totals.blank}</strong> boş</span>
    </div>
    {missing > 0 && <p className={styles.hint}>Toplamlar yalnızca yanıt sayıları kayıtlı {rows.length} dersi kapsıyor. {missing} dersin verisi eksik.</p>}
    {rows.some(row => row.blank === row.question_count) && <p className={styles.hint}>Cevaplarını girmediğin derslerde tüm sorular boş görünebilir.</p>}
    {rows.length > 1 && <p className={styles.hint}>Dersler yanlış sayısına göre sıralı. Ayrıntılar için bir ders seç.</p>}
    <ul className={styles.sections}>
      {rows.map(row => {
        const open = expanded === row.key;
        const id = prefix + row.key;
        return <li key={row.key}>
          <button type="button" className={styles.row} aria-expanded={open} aria-controls={id}
            onClick={() => setExpanded(open ? null : row.key)}>
            <strong>{row.label}</strong>
            <span>{row.correct} doğru · {row.wrong} yanlış · {row.blank} boş</span>
            <ChevronDown size={16} aria-hidden="true"/>
            <span className={styles.track} aria-hidden="true">
              <i className={styles.correct} style={{flexGrow: row.correct}}/>
              <i className={styles.wrong} style={{flexGrow: row.wrong}}/>
              <i className={styles.blank} style={{flexGrow: row.blank}}/>
            </span>
          </button>
          <div id={id} hidden={!open}>
            {open && <SectionGuide exam={exam} section={row} archive={archive} topics={topics} onOpenTopic={onOpenTopic}/>}
          </div>
        </li>;
      })}
    </ul>
  </>;
}

function ReviewNote({record, command, onClose}: {record: ExamRecord; command: CommandFn; onClose: () => void}) {
  const [note, setNote] = useState(record.notes);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  return <Modal title="Deneme notu" onClose={onClose}>
    <form className={styles.noteForm} onSubmit={async event => {
      event.preventDefault();
      if (inFlight.current) return;
      inFlight.current = true;
      setSaving(true);
      try {
        if (await command('exam.update', {id: record.id, expected_revision: record.revision, notes: note.trim()})) onClose();
      } finally {inFlight.current = false; setSaving(false);}
    }}>
      <strong>{record.name}</strong>
      <label>Tekrar notların
        <textarea value={note} maxLength={10000} rows={6} disabled={saving} onChange={event => setNote(event.target.value)}
          placeholder="Ders, soru numarası, nerede takıldığın ve sonraki adımın…"/>
      </label>
      <p className={styles.hint}>Bu notu denemeyi düzenlerken de görebilirsin.</p>
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={onClose}>Vazgeç</button>
        <button type="submit" className="button primary" disabled={saving || note.trim() === record.notes}>{saving ? 'Kaydediliyor…' : 'Notu kaydet'}</button>
      </div>
    </form>
  </Modal>;
}

export function ExamReview({exam, archive, onSelect, topics, onOpenTopic, command, busy, readOnly, onEdit}: TopicLink & {
  exam?: ExamRecord; archive: ExamRecord[]; onSelect: (id: string) => void; command: CommandFn; busy: boolean;
  readOnly: boolean; onEdit: (record: ExamRecord) => void;
}) {
  const [editingNote, setEditingNote] = useState<ExamRecord>();
  return <Card className={styles.review} title="Yanlış ve boşlar" eyebrow="DENEME İNCELEMESİ">
    {!exam ? <Empty title="Henüz deneme yok" text="İlk denemeni eklediğinde yanlış ve boşlarını ders ders inceleyebilirsin."/> : <>
      <div className={styles.picker}>
        <select aria-label="İncelenen deneme" value={exam.id} onChange={event => onSelect(event.target.value)}>
          {archive.map(item => <option value={item.id} key={item.id}>
            {dateLabel(item)} · {item.name} · {item.format_snapshot.label}
          </option>)}
        </select>
        {!readOnly && <button type="button" className="text-button" disabled={busy} onClick={() => onEdit(exam)}>Sonucu düzenle</button>}
      </div>
      <SectionReview key={exam.id} exam={exam} archive={archive} topics={topics} onOpenTopic={readOnly ? undefined : onOpenTopic}/>
      {!readOnly && <section className={styles.notes}>
        <div>
          <h3>Deneme notu</h3>
          <button type="button" className="text-button" disabled={busy} onClick={() => setEditingNote(exam)}>
            <NotebookPen size={15} aria-hidden="true"/>{exam.notes ? 'Notu düzenle' : 'Not ekle'}
          </button>
        </div>
        {exam.notes ? <p>{exam.notes}</p> : <p className={styles.hint}>Hangi sorularda takıldığını ve tekrar edeceğin konuları buraya yazabilirsin.</p>}
      </section>}
      {editingNote && <ReviewNote record={editingNote} command={command} onClose={() => setEditingNote(undefined)}/>}
    </>}
  </Card>;
}

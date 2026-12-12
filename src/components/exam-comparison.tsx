import type {ExamRecord} from '@/lib/domain/types';
import {compareNets} from '@/lib/exam-comparison';
import {formatDay} from '@/lib/ui';
import styles from './exams-analysis.module.css';

const number = new Intl.NumberFormat('tr-TR', {maximumFractionDigits: 2});
const signed = new Intl.NumberFormat('tr-TR', {maximumFractionDigits: 2, signDisplay: 'exceptZero'});

function examLabel(exam: ExamRecord) {
  return `${formatDay(exam.exam_date, {day: 'numeric', month: 'short', year: 'numeric'})} · ${exam.name}`;
}

export function ExamComparison({latest, earlier, prior, section, onSelect}: {
  latest: ExamRecord; earlier: ExamRecord[]; prior: ExamRecord; section: string; onSelect: (id: string) => void;
}) {
  const rows = compareNets(latest, prior);
  return <section className={styles.comparison} aria-labelledby="exam-comparison-title">
    <h3 id="exam-comparison-title">Net karşılaştırması</h3>
    <div className={styles.pair}>
      <label>Karşılaştırılan deneme
        <select value={prior.id} onChange={event => onSelect(event.target.value)}>
          {earlier.map(exam => <option key={exam.id} value={exam.id}>{examLabel(exam)}</option>)}
        </select>
      </label>
      <div>Son deneme<strong>{examLabel(latest)}</strong></div>
    </div>
    <table aria-label="Denemelerin net farkları">
      <thead>
        <tr><th scope="col">Ders</th><th scope="col">Önceki</th><th scope="col">Son</th><th scope="col">Fark</th></tr>
      </thead>
      <tbody>{rows.map(({key, label, before, after, change}) =>
        <tr key={key} className={key === section ? styles.selected : undefined}>
          <th scope="row">{label}</th>
          <td>{before === null ? '—' : number.format(before)}</td>
          <td>{after === null ? '—' : number.format(after)}</td>
          <td><span className={change ? change > 0 ? styles.gain : styles.loss : undefined}>
            {change === null ? '—' : signed.format(change)}
          </span></td>
        </tr>)}</tbody>
    </table>
    {rows.some(row => row.change === null) && <p>“—” işareti eksik veriyi gösterir. Bu dersler için fark hesaplanmaz.</p>}
  </section>;
}

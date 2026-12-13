import {useRef} from 'react';
import {ArrowRight, ChartNoAxesColumn, Check, ChevronRight, Coffee, Compass, GraduationCap,
  Layers3, ListChecks, MessageCircle, Send, ShieldCheck, Timer} from 'lucide-react';
import type {CoachAnswer} from '@/lib/coach-answers';
import {CoachOrbit} from './coach-orbit';
import styles from './coach.module.css';

type Props={
  canPlan:boolean;
  allowExam:boolean;
  question:string;
  onQuestion:(value:string)=>void;
  asked:string;
  onAsk:(value:string)=>void;
  answer:CoachAnswer|null;
  onApply:(change:NonNullable<CoachAnswer['change']>)=>void;
  onView:(view:CoachAnswer['view'])=>void;
};

const destinations={
  daily:'Planıma dön',report:'Haftamı incele',priorities:'Önceliklerime bak',schedule:'7 günlük planı incele',
};

function Reply({answer,asked,onApply,onView}:Pick<Props,'asked'|'onApply'|'onView'>&{answer:CoachAnswer}){
  const {message,detail,advice,metrics,change,view}=answer;
  return <div className={styles.reply}>
    {asked&&<p className={styles.question}><MessageCircle size={17} aria-hidden="true"/>{asked}</p>}
    <h3><Compass size={23} aria-hidden="true"/>{message}</h3>
    {detail&&<p className={styles.context}>{detail}</p>}
    {metrics && metrics.length>0 && <dl className={styles.totals}>
      {metrics.map(({label,value})=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>}
    {advice&&<p className={styles.advice}>{advice}</p>}
    {change?<button type="button" className={styles.primary} onClick={()=>onApply(change)}>
      {change.minutes} dakikalık planı uygula <ArrowRight size={17}/>
    </button>:<button type="button" className={styles.link} onClick={()=>onView(view)}>
      {destinations[view]} <ArrowRight size={17}/>
    </button>}
  </div>;
}

export function CoachAsk({canPlan,allowExam,question,onQuestion,asked,onAsk,answer,onApply,onView}:Props){
  const reply=useRef<HTMLDivElement>(null);
  const ask=(text:string)=>{
    if(!text.trim())return;
    onAsk(text.trim());
    onQuestion('');
    requestAnimationFrame(()=>reply.current?.scrollIntoView({block:'nearest'}));
  };
  const prompts=[
    {label:'Bugün ne çalışayım?',icon:ListChecks,tone:'plan'},
    {label:'20 dakikam var',icon:Timer,tone:'progress'},
    {label:'Yorgunum, ne yapayım?',icon:Coffee,tone:'warm'},
    ...(canPlan?[{label:'Görevlerim yetişmiyor',icon:Layers3,tone:'plan'}]:[]),
    ...(allowExam?[{label:'Denemelerim nasıl?',icon:GraduationCap,tone:'warm'}]:[]),
    {label:'Bu hafta nasıl ilerledim?',icon:ChartNoAxesColumn,tone:'progress'},
  ];
  const fromList=prompts.some(({label})=>asked===label);
  return <section className={styles.ask} aria-label="Koça sor">
    <div className={styles.conversation} data-answered={Boolean(answer)}>
      <div className={styles.scene}>
        <h2>Nereden <em>başlayalım?</em></h2>
        <form onSubmit={event=>{event.preventDefault();ask(question);}}>
          <input aria-label="Koçuna sor" aria-describedby="coach-privacy" type="text" autoComplete="off"
            maxLength={240} required value={question} onChange={e=>onQuestion(e.target.value)}
            placeholder="40 dakikam var…"/>
          <button type="submit" disabled={!question.trim()} aria-label="Yanıtla"><Send size={19}/></button>
        </form>
        <p id="coach-privacy" className={styles.privacy}><ShieldCheck size={16} aria-hidden="true"/>
          Yazdıkların kaydedilmez ve yapay zekâya gönderilmez.</p>
        <CoachOrbit/>
      </div>
      <div className={styles.response} role="status" aria-atomic="true" ref={reply}>
        {answer&&<Reply key={asked} answer={answer} asked={fromList?'':asked} onApply={onApply} onView={onView}/>}
      </div>
    </div>
    <div className={styles.prompts} role="group" aria-label="Hızlı sorular">
      <h3>Hızlı sorular</h3>
      {prompts.map(({label,icon:Icon,tone})=><button key={label} type="button" aria-pressed={asked===label}
        onClick={()=>ask(label)}>
        <span data-tone={tone}><Icon size={20} aria-hidden="true"/></span>{label}
        {asked===label?<Check size={18} aria-hidden="true"/>:<ChevronRight size={17} aria-hidden="true"/>}
      </button>)}
    </div>
  </section>;
}

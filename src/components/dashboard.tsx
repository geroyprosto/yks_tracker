'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Compass, GraduationCap, LayoutDashboard, ListTodo, BookOpen, ChartNoAxesCombined, BarChart3, UsersRound, Heart, NotebookPen, Sparkles, Settings2, ChevronRight, Menu, X, ArrowUpRight, CloudCheck, WifiOff, AlertCircle, ShieldCheck } from 'lucide-react';
import {emptyState,type AppState} from '@/lib/domain/types';
import { normalizeTheme,localDate,formatDay,type CommandFn } from '@/lib/ui';
import { createChartPreviewState } from '@/lib/chart-preview';
import type {CheckIn} from '@/lib/coach-plan';
import type {CoachFocus} from '@/lib/coach-focus';
import { Today } from './today';
import { Tasks } from './tasks';
import { Topics } from './topics';
import { Preferences } from './preferences';
import {WorkspaceSearch} from './workspace-search';
import searchStyles from './workspace-search.module.css';
import {OfflineSummaryLink,OfflineRecoveryNotice} from './offline-study-settings';
import {useOfflineTasks} from './use-offline-tasks';
import {loadOfflineTaskEngine} from '@/lib/offline-task-client';
import {optimisticCommand} from '@/lib/optimistic-command';
import {discardUnboundOfflineStudy, enableOfflineStudy, offlineShellReady, offlineStudySavedAt, storeConfirmedOfflineStudy} from '@/lib/offline-study';
import { ProfileAvatar } from './profile-avatar';
import { TimerPanel } from './timer';
import type { FocusOrigin } from './timer-focus-view';
import type { StatisticsView } from './statistics-workspace';
import { ModalErrorContext,ModalRetryContext } from './modal';
import { StudentClassroom } from './classroom/student';
import { Login } from './login';
import {EducationCommandContext} from './course-selector';
import {EducationSetup} from './education-setup';
import {EducationSettings} from './education-settings';
import {SchoolResults} from './school-results';
import dynamic from 'next/dynamic';
import {MedicineProvider} from './medicine/provider';
import {MedicineSchoolResults} from './medicine/school-view';
import type {EducationCommand} from '@/lib/education-ui';
import {levelLabels} from '@/lib/education-ui';
import {createSaveMetrics,type SaveMeasurement} from '@/lib/save-metrics';
import {createStudyCommandQueue,CommandRequestError} from '@/lib/study-command-queue';
import {useStudyRealtime} from '@/lib/realtime-client';
const StudentTopics=dynamic(()=>import('./medicine/student-views').then(module=>module.StudentTopics));
const sectionLoading=()=> <p className="loading" role="status">Bölüm yükleniyor…</p>;
const StatisticsWorkspace=dynamic(()=>import('./statistics-workspace').then(module=>module.StatisticsWorkspace),{loading:sectionLoading});
const FamilyWorkspace=dynamic(()=>import('./family-workspace').then(module=>module.FamilyWorkspace),{loading:sectionLoading});
const SiblingRace=dynamic(()=>import('./sibling-race').then(module=>module.SiblingRace));
const FriendsWorkspace=dynamic(()=>import('./friends-workspace').then(module=>module.FriendsWorkspace),{loading:sectionLoading});
const Exams=dynamic(()=>import('./exams').then(module=>module.Exams),{loading:sectionLoading});
const Journal=dynamic(()=>import('./journal').then(module=>module.Journal),{loading:sectionLoading});
const Coach=dynamic(()=>import('./coach').then(module=>module.Coach),{loading:sectionLoading});
const Analysis=dynamic(()=>import('./analysis').then(module=>module.Analysis),{loading:sectionLoading});

const navigation=[
 {id:'today',label:'Bugün',icon:LayoutDashboard},
 {id:'coach',label:'Koçum',icon:Compass},
 {id:'tasks',label:'Görevlerim',icon:ListTodo},
 {id:'topics',label:'Konularım',icon:BookOpen},
 {id:'exams',label:'Sınav Sonuçları',icon:ChartNoAxesCombined},
 {id:'stats',label:'Çalışma İstatistikleri',icon:BarChart3},
 {id:'friends',label:'Arkadaşlar',icon:UsersRound},
 {id:'family',label:'Ailem',icon:Heart},
 {id:'journal',label:'Günlüğüm',icon:NotebookPen},
 {id:'analysis',label:'Analiz',icon:Sparkles},
 {id:'settings',label:'Ayarlar',icon:Settings2},
] as const;
export type PageId=typeof navigation[number]['id'];
export function Dashboard({initialState,familyEnabled=false}: {familyEnabled?:boolean;initialState?: Promise<AppState | null>}){
 const [state,setState]=useState<AppState|null>(null);
 const initialRead=useRef(initialState);
 const [slowStart,setSlowStart]=useState(false);
 useEffect(()=>{
   if(state)return;
   const timer=setTimeout(()=>setSlowStart(true),3000);
   return()=>clearTimeout(timer);
 },[state]);
 const [page,setPage]=useState<PageId>('today');
 useEffect(()=>{window.scrollTo({top:0,behavior:'instant'})},[page]);
 const [searchTarget,setSearchTarget]=useState<{id:string;visit:number}>();
 const searchVisit=useRef(0);
 const [statisticsView,setStatisticsView]=useState<StatisticsView>('study');
 const [coachCheck,setCoachCheck]=useState<{owner:string|null;value:CheckIn}|null>(null);
 const [reportFocus,setReportFocus]=useState<CoachFocus>();
 const [resultView,setResultView]=useState<'school'|'yks'>('school');
 const [personalizing,setPersonalizing]=useState(false);
 const [welcome,setWelcome]=useState(false);
 const [onboardingActive,setOnboardingActive]=useState(false);
 const [medicineRefreshRevision,setMedicineRefreshRevision]=useState(0);
 const [linkedDate,setLinkedDate]=useState<string|null>(null);
 const [settingsInitialTab,setSettingsInitialTab]=useState<'appearance'|'plan'|'connections'|'account'>('appearance');
 const [settingsVisit,setSettingsVisit]=useState(0);
 const [busy,setBusy]=useState(false);
 const [queuedJobs,setQueuedJobs]=useState(0);
 const [queuePaused,setQueuePaused]=useState(false);
 const [queuedEducation,setQueuedEducation]=useState(false);
 const [reconciling,setReconciling]=useState(false);
 const [error,setError]=useState('');
 const [viewError,setViewError]=useState('');
 const [networkRecovery,setNetworkRecovery]=useState(false);
 const lastRecoveryActivity=useRef(-Infinity);
 const [canRetryView,setCanRetryView]=useState(false);
 const [online,setOnline]=useState(true);
 const [offlineOwner,setOfflineOwner]=useState<string|null>(null);
 const [mobileMenu,setMobileMenu]=useState(false);
 const menuButton=useRef<HTMLButtonElement>(null);
 const sidebar=useRef<HTMLElement>(null);
 useEffect(()=>{
   if(!mobileMenu)return;
   const desktop=window.matchMedia('(min-width: 761px)');
   const resize=()=>{if(desktop.matches)setMobileMenu(false)};
   const escape=(event:KeyboardEvent)=>{
     if(event.key==='Escape'){setMobileMenu(false);return;}
     if(event.key!=='Tab')return;
     const buttons=sidebar.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
     if(!buttons?.length)return;
     const first=buttons[0],last=buttons[buttons.length-1];
     if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
     if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
   };
   const trigger=menuButton.current;
   sidebar.current?.querySelector<HTMLButtonElement>('.nav-item.active')?.focus();
   desktop.addEventListener('change',resize);
   window.addEventListener('keydown',escape);
   return()=>{
     window.removeEventListener('keydown',escape);
     desktop.removeEventListener('change',resize);
     if(!desktop.matches)trigger?.focus({preventScroll:true});
   };
 },[mobileMenu]);
 const [theme,setTheme]=useState('ocean');
 const [appearance,setAppearance]=useState('dark');
 const [reduced,setReduced]=useState(false);
 const [simple,setSimple]=useState(false);
 const [previewChoice,setPreviewChoice]=useState<boolean|null>(null);
 const [newTask,setNewTask]=useState(false);
 const [timerOpen,setTimerOpen]=useState(false);
 const [timerFocus,setTimerFocus]=useState(false);
 const [timerOrigin,setTimerOrigin]=useState<FocusOrigin|null>(null);
 const timerTrigger=useRef<HTMLElement|null>(null);
 const [offset,setOffset]=useState(0);
 const [today,setToday]=useState('');
 const pending=useRef(false);
 const commandQueue=useRef<ReturnType<typeof createStudyCommandQueue>|null>(null);
 const commandRetryDelay=useRef(1000);
 const retryQueue=useCallback(async()=>{
   if(!navigator.onLine||document.visibilityState!=='visible')return;
   queueError.current=false;setError('');await commandQueue.current?.retry();
 },[]);
 const pendingForms=useRef(new Map<HTMLFormElement|string,Promise<boolean>>());
 const queueError=useRef(false);
 const dirtyRefresh=useRef(false);
 useEffect(()=>()=>commandQueue.current?.dispose(),[]);
 useEffect(()=>{
   if(!queuedJobs){commandRetryDelay.current=1000;return;}
   if(!queuePaused||!commandQueue.current?.retryable)return;
   let timer:ReturnType<typeof setTimeout>|null=null;
   let canceled=false,attempting=false;
   const suspend=()=>{if(timer!==null)clearTimeout(timer);timer=null;};
   const schedule=()=>{
     if(canceled||!commandQueue.current?.retryable||!navigator.onLine||document.visibilityState!=='visible')return;
     timer=setTimeout(()=>void resume(),commandRetryDelay.current);
   };
   const resume=async()=>{
     if(canceled||attempting||!commandQueue.current?.retryable||!navigator.onLine||document.visibilityState!=='visible')return;
     suspend();attempting=true;
     commandRetryDelay.current=Math.min(commandRetryDelay.current*2,30_000);
     try{await retryQueue();}finally{attempting=false;schedule();}
   };
   const visibility=()=>{if(document.visibilityState==='visible')void resume();else suspend();};
   schedule();
   window.addEventListener('online',resume);window.addEventListener('focus',resume);window.addEventListener('pageshow',resume);
   window.addEventListener('offline',suspend);window.addEventListener('pagehide',suspend);
   document.addEventListener('visibilitychange',visibility);
   return()=>{
     canceled=true;suspend();
     window.removeEventListener('online',resume);window.removeEventListener('focus',resume);window.removeEventListener('pageshow',resume);
     window.removeEventListener('offline',suspend);window.removeEventListener('pagehide',suspend);
     document.removeEventListener('visibilitychange',visibility);
   };
 },[queuePaused,queuedJobs,retryQueue]);
 useEffect(()=>{
   if(!queuedJobs)return;
   const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
   window.addEventListener('beforeunload',warn);
   return()=>window.removeEventListener('beforeunload',warn);
 },[queuedJobs]);
 const mutationEpoch=useRef(0);
 const readSequence=useRef(0);
 const stateRead=useRef<{epoch:number;allowPending:boolean;controller:AbortController;promise:Promise<AppState|null>}|null>(null);
 const stateRetryTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const stateRetryDelay=useRef(15_000);
 const cancelStateRetry=useCallback(()=>{
   if(stateRetryTimer.current!==null)clearTimeout(stateRetryTimer.current);
   stateRetryTimer.current=null;
 },[]);
 const cancelStateRead=useCallback(()=>{
   const read=stateRead.current;
   stateRead.current=null;readSequence.current++;
   read?.controller.abort();
 },[]);
 const reconciliationTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const cancelQueuedReconciliation=useCallback(()=>{
   if(reconciliationTimer.current!==null)clearTimeout(reconciliationTimer.current);
   reconciliationTimer.current=null;
 },[]);
 const expireSession=useCallback(()=>{
   discardUnboundOfflineStudy();setOfflineOwner(null);
   commandQueue.current?.dispose();commandQueue.current=null;pendingForms.current.clear();
   cancelQueuedReconciliation();cancelStateRetry();cancelStateRead();mutationEpoch.current++;
   pending.current=false;dirtyRefresh.current=false;queueError.current=false;
   setBusy(false);setQueuedJobs(0);setQueuePaused(false);setQueuedEducation(false);setReconciling(false);setError('');setViewError('');setNetworkRecovery(false);setCanRetryView(false);
   setState(emptyState(true));setOnboardingActive(false);
 },[cancelQueuedReconciliation,cancelStateRetry,cancelStateRead]);
 const preferenceDirty=useRef(false);
 const saveMetrics=useRef(createSaveMetrics());
 const metricsRoot=useRef<HTMLDivElement|null>(null);
 const pendingVisibility=useRef<{measurement:SaveMeasurement;previous:AppState;source:'optimistic'|'authoritative'}|null>(null);
 const publishMetrics=useCallback(()=>{
   metricsRoot.current?.setAttribute('data-save-metrics',saveMetrics.current.serialize());
 },[]);
 useLayoutEffect(()=>{
   const visible=pendingVisibility.current;
   if(visible&&state&&state!==visible.previous){
     visible.measurement.visible(visible.source);
     pendingVisibility.current=null;
   }
   // This is the React DOM commit, before paint; no extra render or request is needed.
   publishMetrics();
 },[state,publishMetrics]);
 const installState=useCallback((incoming:AppState)=>{
   cancelStateRetry();stateRetryDelay.current=15_000;
   const s={...emptyState(incoming.configured),...incoming};
   discardUnboundOfflineStudy();
   setOfflineOwner(s.offlineOwner??null);
   if(s.offlineOwner)void storeConfirmedOfflineStudy(s);
   if(s.education?.needs_onboarding)setOnboardingActive(true);
   setOffset(new Date(s.server_now).getTime()-Date.now());
   setState(commandQueue.current?commandQueue.current.install(s):s);
   if(s.settings&&!preferenceDirty.current){setTheme(normalizeTheme(s.settings.theme)??'ocean');setReduced(s.settings.reduced_motion);setSimple(s.settings.simple_view)}
   return s;
 },[cancelStateRetry]);
 const refresh=useCallback(function refresh(allowPending=false):Promise<AppState|null>{
   const epoch=mutationEpoch.current;
   if(pending.current&&!allowPending)return Promise.resolve(null);
   if(stateRead.current?.epoch===epoch&&stateRead.current.allowPending===allowPending)return stateRead.current.promise;
   cancelStateRetry();cancelStateRead();
   const controller=new AbortController();
   const sequence=++readSequence.current;
   const current=()=>!controller.signal.aborted&&epoch===mutationEpoch.current&&sequence===readSequence.current&&(!pending.current||allowPending);
   const seed=initialRead.current;
   initialRead.current=undefined;
   const complete=(body:AppState)=>{
     const latest=installState(body);
     setReconciling(false);setViewError('');setCanRetryView(false);
     if(!queueError.current)setError('');
     return latest;
   };
   const promise=(async()=>{
     setReconciling(true);setViewError('');setNetworkRecovery(false);setCanRetryView(false);
     if(seed){
       const body=await new Promise<AppState|null>(resolve=>{
         const finish=(value:AppState|null)=>{
           clearTimeout(timer);controller.signal.removeEventListener('abort',stop);resolve(value);
         };
         const stop=()=>finish(null);
         const timer=setTimeout(stop,6000);
         controller.signal.addEventListener('abort',stop,{once:true});
         void Promise.resolve(seed).then(finish,stop);
       });
       if(!current())return null;
       if(body)return complete(body);
     }
     for(let attempt=0;attempt<3;attempt++){
       if(!current())return null;
       if(!navigator.onLine||document.visibilityState!=='visible'){
         dirtyRefresh.current=true;setReconciling(false);return null;
       }
       let retryable=true;
       let receivedResponse=false;
       const attemptController=new AbortController();
       const abort=()=>attemptController.abort();
       controller.signal.addEventListener('abort',abort,{once:true});
       const timeout=setTimeout(abort,15_000);
       try{
         const response=await fetch('/api/state',{cache:'no-store',signal:attemptController.signal});
         receivedResponse=true;
         // A successful response can still have a truncated body after waking.
         retryable=response.ok||response.status>=500||response.status===408||response.status===429;
         const body=await response.json();
         if(!current())return null;
         if(body.redirect){discardUnboundOfflineStudy();window.location.assign(body.redirect);return null;}
         if(!response.ok&&response.status!==401)throw new Error(body.error?.message??'Veriler yüklenemedi.');
         return complete(body);
       }catch(e){
         if(!current())return null;
         if(!navigator.onLine||document.visibilityState!=='visible'){
           dirtyRefresh.current=true;setReconciling(false);return null;
         }
         // Retry only this read. A confirmed write must never be sent again to
         // repair its display, and a newer mutation invalidates the whole read.
         if(retryable&&attempt<2){
           await new Promise<void>(resolve=>{
             const finish=()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',finish);resolve();};
             const timer=setTimeout(finish,1000*(attempt+1));
             controller.signal.addEventListener('abort',finish,{once:true});
           });
           continue;
         }
         setReconciling(false);setCanRetryView(retryable);
         // Fetch rejects before an HTTP response when the connection resets.
         // Keep the last good view, distinguish this from an actual API failure,
         // and retain automatic retries even when navigator.onLine stays true.
         const disconnected=!receivedResponse&&!attemptController.signal.aborted&&e instanceof TypeError;
         setNetworkRecovery(disconnected);
         setViewError(disconnected?'':retryable?'Görünüm güncellenemedi. Yeniden deneyebilirsin.':e instanceof Error?e.message:'Veriler yüklenemedi.');
         if(retryable){
           const delay=stateRetryDelay.current;stateRetryDelay.current=Math.min(delay*2,60_000);
           stateRetryTimer.current=setTimeout(()=>{
             stateRetryTimer.current=null;
             if(!current())return;
             if(pending.current||!navigator.onLine||document.visibilityState!=='visible'){dirtyRefresh.current=true;return;}
             void refresh();
           },delay);
         }
         return null;
       }finally{
         clearTimeout(timeout);controller.signal.removeEventListener('abort',abort);
       }
     }
     return null;
   })();
   stateRead.current={epoch,allowPending,controller,promise};
   void promise.finally(()=>{if(stateRead.current?.promise===promise)stateRead.current=null;});
   return promise;
 },[installState,cancelStateRetry,cancelStateRead]);
 const enableOffline=async()=>{
   if(!navigator.onLine)throw new Error('İlk kopyayı hazırlamak için internete bağlan.');
   if(!await offlineShellReady(true))throw new Error('Çevrimdışı sayfa hazırlanamadı. Bağlantını kontrol edip yeniden dene.');
   const latest=await refresh();
   if(!offlineOwner||latest?.offlineOwner!==offlineOwner)throw new Error('Öğrenci hesabın doğrulanamadı. Sayfayı yenileyip yeniden dene.');
   await enableOfflineStudy(latest);
 };
 const retryStartup=()=>{
   cancelStateRead();
   void refresh();
 };
 const reconcileSaved=useCallback((measurement?:SaveMeasurement)=>{
   cancelQueuedReconciliation();
   const epoch=mutationEpoch.current;
   setReconciling(true);
   const reconcile=()=>{
     reconciliationTimer.current=null;
     // A later command cancels this read. Keep the epoch guard even before fetch
     // so an older queued reconciliation never adopts a newer mutation's state.
     if(pending.current||epoch!==mutationEpoch.current)return;
     const finishRefresh=measurement?.refresh();
     void refresh().then(latest=>{
       finishRefresh?.(Boolean(latest));publishMetrics();
     });
   };
   reconciliationTimer.current=setTimeout(reconcile,500);
 },[refresh,publishMetrics,cancelQueuedReconciliation]);
 const requestStateRefresh=useCallback(()=>{
   if(pending.current){dirtyRefresh.current=true;return;}
   const read=stateRead.current;
   if(read&&read.epoch===mutationEpoch.current){
     // Dirty hints may describe changes made after an active read's snapshot.
     // Coalesce them into one trailing read once the current read finishes.
     dirtyRefresh.current=true;
     void read.promise.then(()=>{
       if(pending.current||read.epoch!==mutationEpoch.current||!dirtyRefresh.current)return;
       dirtyRefresh.current=false;reconcileSaved();
     });
     return;
   }
   reconcileSaved();
 },[reconcileSaved]);
 useEffect(()=>{
   const suspend=()=>{
     if(stateRead.current||reconciliationTimer.current!==null||stateRetryTimer.current!==null)dirtyRefresh.current=true;
     cancelQueuedReconciliation();cancelStateRetry();cancelStateRead();setReconciling(false);
   };
   const resume=()=>{
     if(!navigator.onLine||document.visibilityState!=='visible')return;
     if(dirtyRefresh.current){dirtyRefresh.current=false;requestStateRefresh();}
   };
   const visibility=()=>{if(document.visibilityState==='visible')resume();else suspend();};
   document.addEventListener('visibilitychange',visibility);
   window.addEventListener('offline',suspend);window.addEventListener('online',resume);
   window.addEventListener('pagehide',suspend);window.addEventListener('pageshow',resume);
   window.addEventListener('focus',resume);
   return()=>{
     document.removeEventListener('visibilitychange',visibility);
     window.removeEventListener('offline',suspend);window.removeEventListener('online',resume);
     window.removeEventListener('pagehide',suspend);window.removeEventListener('pageshow',resume);
     window.removeEventListener('focus',resume);
     cancelQueuedReconciliation();cancelStateRetry();cancelStateRead();
   };
 },[requestStateRefresh,cancelQueuedReconciliation,cancelStateRetry,cancelStateRead]);
 useEffect(()=>{
   if(!networkRecovery)return;
   const recoverOnActivity=(event:Event)=>{
     if(!navigator.onLine||document.visibilityState!=='visible'||(event instanceof KeyboardEvent&&event.repeat))return;
     // Returning to an idle computer need not emit focus or visibilitychange.
     // Retry on the first interaction, but don't flood a broken connection.
     const now=performance.now();
     if(now-lastRecoveryActivity.current<15_000)return;
     lastRecoveryActivity.current=now;
     requestStateRefresh();
   };
   window.addEventListener('pointerdown',recoverOnActivity,{passive:true});
   window.addEventListener('keydown',recoverOnActivity);
   return()=>{
     window.removeEventListener('pointerdown',recoverOnActivity);
     window.removeEventListener('keydown',recoverOnActivity);
   };
 },[networkRecovery,requestStateRefresh]);
 const timezone=state?.settings?.timezone;
 useEffect(()=>{
   const updateDay=()=>setToday(localDate(new Date(),timezone));
   queueMicrotask(updateDay);
   const tick=window.setInterval(updateDay,30_000);
   document.addEventListener('visibilitychange',updateDay);
   return()=>{window.clearInterval(tick);document.removeEventListener('visibilitychange',updateDay)};
 },[timezone]);
 const offlineTaskNotice=useOfflineTasks(offlineOwner,requestStateRefresh);
 const realtime=useStudyRealtime({enabled:Boolean(state?.authenticated&&state?.configured),onDirty:requestStateRefresh,onReconnect:requestStateRefresh});
 useEffect(()=>{

   queueMicrotask(()=>{ const saved=localStorage.getItem('yksim-appearance');if(saved)setAppearance(saved);
   const savedTheme=localStorage.getItem('yksim-theme');const supportedTheme=savedTheme?normalizeTheme(savedTheme):undefined;
   if(supportedTheme){preferenceDirty.current=true;setTheme(supportedTheme);if(savedTheme!==supportedTheme)localStorage.setItem('yksim-theme',supportedTheme)}
   const savedPreview=localStorage.getItem('yksim-chart-preview');if(savedPreview!==null)setPreviewChoice(savedPreview==='true');
   const savedReduced=localStorage.getItem('yksim-reduced');const savedSimple=localStorage.getItem('yksim-simple');
   if(savedReduced!==null||savedSimple!==null)preferenceDirty.current=true;
   setReduced(savedReduced==='true');setSimple(savedSimple==='true'); });
   queueMicrotask(()=>void refresh());
   queueMicrotask(()=>{const query=new URLSearchParams(window.location.search);if(query.get('page')==='family'&&familyEnabled)setPage('family');else if(query.get('page')==='friends')setPage('friends');else if(query.get('page')==='coach')setPage('coach');else if(query.get('settings')==='connections'){setSettingsInitialTab('connections');setPage('settings')}});
   const reconnect=()=>setOnline(navigator.onLine);
   queueMicrotask(reconnect);
   window.addEventListener('online',reconnect);window.addEventListener('offline',reconnect);
   if('serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});
   return()=>{window.removeEventListener('online',reconnect);window.removeEventListener('offline',reconnect)};
 },[refresh,familyEnabled]);
 useEffect(()=>{
   const query=window.matchMedia('(prefers-color-scheme: dark)');
   const update=()=>{document.documentElement.dataset.theme=theme;document.documentElement.dataset.appearance=theme==='white'?'light':theme==='black'?'dark':appearance==='system'?(query.matches?'dark':'light'):appearance;document.documentElement.dataset.reduced=String(reduced);document.documentElement.dataset.simple=String(simple)};
   update();query.addEventListener('change',update);return()=>query.removeEventListener('change',update);
 },[theme,appearance,reduced,simple]);
 const command:CommandFn=async(type,payload,options)=>{
   const enteredAt=performance.now();
   if(!state?.authenticated){setError('Kayıt oluşturmak için önce hesap kurulumunu tamamlayıp giriş yapmalısın.');return false}
   if(!navigator.onLine || networkRecovery || offlineTaskNotice) {
     const creating = type === 'task.create';
     const completing = type === 'task.update' && payload.progress === 1 &&
       Object.keys(payload).every(key => ['id','expected_revision','progress','steps'].includes(key));
     if ((creating || completing) && offlineOwner && offlineStudySavedAt(offlineOwner)) {
       const formKey = 'offline:' + JSON.stringify([type,payload]);
       const active = pendingForms.current.get(formKey);
       if (active) return active;
       const save = (async () => {
         try {
           const engine = await loadOfflineTaskEngine();
           let id = String(payload.id);
           if (creating) {
             const {title, plan_date, ...details} = payload;
             id = await engine.create(offlineOwner, {title:String(title), date:String(plan_date), details});
           } else {
             await engine.complete(offlineOwner, id, payload.expected_revision);
           }
           cancelStateRead();
           mutationEpoch.current++;
           setState(previous => previous ? optimisticCommand(previous,type,payload,id,new Date().toISOString()) ?? previous : previous);
           options?.onAccepted?.();
           setError('');
           return true;
         } catch (reason) {
           setError(reason instanceof Error ? reason.message : 'Görev bu cihaza kaydedilemedi.');
           return false;
         }
       })();
       pendingForms.current.set(formKey,save);
       try {return await save;} finally {pendingForms.current.delete(formKey);}
     }
     if(!navigator.onLine){setError('Bu işlem için internet bağlantısı gerekiyor.');return false;}
   }
   const durableForm=type.endsWith('.create')||['exam.update','practice.update','journal.update','settings.update','plan.update',
     'education.profile.save','education.draft.save','education.results.batch'].includes(type)||(type==='task.update'&&'title' in payload);
   const submittingForm=document.activeElement instanceof HTMLElement?document.activeElement.closest('form'):null;
   const formKey=durableForm?(submittingForm??JSON.stringify({type,payload})):null;
   // A second submit of the same open form observes its existing completion.
   // Direct timer/task controls always enqueue distinct intents and request IDs.
   if(formKey&&pendingForms.current.has(formKey))return pendingForms.current.get(formKey)!;
   const now=new Date(Date.now()+offset).toISOString();
   const requestId=crypto.randomUUID();
   if(!pending.current||Boolean(commandQueue.current?.count)){
     if(commandQueue.current?.paused)return false;
     if(!commandQueue.current)commandQueue.current=createStudyCommandQueue(state,{
       send:async(command,minimal,measurement)=>{
         const education=command.type.startsWith('education.');
         const response=await fetch(education?'/api/education':'/api/command',{method:'POST',signal:AbortSignal.timeout(15_000),headers:{'Content-Type':'application/json',...(minimal?{Prefer:'return=minimal'}:{})},
           body:JSON.stringify(education?{...command,type:command.type.slice(10)}:command),...(command.type==='timer.finish'?{keepalive:true}:{})});
         measurement?.response(response.status,response.headers.get('server-timing'));
         if(response.status===401)expireSession();
         const data=await response.json().catch(error=>{
           if(!response.ok)throw new CommandRequestError('İşlem kaydedilemedi.',response.status);
           throw error;
         });const receivedAt=performance.now();
         if(!response.ok)throw new CommandRequestError(data.error?.message??'İşlem kaydedilemedi.',response.status);
         return education?{...data.result,state:data.state?{...commandQueue.current!.confirmed,education:data.state}:undefined,partialState:true,receivedAt}:{...data,receivedAt};
       },
       recover:async()=>{
         try{const response=await fetch('/api/state',{cache:'no-store',signal:AbortSignal.timeout(15_000)});
           if(response.status===401){expireSession();return null;}
           const latest=await response.json();
           if(latest.redirect){discardUnboundOfflineStudy();window.location.assign(latest.redirect);return null;}
           return response.ok?{...emptyState(true),...latest}:null;
         }catch{return null;}
       },
       change:(visible,count,paused)=>{
         pending.current=count>0;setBusy(count>0);setQueuedJobs(count);setQueuePaused(paused);setQueuedEducation(commandQueue.current?.hasPendingEducation??false);setState(visible);publishMetrics();
       },
       error:message=>{queueError.current=true;setError(message);publishMetrics();},
       committed:(latest,partial)=>{mutationEpoch.current++;if(!partial){cancelStateRetry();stateRetryDelay.current=15_000;setOffset(Date.parse(latest.server_now)-Date.now());setViewError('');setNetworkRecovery(false);setCanRetryView(false);}
         if(latest.settings&&!preferenceDirty.current){setTheme(normalizeTheme(latest.settings.theme)??'ocean');setReduced(latest.settings.reduced_motion);setSimple(latest.settings.simple_view);}
       },
       settled:(measurement,needsRefresh)=>{
         mutationEpoch.current++;
         if(needsRefresh||dirtyRefresh.current||offlineStudySavedAt(offlineOwner)){dirtyRefresh.current=false;reconcileSaved(measurement);}
         else setReconciling(false);
       },
     });
     cancelQueuedReconciliation();cancelStateRetry();cancelStateRead();mutationEpoch.current++;queueError.current=false;setError('');setReconciling(false);
     const previous=commandQueue.current.state;
     const measurement=saveMetrics.current.start(type,enteredAt);
     const done=commandQueue.current.enqueue({request_id:requestId,type,payload},now,measurement);
     if(!done)return false;
     if(formKey){pendingForms.current.set(formKey,done);void done.finally(()=>{if(pendingForms.current.get(formKey)===done)pendingForms.current.delete(formKey);});}
     if(commandQueue.current.state!==previous)pendingVisibility.current={measurement,previous,source:'optimistic'};
     publishMetrics();
     // A task form may close on local acceptance while retaining its durable
     // result for draft recovery. Pending/retry status stays with the queue.
     options?.onAccepted?.();
     // Direct controls report local acceptance. Forms keep their durable result.
     const immediate=type.startsWith('timer.')||type==='task.delete'||(type==='task.update'&&!('title' in payload));
     return immediate?true:done;
   }
   return false;
 };
 const educationCommand:EducationCommand=(type,payload)=>command('education.'+type,payload);
 const go=(p:PageId,settingsTab?:'plan'|'connections'|'account')=>{setReportFocus(undefined);if(p==='stats')setStatisticsView('study');if(p==='settings'){setSettingsInitialTab(settingsTab??'appearance');setSettingsVisit(value=>value+1);}setLinkedDate(null);setSearchTarget(undefined);setPage(p);setMobileMenu(false);const url=new URL(window.location.href);if(p==='friends'||p==='coach'||p==='family')url.searchParams.set('page',p);else url.searchParams.delete('page');if(p==='settings'&&settingsTab==='connections')url.searchParams.set('settings','connections');else url.searchParams.delete('settings');window.history.replaceState(window.history.state,'',url)};
 const openSearchResult=(p:PageId,id?:string)=>{
   go(p);
   if(id)setSearchTarget({id,visit:++searchVisit.current});
 };
 const goFromReport=(p:PageId,date?:string)=>{go(p);if(date&&(p==='journal'||p==='exams'||p==='stats'))setLinkedDate(date)};
 const openPractice=()=>{go('stats');setStatisticsView('practice')};
 const openExamDateSettings=()=>go('settings','plan');
 const previewEnabled=Boolean(state&&!state.configured&&(previewChoice??true));
 const todayState=state&&previewEnabled?createChartPreviewState(state):state;
 const openTimer=()=>{timerTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setTimerFocus(false);setTimerOpen(true)};
 const openFocusTimer=(source:HTMLElement)=>{
   timerTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
   const {left,top,width,height}=source.getBoundingClientRect();
   setTimerOrigin({left,top,width,height});setTimerFocus(true);setTimerOpen(true);
 };
 const closeTimer=()=>{
   setTimerOpen(false);setTimerFocus(false);
   requestAnimationFrame(()=>{
     const trigger=timerTrigger.current;
     if(trigger?.isConnected)trigger.focus({preventScroll:true});
     else document.querySelector<HTMLElement>('.focus-card-expand, .floating-timer button')?.focus({preventScroll:true});
   });
 };
 const displayName=state?.settings?.display_name?.trim() || 'Öğrenci';
 const instantBusy=busy&&(queuedJobs===0||queuePaused);
 const initials=displayName.split(/\s+/).map(part=>Array.from(part)[0]).filter(Boolean).slice(0,2).join('').toLocaleUpperCase('tr-TR');
 const title=page==='today'?'Merhaba, '+displayName+'.':navigation.find(n=>n.id===page)?.label;
 const descriptions:Record<PageId,string>={coach:'Sürene ve çalışma geçmişine göre birlikte bir sonraki adımı seçelim.',today:'Kendi ritminde, hedefe doğru. İşte bugünün çalışma alanı.',tasks:'Haftanı planla, görevlerinin süresini ve ilerlemeni takip et.',topics:'Ne öğrendiğini ve bir sonraki adımını gör.',exams:'Sonuçlarını zaman içinde birlikte değerlendirelim.',stats:'Çalışma süreni, çözdüğün soru ve testleri birlikte incele.',family:'Çalışma özetini paylaş ve bağlı telefonları yönet.',friends:'Birlikte çalış, birbirinizi tatlı bir şekilde motive edin.',journal:'Günün düşüncelerine küçük bir alan.',analysis:'Kayıtlarından anlamlı gözlemlere.',settings:'Çalışma alanını kendine göre düzenle.'};
 const profile=state?.education?.profile;
 const yksEnabled=profile?.yks_goal??true;
 const schoolEnabled=Boolean(profile&&(profile.education_level!=='graduate'||state?.education?.courses.some(course=>course.context==='school')||state?.education?.results.length));
 const visibleNavigation=navigation.filter(item=>item.id==='family'?familyEnabled:item.id==='coach'?state?.authenticated&&state.configured:item.id==='topics'?yksEnabled||profile?.education_level==='university':item.id==='tasks'?profile?.modules.tasks??true:item.id==='exams'?profile?.modules.results??true:item.id==='stats'?profile?.modules.statistics??true:item.id==='journal'?profile?.modules.journal??true:true);
 const connectionNotice=networkRecovery&&<div role="status" className="notice" data-state-recovery="network"><WifiOff size={18}/><span>{state?'Bağlantı bekleniyor. Son verilerin korunuyor; bağlantı gelince görünüm otomatik güncellenecek.':'Sunucuya bağlantı kurulamadı. Otomatik yeniden deneniyor.'}</span><button className="button secondary" disabled={reconciling||busy} onClick={state?()=>void refresh():retryStartup}>{state?'Şimdi yeniden dene':'Tekrar dene'}</button></div>;
 const viewNotice=connectionNotice||(viewError&&<div role="alert" className="notice error"><AlertCircle size={18}/><span>{viewError}</span>{canRetryView&&<button className="button secondary" disabled={reconciling||busy} onClick={()=>void refresh()}>Görünümü yeniden dene</button>}</div>);
 if(!state)return <main className="login-page">
   {connectionNotice||(viewError||error?<div role="alert" className="notice error"><AlertCircle size={18}/><span>{viewError||error}</span><button className="button secondary" onClick={retryStartup}>Tekrar dene</button></div>
     :slowStart||!online?<div className="notice"><WifiOff size={18}/><span role="status">{online?'Bağlantı bekleniyor. Çalışma alanın henüz yüklenmedi.':'İnternet bağlantısı kesildi.'}</span><button className="button secondary" onClick={retryStartup}>Tekrar dene</button></div>
     :<p className="loading" role="status">Çalışma alanı yükleniyor…</p>)}
 </main>;
 if(state.configured&&!state.authenticated)return <Login/>;
 if(state.education&&(state.education.needs_onboarding||onboardingActive))return <EducationCommandContext value={educationCommand}><main style={{maxWidth:1200,margin:'auto',padding:'24px'}}><StudentClassroom state={state}/>{error&&<div role="alert" className="notice error">{error}{queuePaused&&<button className="button secondary" onClick={retryQueue}>Bekleyen kayıtları yeniden dene</button>}</div>}{viewNotice}<EducationSetup education={state.education} command={educationCommand} busy={busy} onDone={()=>{setOnboardingActive(false);setPage('today');setWelcome(true);}}/></main></EducationCommandContext>;
 return <MedicineProvider enabled={profile?.education_level==='university'} refreshRevision={medicineRefreshRevision}><EducationCommandContext value={educationCommand}><ModalErrorContext value={error}><ModalRetryContext value={queuePaused?retryQueue:null}><div className="app-shell" ref={metricsRoot} data-save-metrics="[]" data-realtime-status={realtime.status}>
   <a className="skip-link" href="#main">İçeriğe geç</a>
   <aside ref={sidebar} id="workspace-sidebar" className={'sidebar '+searchStyles.sidebar+(mobileMenu?' is-open':'')}>
     <div className="brand"><span className="brand-mark">y</span><span>YKSim<span className="brand-dot">.</span></span><button className="mobile-only icon-button" onClick={e=>{e.preventDefault();setMobileMenu(false)}} aria-label="Menüyü kapat"><X size={20}/></button></div>
     <div className="workspace-label">KİŞİSEL ÇALIŞMA ALANIN</div>
     <nav aria-label="Ana gezinme">{visibleNavigation.map(({id,label,icon:Icon})=><button key={id} className={'nav-item '+(page===id?'active':'')} aria-current={page===id?'page':undefined} onClick={()=>go(id)}><Icon size={19}/><span>{label}</span>{page===id&&<span className="nav-dot"/>}</button>)}</nav>
     <div className="sidebar-bottom"><div className="exam-target"><div className="target-icon"><BookOpen size={20}/></div><div><strong>{yksEnabled?'YKS '+(state.settings?.exam_year??new Date().getFullYear()):profile?levelLabels[profile.education_level]:'Çalışma alanım'}</strong><span>{state.education?.terms.find(term=>term.id===profile?.active_term_id)?.name??'Hedefine doğru'}</span></div></div><button className="profile-button" onClick={()=>{setPersonalizing(false);go('settings','account')}}><ProfileAvatar initials={initials}/><span><strong>{displayName}</strong><small>Kişisel hesap</small></span><Settings2 size={16}/></button></div>
   </aside>
   {mobileMenu&&<button className="menu-scrim" tabIndex={-1} aria-hidden="true" onClick={()=>setMobileMenu(false)}/>}
   <div className="main-shell">
     <header className={'topbar '+searchStyles.bar}><div className="breadcrumbs"><button ref={menuButton} aria-expanded={mobileMenu} aria-controls="workspace-sidebar" className="mobile-only icon-button" aria-label="Menüyü aç" onClick={()=>setMobileMenu(true)}><Menu size={22}/></button><span>Çalışma alanım</span><ChevronRight size={14}/><strong>{navigation.find(n=>n.id===page)?.label}</strong></div><div className="topbar-right"><WorkspaceSearch state={state} pages={visibleNavigation} today={today} showYks={yksEnabled} navigate={openSearchResult}/><span className={'sync-status '+(!online||networkRecovery?'warning':'')} aria-live="polite" data-pending-commands={queuedJobs}>{!online||networkRecovery?<WifiOff size={15}/>:<CloudCheck size={15}/>}<span>{!online?'Çevrimdışı':offlineTaskNotice?'Görev eşitlemesi bekleniyor':queuePaused?'Kayıtlar bekliyor':reconciling?'Görünüm güncelleniyor…':busy?queuedJobs?`Kaydediliyor… ${queuedJobs} işlem`:'Kaydediliyor…':networkRecovery?'Bağlantı bekleniyor…':viewError?'Görünüm güncel değil':state?.authenticated?'Hesabın güncel':'Kurulum bekliyor'}</span></span><ProfileAvatar initials={initials} small/></div></header>
     <main id="main" data-page={page}>
       {state?.authenticated&&<StudentClassroom state={state}/>}
       {page==='coach'&&state?.authenticated&&state.configured?null:<div className="page-heading"><div><p className="eyebrow">{page==='today'?(today?formatDay(today):'Bugün'):'YKSim / '+navigation.find(n=>n.id===page)?.label}</p><h1>{title}</h1><p>{descriptions[page]}</p></div>{page==='today'&&(profile?.modules.tasks??true)&&<button className="button secondary" onClick={()=>{go('tasks');setNewTask(true)}}><ListTodo size={17}/>Günü planla<ArrowUpRight size={16}/></button>}</div>}
       {!state?.configured&&<div className="setup-banner"><ShieldCheck size={22}/><div><strong>Kişisel alanın kurulum için hazır.</strong><p>Veritabanı bağlantısı henüz kurulmadı. Kayıtların oluşmadan önce hesabını bağlamalısın.</p></div><button className="text-button" onClick={()=>go('settings')}>Kurulum bilgileri<ChevronRight size={16}/></button></div>}
       {state&&!state.configured&&(page==='today'||page==='stats'||page==='exams')&&<div className="preview-banner" role="status"><ChartNoAxesCombined size={21}/><div><strong>{previewEnabled?'Örnek grafik önizlemesi açık.':'Örnek grafik önizlemesi kapalı.'}</strong><p>{previewEnabled?'Örnek görevler ve grafikler yalnızca önizleme içindir; gerçek kayıtların değişmez.':'Gerçek boş görünümü izliyorsun. İstersen örnek grafikleri aç.'}</p></div><button className="button secondary" aria-pressed={previewEnabled} onClick={()=>{const next=!previewEnabled;setPreviewChoice(next);localStorage.setItem('yksim-chart-preview',String(next))}}>{previewEnabled?'Gerçek boş görünümü göster':'Örnekleri göster'}</button></div>}
       {error&&<div role="alert" className="notice error"><AlertCircle size={18}/><span>{error}</span>{queuePaused&&<button className="button secondary" onClick={retryQueue}>Bekleyen kayıtları yeniden dene</button>}{!queuePaused&&<button className="icon-button" aria-label="Uyarıyı kapat" onClick={()=>setError('')}><X size={16}/></button>}</div>}
       {viewNotice}
       {online&&<OfflineRecoveryNotice owner={offlineOwner} enable={enableOffline}/>}
       {offlineTaskNotice&&<div className="notice" role="status">{offlineTaskNotice} <a className="text-button" href="/offline.html?page=tasks">Görev eşitlemesini gör</a></div>}
       {(!online||networkRecovery)&&!offlineTaskNotice&&!queuedJobs&&!busy&&<OfflineSummaryLink owner={offlineOwner}/>}
       {page==='today'&&(!profile||welcome)&&<div className="setup-banner"><GraduationCap size={22}/><div><strong>{welcome?'Çalışma alanın hazır.':'Okul ve üniversite derslerine de yer aç.'}</strong><p>{welcome?'İlk görevini oluşturabilir, dersini seçip sayacı başlatabilir veya sınav sonuçlarını girebilirsin.':'YKS geçmişini koruyarak öğrenci profilini ve derslerini kişiselleştir.'}</p></div><button className="text-button" onClick={()=>{setPersonalizing(true);go('settings');}}>Öğrenci profilim<ChevronRight size={16}/></button>{welcome&&<button className="icon-button" aria-label="Karşılama bilgisini kapat" onClick={()=>setWelcome(false)}><X size={16}/></button>}</div>}
       {todayState&&familyEnabled&&page==='today'&&<SiblingRace onManage={()=>go('family')}/>}
       {todayState&&page==='today'&&<Today state={todayState} preview={previewEnabled} command={command} busy={instantBusy} offset={offset} go={go} openTimer={openTimer} expandTimer={openFocusTimer} onTask={id=>openSearchResult('tasks',id)} addTask={()=>{go('tasks');setNewTask(true)}} openExamDateSettings={openExamDateSettings} openPractice={openPractice}/>}
       {state&&page==='tasks'&&<Tasks key={searchTarget?.visit} initialTaskId={searchTarget?.id} state={state} command={command} busy={instantBusy} requestNew={newTask} onNewHandled={()=>setNewTask(false)}/>}
       {state&&page==='coach'&&(state.configured&&state.authenticated?
         <Coach key={JSON.stringify([offlineOwner,today])} state={state} today={today||localDate(undefined,timezone)} owner={offlineOwner}
           check={coachCheck?.owner===offlineOwner?coachCheck.value:null} saveCheck={value=>setCoachCheck(value?{owner:offlineOwner,value}:null)}
           command={command} busy={instantBusy} openTimer={openTimer} onSettings={()=>{setPersonalizing(false);go('settings','plan')}}
           onTask={id=>openSearchResult('tasks',id)} onTopic={id=>openSearchResult('topics',id)}
           onExam={id=>{setResultView('yks');openSearchResult('exams',id)}} onDay={date=>goFromReport('stats',date)}
           onAnalysis={focus=>{go('analysis');setReportFocus(focus)}}/>
         :<p className="notice">Koç önerileri için öğrenci hesabını bağla.</p>)}
       {state&&page==='topics'&&(profile?.education_level==='university'?<StudentTopics key={searchTarget?.visit} initialYks={Boolean(searchTarget)} yksEnabled={yksEnabled} legacy={<Topics key={searchTarget?.visit} initialTopicId={searchTarget?.id} onOpenTask={id=>openSearchResult('tasks',id)} state={state} command={command} busy={instantBusy}/>}/>:<Topics key={searchTarget?.visit} initialTopicId={searchTarget?.id} onOpenTask={id=>openSearchResult('tasks',id)} state={state} command={command} busy={instantBusy}/>)}
       {state&&page==='settings'&&<><div className="settings-tabs"><button aria-pressed={personalizing} className={personalizing?'active':''} onClick={()=>setPersonalizing(true)}>Öğrenci alanım</button><button aria-pressed={!personalizing} className={!personalizing?'active':''} onClick={()=>setPersonalizing(false)}>Genel ayarlar</button></div>{personalizing?<EducationSettings state={state} command={educationCommand} busy={instantBusy||queuedEducation} onSaved={()=>{setMedicineRefreshRevision(value=>value+1);setWelcome(true);go('today');}}/>:<Preferences key={settingsVisit} state={state} offlineOwner={offlineOwner} enableOffline={enableOffline} command={command} busy={instantBusy} initialTab={settingsInitialTab} theme={theme} appearance={appearance} reduced={reduced} simple={simple} setTheme={v=>{preferenceDirty.current=true;setTheme(v);localStorage.setItem('yksim-theme',v)}} setAppearance={v=>{setAppearance(v);localStorage.setItem('yksim-appearance',v)}} setReduced={v=>{preferenceDirty.current=true;setReduced(v);localStorage.setItem('yksim-reduced',String(v))}} setSimple={v=>{preferenceDirty.current=true;setSimple(v);localStorage.setItem('yksim-simple',String(v))}}/>}</>}
       {state&&page==='exams'&&<>{schoolEnabled&&yksEnabled&&<div className="settings-tabs"><button className={resultView==='school'?'active':''} onClick={()=>setResultView('school')}>Ders Sınavları</button><button className={resultView==='yks'?'active':''} onClick={()=>setResultView('yks')}>YKS Denemeleri</button></div>}{state.education&&schoolEnabled&&(!yksEnabled||resultView==='school')?(profile?.education_level==='university'?<MedicineSchoolResults education={state.education} command={educationCommand} busy={instantBusy||queuedEducation}/>:<SchoolResults education={state.education} command={educationCommand} busy={instantBusy||queuedEducation}/>):<Exams onOpenTopic={yksEnabled&&!previewEnabled&&visibleNavigation.some(item=>item.id==='topics')?id=>openSearchResult('topics',id):undefined} key={searchTarget?.visit??linkedDate??'all'} initialReviewId={searchTarget?.id} initialDate={linkedDate??undefined} state={previewEnabled&&todayState?todayState:state} command={command} busy={instantBusy} preview={previewEnabled}/>}</>}
       {state&&page==='journal'&&<Journal key={linkedDate??'today'} initialDate={linkedDate??undefined} state={state} command={command} busy={instantBusy}/>}
       {state&&page==='analysis'&&<Analysis initialFocus={reportFocus} onOpenDay={date=>goFromReport('stats',date)} onOpenTasks={()=>go('tasks')} onOpenJournal={()=>go('journal')} journalAnalysisEnabled={state.settings?.journal_analysis_enabled===true}/>}
       {state&&page==='stats'&&<StatisticsWorkspace initialDate={linkedDate} state={state} practiceState={previewEnabled&&todayState?todayState:state} command={command} busy={instantBusy} preview={previewEnabled} go={goFromReport} view={statisticsView} onViewChange={setStatisticsView}/>}
       {state&&page==='friends'&&<FriendsWorkspace/>}
       {familyEnabled&&page==='family'&&<><SiblingRace/><FamilyWorkspace/></>}
       <footer className="page-footer"><span>Her gün aynı olmak zorunda değil.</span><a href="/classroom">Hesap ve sınıf alanı</a><span>YKSim <span className="subtle">·</span> Kişisel çalışma alanın</span></footer>
     </main>
   </div>
   <nav className="bottom-nav" aria-label="Mobil gezinme">{visibleNavigation.filter(item=>item.id!=='settings').slice(0,visibleNavigation.some(item=>item.id==='coach')?4:3).map(({id,label,icon:Icon})=><button key={id} onClick={()=>go(id)} aria-current={page===id?'page':undefined}><Icon size={21}/>{label}</button>)}<button onClick={()=>go('settings')} aria-current={page==='settings'?'page':undefined}><Settings2 size={21}/>Ayarlar</button></nav>
   {state&&((profile?.modules.timer??true)||state.sessions.some(session=>session.status!=='finished'))&&<TimerPanel state={state} command={command} busy={instantBusy} offset={offset} expanded={timerOpen} focus={timerFocus} origin={timerOrigin} onFocus={openFocusTimer} onClose={closeTimer}/>}
 </div></ModalRetryContext></ModalErrorContext></EducationCommandContext></MedicineProvider>
}

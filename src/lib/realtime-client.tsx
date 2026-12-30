'use client';
import {useEffect,useRef,useState} from 'react';

const VERSION_INTERVAL=30_000;
const FALLBACK_INTERVAL=120_000;
const REPAIR_INTERVAL=300_000;

/** Owner devices broadcast invalidations only. Version reads repair missed notices. */
export function useStudyRealtime({enabled,onDirty,onReconnect}:{enabled:boolean;onDirty:()=>void;onReconnect?:()=>void}){
  const [status,setStatus]=useState<'disabled'|'connected'|'error'>('disabled');
  const callbacks=useRef({onDirty,onReconnect});
  useEffect(()=>{callbacks.current={onDirty,onReconnect};},[onDirty,onReconnect]);
  useEffect(()=>{
    if(!enabled)return;
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let active:AbortController|null=null;
    let version:string|null|undefined;
    let lastRepair=Date.now();
    let initialized=false;
    let subscribed:string|undefined;
    let disconnect:(()=>void)|undefined;
    let burst:ReturnType<typeof setTimeout>|undefined;
    const closeStream=()=>{
      clearTimeout(burst);burst=undefined;
      subscribed=undefined;disconnect?.();disconnect=undefined;
    };
    const listen=async(topic:unknown)=>{
      const endpoint=process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if(!visible()||!endpoint||!key||typeof topic!=='string'||!/^koc-[a-f0-9-]{36}$/.test(topic)){
        closeStream();return;
      }
      if(subscribed===topic)return;
      closeStream();subscribed=topic;
      try{
        const {createClient}=await import('@supabase/supabase-js');
        if(!visible()||subscribed!==topic||disconnect)return;
        const client=createClient(endpoint,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
        const channel=client.channel(topic,{config:{private:false}});
        const current=()=>visible()&&subscribed===topic;
        const changed=()=>{
          if(!current()||burst)return;
          burst=setTimeout(()=>{
            burst=undefined;
            if(current()){
              lastRepair=Date.now();callbacks.current.onDirty();
              window.dispatchEvent(new Event('yksim:score'));
            }
          },60);
        };
        disconnect=()=>{void client.removeChannel(channel).catch(()=>{});};
        channel.on('broadcast',{event:'changed'},changed).subscribe(state=>{
          if(!current())return;
          // Catch work committed between the initial read and joining the channel.
          if(state==='SUBSCRIBED')changed();
          else if(state==='CLOSED')closeStream();
        });
      }catch{if(subscribed===topic)closeStream();}
    };
    let resumedDuringCheck=false;
    const visible=()=>!stopped&&navigator.onLine&&document.visibilityState==='visible';
    const repair=()=>{lastRepair=Date.now();(callbacks.current.onReconnect??callbacks.current.onDirty)();};
    const check=async(resuming=false)=>{
      if(!visible())return;
      // A tab can regain focus while the version probe is still in flight.
      // Reuse that request but remember to refresh even on an unchanged version.
      if(active){if(resuming)resumedDuringCheck=true;return;}
      resumedDuringCheck=false;
      clearTimeout(timer);
      const controller=new AbortController();active=controller;
      const timeout=setTimeout(()=>controller.abort(),10_000);
      let interval=VERSION_INTERVAL;
      try{
        const response=await fetch('/api/realtime?session=1&live=1',{cache:'no-store',credentials:'same-origin',signal:controller.signal});
        const body=await response.json();
        if(!visible()||active!==controller)return;
        if(!response.ok){
          if(response.status===401||response.status===403)closeStream();
          throw new Error('Version check unavailable');
        }
        if('topic' in body)void listen(body.topic);
        if(body.enabled===true&&(body.version===null||typeof body.version==='string')){
          setStatus('connected');
          if(!initialized||version===undefined){
            // Close the race between the initial state read and version baseline.
            repair();
          }else if(version!==body.version){
            lastRepair=Date.now();callbacks.current.onDirty();
          }else if(resuming||resumedDuringCheck||Date.now()-lastRepair>=REPAIR_INTERVAL)repair();
          version=body.version;
        }else if(body.enabled===false){
          setStatus('disabled');interval=FALLBACK_INTERVAL;version=undefined;
          if(resuming||resumedDuringCheck||Date.now()-lastRepair>=FALLBACK_INTERVAL)repair();
        }else throw new Error('Invalid version response');
        initialized=true;
      }catch{
        if(!visible()||active!==controller)return;
        setStatus('error');interval=FALLBACK_INTERVAL;version=undefined;
        if(resuming||resumedDuringCheck||Date.now()-lastRepair>=FALLBACK_INTERVAL)repair();
      }finally{
        clearTimeout(timeout);
        if(active===controller){active=null;if(visible())timer=setTimeout(()=>void check(),interval);}
      }
    };
    const suspend=()=>{closeStream();clearTimeout(timer);const controller=active;active=null;controller?.abort();};
    const resume=()=>{if(visible())void check(true);else suspend();};
    void check();
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    window.addEventListener('offline',suspend);
    window.addEventListener('pagehide',suspend);
    window.addEventListener('pageshow',resume);
    window.addEventListener('focus',resume);
    return()=>{
      stopped=true;suspend();
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('online',resume);
      window.removeEventListener('offline',suspend);
      window.removeEventListener('pagehide',suspend);
      window.removeEventListener('pageshow',resume);
      window.removeEventListener('focus',resume);
    };
  },[enabled]);
  return {status:enabled?status:'disabled'} as const;
}

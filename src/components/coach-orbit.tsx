'use client';

import {useId, useState} from 'react';
import {Pause, Play} from 'lucide-react';
import styles from './coach-orbit.module.css';

const pauseKey='yksim-coach-orbit-paused';

// Project a circular orbit into the tilted plane of the rings. Counter-rotation
// keeps each small moon round as it passes in front of the planet.
function Satellite({radius, slow=false}:{radius:number; slow?:boolean}){
  return <g data-orbit-moon="" className={slow?styles.slow:styles.fast}>
    <g className={styles.revolve}>
      <g transform={'scale('+radius+')'} stroke="currentColor" strokeLinecap="round">
        <path d="M.866 -.5 A1 1 0 0 1 1 0" strokeWidth=".009" opacity=".35"/>
        <path d="M.966 -.259 A1 1 0 0 1 1 0" strokeWidth=".016" opacity=".76"/>
      </g>
      <g transform={'translate('+radius+' 0)'}>
        <g className={styles.stabilize}>
          <g transform="scale(1 3.7)">
            <circle r="17" fill="currentColor" opacity=".09"/>
            <circle r="9" fill="currentColor" opacity=".28"/>
            <circle r="5.5" fill="currentColor"/>
            <circle r="3" fill="white"/>
          </g>
        </g>
      </g>
    </g>
  </g>;
}

function Rings(){
  const id=useId();
  const beam='url(#'+id+'-beam)';
  return <svg className={styles.rings} viewBox="-250 -250 500 500" fill="none">
    <defs>
      <linearGradient id={id+'-beam'} x1="0" x2="1" y1="0" y2="0">
        <stop stopColor="var(--ring-1)"/>
        <stop offset=".18" stopColor="color-mix(in srgb,var(--orbit-light) 55%,white)"/>
        <stop offset=".42" stopColor="var(--ring-1)"/>
        <stop offset=".65" stopColor="var(--ring-2)"/>
        <stop offset=".86" stopColor="color-mix(in srgb,var(--orbit-accent) 55%,white)"/>
        <stop offset="1" stopColor="var(--ring-2)"/>
      </linearGradient>
      <clipPath id={id+'-visible'}>
        <path clipRule="evenodd" d="M-250-250H250V250H-250Z M-105 0A105 105 0 0 1 105 0Z"/>
      </clipPath>
    </defs>
    <g transform="rotate(-23)" clipPath={'url(#'+id+'-visible)'}>
      <g transform="scale(1 .27)" stroke={beam}>
        <circle r="134" strokeWidth="2" opacity=".54"/>
        <circle r="155" strokeWidth="25" opacity=".13"/>
        <circle r="145" strokeWidth="6" opacity=".72"/>
        <circle r="155" strokeWidth="3" opacity=".5"/>
        <circle r="162" strokeWidth="6" opacity=".88"/>
        <circle r="174" strokeWidth="1.8" opacity=".68"/>
        <circle r="194" strokeWidth="2.2" opacity=".53"/>
        <circle r="214" strokeWidth="2" strokeDasharray="2 8" opacity=".6"/>
        <circle r="229" strokeWidth="1.4" opacity=".41"/>
      </g>
      <g transform="scale(1 .27)">
        <Satellite radius={194}/>
        <Satellite radius={229} slow/>
      </g>
    </g>
  </svg>;
}

export function CoachOrbit(){
  const [paused,setPaused]=useState(()=>{
    try{return localStorage.getItem(pauseKey)==='1';}catch{return false;}
  });
  const label=paused?'Animasyonu oynat':'Animasyonu duraklat';
  return <>
    <div data-coach-orbit="" className={styles.sky} aria-hidden="true" data-paused={paused}>
      <div className={styles.stars}/>
      <div className={styles.system}>
        <div className={styles.glow}/>
        <svg className={styles.dial} viewBox="-250 -250 500 500" fill="none" stroke="currentColor">
          <circle r="125" opacity=".26"/>
          <circle r="133" strokeWidth="5" strokeDasharray="1 7" opacity=".52"/>
          <circle r="147" pathLength="360" strokeDasharray="43 8 9 131 26 143" strokeWidth="2" opacity=".6"/>
          <circle r="156" pathLength="360" strokeDasharray="85 37 32 206" opacity=".38"/>
        </svg>
        <div data-orbit-planet="" className={styles.planet}/>
        <Rings/>
      </div>
    </div>
    <button type="button" className={styles.motion} aria-label={label} title={label} onClick={()=>{
      setPaused(!paused);
      try{localStorage.setItem(pauseKey,paused?'0':'1');}catch{ /* Pause still works for this view. */ }
    }}>
      {paused?<Play size={15} fill="currentColor"/>:<Pause size={15} fill="currentColor"/>}
    </button>
  </>;
}

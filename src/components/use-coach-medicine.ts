'use client';

import {useEffect, useMemo, useState} from 'react';
import type {CoachSignal} from '@/lib/coach-evidence';
import {coachMedicine, medicineCoachScope} from '@/lib/coach-medicine';
import type {AppState} from '@/lib/domain/types';
import type {MedicineCatalog} from '@/lib/medicine';
import {useMedicine} from './medicine/provider';

export function useCoachMedicine(state:AppState):CoachSignal[] {
  const {state:medicine,loading,busy,error} = useMedicine();
  const [catalog,setCatalog] = useState<MedicineCatalog|null>(null);
  const scope = useMemo(()=>loading || busy || error ? null : medicineCoachScope(state,medicine),
    [state,medicine,loading,busy,error]);
  useEffect(()=>{
    if (!scope || catalog) return;
    let active = true;
    void import('./medicine/catalog').then(({medicineCatalog})=>{
      if (active) setCatalog(medicineCatalog);
    }).catch(()=>{
      // An unavailable curriculum should leave the rest of the coach usable.
      if (active) setCatalog(null);
    });
    return ()=>{ active = false; };
  },[scope,catalog]);
  return useMemo(()=>coachMedicine(scope,catalog),[scope,catalog]);
}

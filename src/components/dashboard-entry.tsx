'use client';

import dynamic from 'next/dynamic';
import type { AppState } from '@/lib/domain/types';

const Dashboard = dynamic(() => import('./dashboard').then(module => module.Dashboard), {
  // The development server can preload an obsolete chunk for this client-only shell.
  // Keep the production preload while the private state streams from the server.
  ssr: process.env.NODE_ENV !== 'development',
  loading: () => <main className="login-page"><p className="loading" role="status">Çalışma alanı yükleniyor…</p></main>,
});

export function DashboardEntry({initialState,familyEnabled}: {familyEnabled?:boolean;initialState?: Promise<AppState | null>}) {
  return <Dashboard initialState={initialState} familyEnabled={familyEnabled} />;
}

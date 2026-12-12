type TaskOutbox = {
  create(owner: string, input: {title: string; date: string; details?: Record<string, unknown>}): Promise<string>;
  complete(owner: string, id: string, expectedRevision?: unknown): Promise<void>;
  view(owner: string): {pending: number; failed: unknown[]};
  start(): () => void;
};

declare global {
  interface Window { yksimOfflineTasks?: TaskOutbox }
}

let loading: Promise<TaskOutbox> | undefined;

// The dashboard and the cached HTML use the same script, including when
// connectivity disappears before the browser first visits the offline page.
export function loadOfflineTaskEngine(): Promise<TaskOutbox> {
  if (window.yksimOfflineTasks) return Promise.resolve(window.yksimOfflineTasks);
  if (loading) return loading;
  loading = new Promise<TaskOutbox>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/offline-tasks.js';
    const failed = () => {script.remove(); reject(new Error('Çevrimdışı görevler hazırlanamadı. Uygulamayı internet varken bir kez aç.'));};
    script.onerror = failed;
    script.onload = () => window.yksimOfflineTasks ? resolve(window.yksimOfflineTasks) : failed();
    document.head.append(script);
  }).finally(() => {loading = undefined;});
  return loading;
}

export function offlineJobKeys(owner: string) {
  const prefix = 'yksim-offline-task-v1:' + owner + ':';
  return Array.from({length: localStorage.length}, (_, i) => localStorage.key(i))
    .filter((key): key is string => Boolean(key?.startsWith(prefix)));
}

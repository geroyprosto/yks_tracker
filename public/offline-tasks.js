// Loaded by both the cached document and the signed-in dashboard.
(() => {
  if (window.yksimOfflineTasks) return;
  const copyKey = 'yksim-offline-study-v1';
  const prefix = 'yksim-offline-task-v1:';
  const changed = 'yksim-offline-tasks-changed';
  const synced = 'yksim-offline-tasks-synced';
  const running = new Map();
  const announce = (name, owner) => window.dispatchEvent(new CustomEvent(name, {detail:{owner}}));
  const key = job => prefix + job.owner + ':' + job.slot;

  function markerValue() {
    return document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith('yksim-offline-owner='))?.split('=')[1];
  }
  function snapshot(owner) {
    const marker = markerValue();
    if (!marker || marker.startsWith('pending.') || (owner && marker !== owner)) return null;
    const value = JSON.parse(localStorage.getItem(copyKey));
    return value?.version === 1 && value.owner === marker && Array.isArray(value.tasks) ? value : null;
  }
  function writable(owner) {
    const copy = snapshot(owner);
    if (!owner || !copy || copy.tasksEnabled !== true) throw new Error('Görev yazmak için bu cihazın çevrimdışı kopyasını hesabınla güncelle.');
    return copy;
  }
  function keys() {
    return Array.from({length:localStorage.length}, (_, i) => localStorage.key(i)).filter(name => name?.startsWith(prefix));
  }
  function validDay(date) {
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0,10) === date;
  }
  function decodeJob(raw, owner, slot) {
    if (raw === null) return null;
    let job;
    try { job = JSON.parse(raw); } catch { /* Keep the original entry until explicitly dismissed. */ }
    if (job?.owner === owner && job.slot === slot && Number.isFinite(job.time) &&
        typeof job.requestId === 'string' && job.requestId && typeof job.title === 'string' &&
        ((job.type === 'create' && validDay(job.date) && !job.dependsOn) ||
         (job.type === 'complete' && typeof job.id === 'string' &&
           (job.dependsOn ? job.dependsOn === job.id : Number.isSafeInteger(job.revision) && job.revision > 0)))) return job;
    // One damaged entry must never hide or stall unrelated tasks. Its contents
    // may belong to another account, so neither display nor transmit them.
    return {owner, slot, time:0, type:'invalid', requestId:'invalid:' + slot, title:'Okunamayan görev işlemi',
      error:{message:'Bu cihazdaki işlem bozuk veya eksik. Diğer görevlerin eşitlenmeye devam eder.'}};
  }
  function jobs(owner) {
    const mine = prefix + owner + ':';
    const list = keys().filter(name => name.startsWith(mine))
      .map(name => decodeJob(localStorage.getItem(name), owner, name.slice(mine.length))).filter(Boolean);
    const parents = new Set(list.filter(job => job.type === 'create').map(job => job.slot));
    for (const job of list) {
      if (job.dependsOn && !parents.has(job.dependsOn)) {
        job.error = {message:'Bu işlem için gereken görev cihazda bulunamadı.'};
      }
    }
    return list.sort((a,b) => a.time - b.time || a.slot.localeCompare(b.slot));
  }
  function read(job) { return decodeJob(localStorage.getItem(key(job)), job.owner, job.slot); }
  function put(job) {
    try { localStorage.setItem(key(job), JSON.stringify(job)); }
    catch { throw new Error('Görev bu cihaza kaydedilemedi. Tarayıcıdaki boş alanı ve site verisi izinlerini kontrol et.'); }
  }
  let database;
  async function storageTransaction(action) {
    // Older mobile browsers also serialize read/write transactions across same-origin tabs.
    if (!window.indexedDB) throw new Error('Bu tarayıcı çevrimdışı görev kaydını desteklemiyor.');
    if (!database) {
      database = new Promise((resolve, reject) => {
        const open = window.indexedDB.open('yksim-offline-task-lock', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('lock');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          db.onversionchange = () => {db.close(); database = undefined;};
          resolve(db);
        };
      }).catch(error => {database = undefined; throw error;});
    }
    const db = await database;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('lock','readwrite');
      let value;
      transaction.objectStore('lock').get(copyKey).onsuccess = () => {
        try { value = action(); } catch (error) {reject(error); transaction.abort();}
      };
      transaction.oncomplete = () => resolve(value);
      transaction.onabort = () => reject(transaction.error);
    });
  }
  function locked(name, action) {
    const run = async () => action();
    if (navigator.locks) return navigator.locks.request(name, run);
    // Network requests can overlap on these browsers. The frozen request UUID
    // makes them idempotent; every local mutation still runs in one transaction.
    return name === copyKey ? storageTransaction(action) : run();
  }
  function view(owner, tasks) {
    try {
      const copy = snapshot(owner);
      if (!owner || !copy) return {tasks:[], pending:0, failed:[]};
      const result = [...(tasks || copy.tasks)], failed = [], list = jobs(owner);
      for (const job of list.filter(item => item.type === 'create')) {
        const steps = Array.isArray(job.details?.steps) ? job.details.steps : [];
        const progress = steps.length ? steps.filter(step => step?.completed === true).length / steps.length : 0;
        result.push({id:job.slot, title:job.title, date:job.date, subject:job.details?.subject || '',
          revision:0, progress:job.completed ? 1 : progress, queued:true});
      }
      for (const job of list) {
        if (job.error) failed.push({requestId:job.requestId, taskId:job.id || job.slot, title:job.title,
          message:job.error.message, retryableConflict:Boolean(job.error.current && job.type === 'complete')});
        else if (job.type === 'complete') {
          const index = result.findIndex(task => task.id === job.id);
          if (index >= 0) result[index] = {...result[index], progress:1, queued:true};
        }
      }
      return {tasks:result, pending:list.length - failed.length, failed};
    } catch { return {tasks:[], pending:0, failed:[]}; }
  }

  async function create(owner, {title, date, details}) {
    title = typeof title === 'string' ? title.trim() : '';
    if (!title || title.length > 240) throw new Error('1–240 karakterlik bir görev adı yaz.');
    if (!validDay(date)) throw new Error('Geçerli bir plan tarihi seç.');
    return locked(copyKey, () => {
      writable(owner);
      const slot = crypto.randomUUID();
      put({owner, slot, requestId:slot, time:Date.now(), type:'create', title, date, ...(details ? {details} : {})});
      announce(changed, owner);
      return slot;
    });
  }
  async function complete(owner, id, expectedRevision) {
    return locked(copyKey, () => {
      const copy = writable(owner), list = jobs(owner);
      if (list.some(job => job.type === 'complete' && job.id === id && !job.error)) return;
      if (list.some(job => job.error && (job.id === id || job.slot === id))) throw new Error('Önce bu görevin eşitleme uyarısını çöz.');
      const parent = list.find(job => job.type === 'create' && job.slot === id);
      const task = copy.tasks.find(row => row.id === id);
      const revision = expectedRevision ?? task?.revision;
      if (!parent && (!task || !Number.isSafeInteger(revision) || revision < 1)) throw new Error('Bu görev için güncel bir çevrimdışı kopya gerekiyor.');
      // Another tab can install a newer copy after this tab rendered its button.
      // Never silently complete steps that were not visible when it was clicked.
      if (!parent && revision < task.revision) throw new Error('Görev başka bir sekmede değişti. Güncel hâlini kontrol edip yeniden dene.');
      if (parent?.completed || (task?.progress === 1 && revision === task.revision)) return;
      if (parent && !parent.attempted) {
        put({...parent, completed:true});
      } else {
        const slot = crypto.randomUUID();
        put({owner, slot, requestId:slot, time:Date.now(), type:'complete', id,
          title:parent?.title ?? task.title, ...(parent ? {dependsOn:parent.slot} : {revision})});
      }
      announce(changed, owner);
    });
  }

  function writeTask(copy, task) {
    const index = copy.tasks.findIndex(row => row.id === task.id);
    if (index < 0) copy.tasks.push(task);
    else if (copy.tasks[index].revision <= task.revision) copy.tasks[index] = task;
    localStorage.setItem(copyKey, JSON.stringify(copy));
  }
  function validTask(task) {
    return Boolean(task && typeof task.id === 'string' && task.id && Number.isSafeInteger(task.revision) && task.revision > 0 &&
      typeof task.title === 'string' && validDay(task.date) && (task.subject === null || typeof task.subject === 'string') &&
      Number.isFinite(task.progress) && task.progress >= 0 && task.progress <= 1);
  }
  function body(job) {
    const envelope = {owner:job.owner, request_id:job.requestId, type:job.type};
    return job.type === 'create' ? {...envelope, title:job.title, date:job.date,
      ...(job.details ? {details:job.details} : {}), ...(job.completed ? {completed:true} : {})}
      : {...envelope, id:job.id, expected_revision:job.revision};
  }
  function pauseForSignIn(job, savedAt) {
    const marker = markerValue(), current = JSON.parse(localStorage.getItem(copyKey));
    if (read(job)?.requestId === job.requestId && current?.owner === job.owner &&
        current.savedAt === savedAt && (!marker || marker === job.owner)) {
      if (marker) document.cookie = 'yksim-offline-owner=; Path=/; Max-Age=0; SameSite=Lax';
      if (!markerValue()) localStorage.removeItem(copyKey);
    }
    // Keep this job unchanged until its owner signs in and prepares a new copy.
    announce(copyKey, job.owner);
    announce(changed, job.owner);
  }
  async function drain(owner) {
    while (navigator.onLine !== false) {
      const work = await locked(copyKey, () => {
        const copy = snapshot(owner);
        if (!copy) return null;
        const next = jobs(owner).find(item => !item.error && !item.dependsOn);
        if (!next) return null;
        if (!next.attempted) {next.attempted = true; put(next);}
        return {job:next, savedAt:copy.savedAt};
      });
      if (!work) return;
      const {job, savedAt} = work;
      let response, result;
      try {
        response = await fetch('/api/offline-tasks', {method:'POST', credentials:'same-origin', cache:'no-store',
          headers:{'Content-Type':'application/json'}, body:JSON.stringify(body(job)), signal:AbortSignal.timeout(15000)});
        if (response.status >= 500 || [408,429].includes(response.status)) return;
        if (response.status !== 401) result = await response.json();
      } catch { return; }
      if (response.status === 401 || (response.status === 403 && result?.error?.code === 'ACCOUNT_CHANGED')) {
        await locked(copyKey, () => pauseForSignIn(job,savedAt));
        return;
      }
      if (response.ok && (result?.ok !== true || result.request_id !== job.requestId || !validTask(result.task) ||
          (job.type === 'complete' && (result.task.id !== job.id || result.task.progress !== 1)))) return;
      await locked(copyKey, () => {
        const copy = snapshot(owner), current = read(job);
        if (!copy || !current || current.requestId !== job.requestId || (current.error && !response.ok)) return;
        if (response.ok) {
          // Write the receipt into the visible copy before removing its intent. A crash
          // between writes replays the identical request and repairs any unfinished step.
          writeTask(copy, result.task);
          if (job.type === 'create') {
            for (const dependent of jobs(owner).filter(item => item.dependsOn === job.slot)) {
              delete dependent.dependsOn;
              put({...dependent, id:result.task.id, revision:result.task.revision});
            }
          }
          localStorage.removeItem(key(job));
          announce(synced, owner);
        } else {
          const latest = result?.error?.current;
          const conflict = response.status === 409 && job.type === 'complete' && validTask(latest) && latest.id === job.id;
          if (conflict) writeTask(copy, latest);
          put({...current, error:{message:result?.error?.message || 'Görev eşitlenemedi. Kaydı kontrol et.',
            ...(conflict ? {current:latest} : {})}});
        }
        announce(changed, owner);
      });
    }
  }
  function sync(owner) {
    try { owner = snapshot(owner)?.owner; } catch { return Promise.resolve(); }
    if (!owner || navigator.onLine === false) return Promise.resolve();
    if (running.has(owner)) return running.get(owner);
    const pass = locked(prefix + owner, () => drain(owner)).finally(() => running.delete(owner));
    running.set(owner, pass);
    return pass;
  }
  async function reapply(owner, requestId) {
    return locked(copyKey, () => {
      writable(owner);
      const job = jobs(owner).find(item => item.requestId === requestId);
      if (job?.type !== 'complete' || !job.error?.current) throw new Error('Bu işlem yeniden uygulanamıyor.');
      const revision = job.error.current.revision;
      delete job.error;
      put({...job, requestId:crypto.randomUUID(), revision, attempted:false});
      announce(changed, owner);
    });
  }
  async function dismiss(owner, requestId) {
    return locked(copyKey, () => {
      if (!snapshot(owner)) return;
      const list = jobs(owner), job = list.find(item => item.requestId === requestId);
      if (!job?.error) return;
      for (const child of list.filter(item => item.dependsOn === job.slot)) localStorage.removeItem(key(child));
      localStorage.removeItem(key(job));
      announce(changed, owner);
    });
  }
  function discardAll(owner) {
    const mine = keys().filter(name => name.startsWith(prefix + owner + ':'));
    for (const name of mine) localStorage.removeItem(name);
    if (mine.length) announce(changed, owner);
    return mine.length;
  }

  let users = 0, timer, delay = 1000;
  function schedule(wait = 0) {
    clearTimeout(timer);
    if (!users || navigator.onLine === false || document.visibilityState === 'hidden') return;
    timer = setTimeout(async () => {
      try {
        const owner = snapshot()?.owner;
        if (!owner || !jobs(owner).some(job => !job.error && !job.dependsOn)) return;
        await sync(owner);
        if (snapshot(owner) && jobs(owner).some(job => !job.error && !job.dependsOn)) {
          schedule(delay);
          delay = Math.min(60000, delay * 2);
        } else delay = 1000;
      } catch { /* Device storage may be unavailable. Keep durable records for the next foreground visit. */ }
    }, wait);
  }
  const wake = () => schedule();
  const reconnect = () => {
    // A mobile browser may deliver connectivity events before the tab becomes visible.
    if (document.visibilityState === 'hidden') void sync().catch(() => {});
    else wake();
  };
  const storage = event => {
    if (event.key === null || event.key === copyKey || event.key?.startsWith(prefix)) {
      announce(changed);
    }
  };
  function start() {
    if (++users === 1) {
      for (const event of ['offline','focus','pageshow',changed]) window.addEventListener(event,wake);
      window.addEventListener('online',reconnect);
      document.addEventListener('visibilitychange',wake);
      window.addEventListener('storage',storage);
      schedule();
    }
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      if (--users) return;
      clearTimeout(timer);
      for (const event of ['offline','focus','pageshow',changed]) window.removeEventListener(event,wake);
      window.removeEventListener('online',reconnect);
      window.removeEventListener('storage',storage);
      document.removeEventListener('visibilitychange',wake);
    };
  }
  window.yksimOfflineTasks = {create, complete, view, sync, reapply, dismiss, discardAll, start};
})();

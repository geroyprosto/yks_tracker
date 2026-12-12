'use client';
import {useEffect, useState, useSyncExternalStore} from 'react';
import {offlineShellReady, offlineStudyKey, offlineStudySavedAt, pausedOfflineTaskCount, removeOfflineStudy} from '@/lib/offline-study';
import {Card} from './primitives';

function subscribe(change: () => void) {
  window.addEventListener('storage', change);
  window.addEventListener(offlineStudyKey, change);
  window.addEventListener('focus', change);
  window.addEventListener('pageshow', change);
  return () => {
    window.removeEventListener('storage', change);
    window.removeEventListener(offlineStudyKey, change);
    window.removeEventListener('focus', change);
    window.removeEventListener('pageshow', change);
  };
}

function useOfflineCopy(owner: string | null) {
  return useSyncExternalStore(subscribe, () => offlineStudySavedAt(owner), () => null);
}

export function OfflineSummaryLink({owner}: {owner: string | null}) {
  return useOfflineCopy(owner) ? <a className="button secondary" href="/offline.html">Çevrimdışı özeti aç</a> : null;
}

type Props = {owner: string | null; enable: () => Promise<void>};

export function OfflineRecoveryNotice({owner, enable}: Props) {
  const count = useSyncExternalStore(subscribe, () => pausedOfflineTaskCount(owner), () => 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!count) return null;

  const resume = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await enable(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Çevrimdışı erişim açılamadı.'); }
    finally { setBusy(false); }
  };

  return <div className="notice" style={{flexWrap:'wrap'}}>
    <span role="status">Bu cihazda hesabına ait {count} görev işlemi bekliyor. Eşitlemek için çevrimdışı erişimi yeniden aç.</span>
    <button className="button secondary" type="button" disabled={busy} onClick={resume}>
      {busy ? 'Hazırlanıyor…' : 'Erişimi aç ve eşitle'}
    </button>
    {error && <span className="error-text" role="alert">{error}</span>}
  </div>;
}
export function OfflineStudySettings({owner, enable}: Props) {
  const savedAt = useOfflineCopy(owner);
  const hasCopy = Boolean(savedAt);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let canceled = false;
    const check = async () => {
      const available = hasCopy && await offlineShellReady();
      if (!canceled) setReady(available);
    };
    void check();
    navigator.serviceWorker?.addEventListener('controllerchange', check);
    return () => {canceled = true; navigator.serviceWorker?.removeEventListener('controllerchange', check);};
  }, [hasCopy]);

  const change = async () => {
    if (!owner || busy) return;
    setBusy(true);
    setNotice('');
    try {
      if (hasCopy) {
        const removed = await removeOfflineStudy(owner, () => window.confirm('Henüz eşitlenmemiş görev değişikliklerin de bu cihazdan silinecek. Kopyayı silmek istiyor musun?'));
        if (!removed) {setNotice('Çevrimdışı kopya silinmedi.'); return;}
        setNotice('Çevrimdışı kopya bu cihazdan silindi.');
      } else {
        await enable();
        setReady(true);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Çevrimdışı erişim hazırlanamadı.');
    } finally { setBusy(false); }
  };

  return <Card title="Çevrimdışı erişim">
    <p className="soft-copy">İnternetsizken görev ekleyebilir, görevlerini tamamlayabilir, YKS konu ilerlemeni ve deneme netlerini görebilirsin. Bağlantı geldiğinde açık uygulama görevlerini eşitler. Cihazdaki kayıtlara bu tarayıcıdan erişilir.</p>
    <p className="footnote" role="status">{notice || (busy ? 'Çevrimdışı erişim ayarlanıyor…' : savedAt
      ? (ready ? 'Çevrimdışı kullanıma hazır.' : 'Özet kaydedildi. Çevrimdışı sayfa hazırlanıyor.') + ' Son güncelleme ' + new Date(savedAt).toLocaleString('tr-TR', {dateStyle: 'medium', timeStyle: 'short'}) + '.'
      : owner ? 'İlk kopyayı internet bağlantın varken hazırla.' : 'Etkinleştirmek için öğrenci hesabınla giriş yap.')}</p>
    <button className="button secondary" type="button" disabled={busy || !owner} onClick={change}>
      {hasCopy ? 'Çevrimdışı kopyayı sil' : 'Bu cihazda etkinleştir'}
    </button>
  </Card>;
}

import Link from 'next/link';

export default function AboutPage() {
  return <main className="public-info">
    <Link href="/" className="text-button">← YKSim’e dön</Link>
    <p className="eyebrow">YKSim</p>
    <h1>YKS, lise ve üniversite için kişisel çalışma alanı</h1>
    <p>YKSim’de günlük çalışma süreni, görevlerini ve sınav sonuçlarını takip edebilirsin. Okul derslerin ve YKS çalışmaların ayrı izlenir. Onaylı öğrenci hesabını bir öğretmene bağlamadan da kullanabilirsin.</p>
    <section><h2>Koçum</h2><p>Bugün ne kadar vaktin olduğunu, temponu ve önceliğini seç. YKSim, görevlerinden ve çalışma geçmişinden yola çıkarak nereden başlayabileceğini ve nedenini gösterir. Haftalık özetini inceleyebilir, yoğun günlerdeki görevlerini daha uygun bir güne taşıyabilirsin.</p>
      <Link href="/?page=coach" className="text-button">Koçum’u aç →</Link></section>
    <p>Google Takvim bağlantısı isteğe bağlıdır. Bağladığında seçtiğin takvimlerin bugüne ait etkinlikleri yalnızca sana gösterilir. YKSim takviminde etkinlik oluşturmaz veya değiştirmez.</p>
    <nav aria-label="Bilgi bağlantıları"><Link href="/privacy">Gizlilik ve veri paylaşımı</Link><Link href="/terms">Kullanım koşulları</Link><Link href="/">Uygulamaya git</Link></nav>
  </main>;
}

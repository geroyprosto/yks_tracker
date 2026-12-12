# Ürün ve güncel sınırlar

YKSim günlük çalışma planı ve gerçek çalışma kayıtlarını izler. YKS hazırlığı yanında lise ve üniversite profilleri, okul sonuçları ve isteğe bağlı Kırklareli Tıp çalışma alanı bulunur. Kullanıcıya ait kayıtlarla örnek/demo verileri ayrı tutulur.

## Hesaplar ve ana akış

Hesap rolü `student`, `teacher` veya `admin`; erişim durumu ayrıca saklanır. Eğitim profili rol değildir. Onaylı öğrenci `/` içindeki çalışma panelini kullanır. Onay bekleyen öğrenci `/personalize` üzerinden yalnız izinli kurulum taslağıyla çalışır. Diğer hesaplar `/classroom` alanına yönlendirilir.

Öğretmen alanı mevcut kaynakta geçici olarak duraklatılmıştır: öğrenci ilerlemesi, sınıf bildirimleri ve ilgili sınıf işlemleri paylaşılmaz. Yönetici için başvuru değerlendirme, askıya alma, hesap silme ve öğrenci çıkarma; öğrenci için sınıftan ayrılma istisnaları korunur. Ayrıntı: [mimari](ARCHITECTURE.md).

Öğrenci panelindeki Bugün, Koçum, Görevlerim, Konularım, Sınav Sonuçları, Çalışma İstatistikleri, Arkadaşlar, Günlüğüm, Analiz ve Ayarlar çoğunlukla aynı `/` sayfasındaki görünümlerdir. Her menü öğesi ayrı bir URL değildir.

## Kişisel çalışma koçu

**Bugün → Koçum** ya da `/?page=coach` onaylı öğrencinin kendi kayıtlarına göre açılır. Günlük öneriler, hızlı yanıtlar ve haftalık özet tarayıcıda hesaplanır. Bunları açmak AI kotası kullanmaz.

- **Bugünkü planım** son 28 günde en az üç uygun oturum varsa ortanca süreyi beş dakikaya yuvarlar. Normal tempo 10–50 dakika aralığındadır. Yeterli kayıt yoksa 30 dakika seçilir. Hafif ve yoğun tempoların üst sınırları 15 ve 50 dakikadır. Öğrenci mevcut andan itibaren 1–360 net dakika seçebilir. Bu seçimin ardından eklenen süre düşülür. Belirtilmezse günlük hedeften kalan ilk 60 dakikaya kadar öneri gösterilir.
- Ders seçimi ve süre bugün için bu sayfada kalır. Yalnızca öğrenci isterse tempo ve öncelik doğrulanmış hesap anahtarıyla tarayıcıda saklanır. **Tercihleri sıfırla** seçimi siler. Dinlenme gününde çalışma önerilmez. Açık veya duraklatılmış sayaca dönülebilir.
- **Önceliklerin** son 90 günün karşılaştırılabilir deneme bölümlerini, etkin dönemin okul sonuçlarını ve işaretli konuları kullanır. Kırklareli Tıp alanı açıksa etkin akademik yılın seçili konuları da değerlendirilir. Özel notlar, günlük metinleri ve takvim etkinlikleri hızlı yanıtlara katılmaz. Hedef sıralaması başarı tahmini olarak yorumlanmaz.
- **7 günlük plan** açık işin tahmini süresini ve günlük hedefi gösterir. Görev taşımaları tek tek onaylanır ve kaydın sürümü kontrol edilir. Yeni çalışma önerileri yalnızca uygun boşluklara yerleştirilir. Kaydetmeden önce gün, süre ve adımlar düzenlenebilir.
- **Haftalık özet** son 7 günü önceki 7 günle karşılaştırır. Dinlenme, kayıt eksikliği ve açıkça işaretli sıfır günleri ayrıdır. Bugün bitmeden hedef değerlendirmesine katılmaz.
- **Koça sor** desteklenen çalışma sorularını yerel kurallarla yanıtlar. Serbest metin kaydedilmez. Daha ayrıntılı değerlendirme için Analiz ekranı seçili hazır soruyla açılır. Öğrenci ayrıca rapor oluşturursa mevcut erişim, bütçe, günlük paylaşımı ve ödev kuralları çalışır. Rapor üretimi sırasında plana görev eklenebilir.

## Planlama ve arama

- Üst çubuktaki **Ara** düğmesi veya Ctrl+K (Mac’te ⌘K) ile açık modüllerdeki sayfaları, görevleri ve YKS konularını ara. Türkçe harflerin düz klavye karşılıkları ve farklı kelime sıraları desteklenir. Ok tuşları seçim yapar, Enter açar, Escape kapatır. Görev kendi gününde, konu tek başına açılır. **Filtreleri temizle** tüm konulara döner. Arama tarayıcıda çalışır ve günlük ya da özel notları taramaz.
- **Görevlerim** içinde gün seçerek o güne geç. Haftalık şeritte çubuklar planlanan dakikaları haftanın en yoğun gününe göre gösterir. Sayılar tamamlanan ve toplam görevlerdir. Devreden bir görev yalnız ilk plan gününde sayılır. Günlük hedef kıyaslaması en güncel plan sürümünü, yoksa profilin o gün için belirlediği süreyi kullanır.
- Yeni görevde **Alt adımlar, zorluk ve notlar** bölümünü isteğe bağlı aç. **Görev günü** ile açık bir görevi bugüne veya ileri bir tarihe al. Görev kimliği, ilerleme ve alt adımlar korunur. Geçmiş bir günü görüntülerken yeni görev bugüne önerilir. Kaydetmeden önce tarihi değiştirebilirsin.
- **Konularım** içinde yer imi ile konuları tekrar listene ekle. **Tekrar listem** sınav, ders araması ve düzey filtresiyle birlikte çalışır. **Tekrar planla** seçili konuya bağlı bir görev taslağı açar. Görev ancak kaydettiğinde oluşur. Konu düzeyi ve tekrar işareti değişmez. Üst konu seçimi aynı sınav ve dersle sınırlıdır. Bir konu kendisine veya alt konularına bağlanamaz.
- **Sınav Sonuçları** içindeki aylık grafikten **Tüm analiz** görünümüne geçerken ay, sınav türü ve branş korunur. Tek deneme görünümünde son sonuç, aynı ölçekli önceki bir denemeyle karşılaştırılabilir. Branş grafikleri ders, soru sayısı ve yanlışın etkisine göre ayrılır. Eksik ders sonucu çizgiyle gösterilir ve fark hesaplanmaz.

## Çalışma önerileri ve deneme incelemesi

- **Bugün → Sıradaki öneri** bölümünde ayırabileceğin süreyi seç. Önce devreden ve süresi dolmak üzere olan görevler, sonra öncelik ve kalan süre dikkate alınır. **Başka görev** plan sırasını değiştirmez. Seçilen göreve bağlı geri sayım ancak başlat düğmesine bastığında açılır.
- **Konularım → Tekrar takvimi** yedi günlük önerileri ve açık tekrar görevlerini ayrı gösterir. Konu geçmişi, işaretler ve tamamlanan tekrarlar kullanılır. Tarihler öneridir. Dinlenme günleri ve kalan plan kapasitesi dikkate alınır. Varsayılan öneri 20 dakikadır. Gün ve süre kaydetmeden önce değiştirilebilir. Açık bir tekrarı **Görevi aç** ile kendi plan gününde görüntüleyebilirsin.
- **Sınav Sonuçları → Yanlış ve boşlar** kaydedilmiş doğru, yanlış ve boş sayılarını karşılaştırır. Ders için uygun bir önceki deneme varsa değişim gösterilir. Yalnızca net girilen derslerden soru sayısı tahmin edilmez. Seçtiğin konu Konularım’da açılır. Deneme notunu değiştirmek için notu ayrıca kaydetmen gerekir.

## Yönetici kullanım raporu

Onaylı yöneticiler **Yönetim paneli → Kullanım** bölümünden son 7, 30 veya 90 günü inceleyebilir. Raporda yalnızca halen onaylı öğrenci hesapları bulunur. Site sahibinin öğrenci hesabı varsayılan olarak hariçtir. Kişi listesi ve özel kayıt içerikleri istatistiklere gönderilmez.

- Günler İstanbul saatine göre ayrılır ve içinde bulunulan gün dahildir. İşlem günleri onaylı uygulama komutlarının kayıt tarihleriyle hesaplanır. Sınıf bildirimleri, otomatik taslaklar, sayfa görüntüleme, oturum yenileme ve eklenti yazımları hariçtir.
- Geri dönüş oranı, hemen önceki eşit uzunluktaki dönemde aktif olanlardan bu dönemde de aktif olanların payıdır. Önceki dönemde kimse aktif değilse oran hesaplanmaz. Kullanım sıklığı seçilen dönem içindeki farklı günlere dayanır. Bu göstergeler, öğrencinin neden ayrıldığını veya bir sayfada ne kadar kaldığını belirlemez.
- Çalışma süresi biten sayaçların molasız aralıklarından ve elle girilen sürelerin çalışma tarihinden hesaplanır. Eklentiden kaydedilen süre de çalışma toplamına dahildir. Günlük CSV tarih, aktif öğrenci ve işlem sayıları ile sayaç ve elle kaydedilen saniyeleri içerir.
- Rapor yalnızca açıldığında veya yenilendiğinde hesaplanır. Ek bir izleme kaydı oluşturulmaz. Hem API hem de veritabanı yönetici yetkisini denetler.

## Temel çalışma kuralları

- Görev, çalışma oturumu ve konu öğrenme düzeyi farklı kayıtlardır. Sayaç bitmesi görevi veya konuyu kendiliğinden tamamlamaz.
- Gün içi sıralama için görev tutamacını sürükle veya yukarı ve aşağı düğmelerini kullan. Yüksek öncelikli açık görevler plandan sonra iki gün daha görünür. Diğer açık görevler plan gününün sonunda sona erer. Tamamlananlar arşivde kalır. Süresi dolmuş bir görevde tamamlamayı geri alırsan **Bugüne taşı ve yeniden aç** düğmesiyle onay vermen gerekir. Tek alt adımı açarsan diğer adımların işaretleri korunur. Düzenleme sırasında yeni alt adım eklersen görevin yeniden açılacağı günü seçebilirsin.
- Görev ilerlemesi varsayılan olarak planlanan dakika × zorluk ağırlığı kullanır; kolay/orta/zor katsayıları 1 / 1,25 / 1,5'tir. Alt adımlar varsa tamamlanma oranı adımlardan hesaplanır.
- Günlük birleşik ilerlemede varsayılan pay %70 görev ve %30 süredir. Mevcut bileşenlerin ağırlıkları normalize edilir; eksik veri sıfır kabul edilmez. Süre hedefini aşmak tamamlanmayan görevlerin payını kapatmaz.
- Süre saniye, zaman damgası UTC olarak tutulur; gün sınırı ilgili saat dilimiyle hesaplanır. Yalnız tarih olan sınav günleri timestamp gibi kaydırılmaz.
- Sonlandırılmış sayaç oturumları, aralıkları ve kesinleşmiş manuel süreler değişmezdir. Eski belgelerdeki bitmiş süreyi azaltma talimatı güncel sözleşme değildir.
- YKS neti, okul puanı, yüzde ve tıp notu farklı ölçümlerdir. Okul puanı YKS netine dönüştürülmez. Boş alan eksik veridir; kaydedilmiş sıfır gerçek sonuçtur.
- Tekrarlanan ağ isteği aynı işlem kimliğiyle gönderilir. Çakışan sürüm kullanıcıya bildirilir; eski veriyle sessizce üzerine yazılmaz.

Hesaplamalar [progress.ts](../src/lib/progress.ts), [timing.ts](../src/lib/timing.ts), ilgili sonuç modülleri ve SQL sözleşmelerinde uygulanır; AI bu sayıların doğruluk kaynağı değildir.

## Modüller ve sınırları

| Modül | Kapsam ve sınır |
| --- | --- |
| Eğitim profili | YKS hedefi, eğitim düzeyi, dönem ve ders kimliklerini ayırır; tam resmî müfredat ürettiği iddia edilmez. [Ayrıntı](features/STUDENT_PERSONALIZATION.md). |
| Kırklareli Tıp | Sürümlü katalog, Dönem I–IV, KEG ve ayrı not kuralları. [Ayrıntı](features/KIRKLARELI_MEDICINE.md). |
| Arkadaşlar | Onaylı hesaplar arasında grup ve yarış; kişiler adlarının baş harfleriyle gösterilir. Sınıf yetkilerinden ayrı kurallar içerir. |
| Google Takvim | Seçilen takvimlerden bugünün etkinliklerini salt okunur getirir; çalışma süresine eklemez. [Kurulum](integrations/GOOGLE_CALENDAR.md). |
| Günlük ve AI | Günlük paylaşım tercihi ve manuel istekle analiz; sunucu anahtarı, hesap kotası ve uygulama bütçesi gerekir. Otomatik ücretli rapor üretimi kapalıdır. [Ayrıntı](integrations/AI_MCP.md). |
| MCP | OAuth ve sahip hesabıyla sınırlandırılmış okuma/yazma araçları; genel veritabanı erişimi değildir. [Ayrıntı](integrations/AI_MCP.md). |
| Eski PDF kayıtları | PDF yükleme/içe aktarma özelliği kaldırılmıştır; `exam-documents` bucket'ına tarayıcıdan yeni yükleme, üzerine yazma ve taşıma da kapalıdır. Mevcut izinli PDF dosyaları okunabilir ve silinebilir. |

## Kalıcılık ve kullanılabilirlik

Gerçek hesapların kalıcı kayıtları Supabase'dedir. Redis isteğe bağlı önbellek ve değişiklik sinyali sağlar. Yerel PGlite demo bulut hesaplarına bağlanmaz.

**Ayarlar → Genel ayarlar → Hesap** üzerinden cihazda çevrimdışı erişimi açabilirsin. Bağlantı kesilince görev oluşturma ve tamamlama işlemleri bu tarayıcıda sıraya alınır. Sunucu doğrulayana kadar bekliyor olarak gösterilir. Bozuk bir işlem diğer görevleri engellemez. Eşitleme için bağlantı ve açık uygulama gerekir. Oturum kapanmışsa aynı hesapla giriş yapıp **Erişimi aç ve eşitle** ile devam edebilirsin. Yerel kopyayı silmeden önce bekleyen değişikliklerini kontrol et.

Arka planda veya telefon kilitliyken alarmın tam zamanında çalışması garanti edilmez. Tema tercihi altı tema üzerinden yönetilir; renk kuralları [tasarım belgesindedir](reference/DESIGN.md).

İlk kapsam [orijinal talimatta](archive/USER_REQUIREMENTS.md) korunur. Eski aşama planları ve kabul kayıtları güncel özellik durumu olarak kullanılmaz. Güncel geliştirme veya canlı kabul açığını ilgili kod, test ve ortam üzerinde yeniden doğrula.

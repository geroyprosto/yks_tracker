# Kardeşler yarışı

## YKSİM Koç masaüstü

**Bugün** sayfasındaki tablo web ile aynı puanı okur. **Yönet** düğmesi tarayıcıda YKSİM → Ailem sayfasını açar. Masaüstünde tamamlanan oturumlar süre eşitlemesiyle puana katılır. Bu bilgisayar Kuromi'nin bilgisayar bağlantısını kullanmaz.

Masaüstü sunucusu `GET /api/sibling/desktop` için ayrı bir okuma yetkisi kullanır. Eşleşmiş bilgisayarın yerel `raceCredential` çıktısının SHA-256 özetini o cihazın `private.time_devices.race_read_hash` alanına tanımlayın. Yetkiyi geri almak için alanı NULL yapın. Ham anahtarlar kullanıcı arayüzüne, depoya veya günlüklere yazılmaz.

## Kuromi Akademi

Windows 2.2 sürümünü **Ailem → Cihazlar → Bilgisayar → EXE indir** ile alın. Önceki pencereyi kapatın ve yeni EXE’yi kardeşinizin bilgisayarında açın. **Ayarlar → Masaüstüne kur** ile kısayol oluşturabilirsiniz. İlk bağlantıda ana sayfada **Kardeşler yarışı → YKSİM’e bağla** görünür. Aile PIN’ini bu cihazda girin ya da oluşturun. YKSİM’de **Bilgisayar** satırından aldığınız kodu kullanın. Telefonda yeniden bağlantı gerekmez. Bağlanan cihaz, yarışın görünürlüğü için YKSİM’deki seçimi izler.

YKSİM sahibi **Ailem → Kuromi Akademi · Kardeşim** üzerinden telefon ve bilgisayarı ayrı ayrı bağlar. Her kod tek kullanımlıktır ve 10 dakika geçerlidir. Kuromi'de **Ayarlar → Aile ayarları → YKSİM’e bağla** yolunu izleyin. Cihazları ayrı ayrı iptal edebilirsiniz. Giriş bilgilerini veya aile PIN'ini diğer uygulamaya vermeyin.

- **Hedefler** bölümünde iki adı, günlük hedefleri, günlük bonusu, haftalık süre ve ödülü, görev kilidini ve yarışın görünürlüğünü ayarlayın. Ayarlar bugünden itibaren geçerlidir. Önceki günlerin hedefleri korunur.
- Puan, seçilen dönemin net sayaç süresinin o dönemdeki hedefler toplamına oranıdır. Yüzde 100 aşılabilir. Haftalar pazartesi başlar. Gün sınırı İstanbul saatidir. YKSİM elle girilen süreleri yarışa katmaz. Kuromi'de iki cihazın aynı saniyeleri bir kez sayılır. Yarış geçmişinde bugünü de içeren en fazla 62 gün gösterilir.
- Uygulamalar açıkken veriler yaklaşık 15 saniyede bir yenilenir. Kuromi, bağlantı kesilince süreleri ve görev işaretlerini cihazda saklar. Cihazı kaldırmadan önce eşitleyin. Yarış kapalıyken yeni Kuromi süreleri yarışa alınmaz.
- **Görevler** bölümünden 90 gün ileriye kadar görev gönderebilir, tamamlanmamış görevleri düzenleyebilir veya kaldırabilirsiniz. **Mesaj** bölümünden son notu veya 20 dakikalık çalışma davetini gönderin. Kuromi hazır yanıtlarla karşılık verir. Aile PIN'i, müzik, kişisel çalışmalar, mağaza ve cüzdan cihazda kalır.

## Sürüm yayımlama

Uygulamanın paket kimliğini ve Android imzasını koruyun. Windows sürümü mevcut WebView2 profiliyle çalışır. İmzalama bilgilerini, uygulama dosyalarını ve müzikleri bu depoya koymayın.

1. APK ve EXE'yi önceki sürüm üzerine kurarak deneyin. Sürüm numarasını uygulamayla birlikte artırın.
2. Test edilmiş dosyaları özel Supabase Storage alanında `akademi-releases/v{build}/Kuromi-Akademi.apk` veya aynı yoldaki `.exe` olarak saklayın. Önceki sürümü koruyun. İmzalı indirme ile dosya bütünlüğünü doğrulayın.
3. `src/lib/server/sibling.ts` içindeki ilgili platformun `releases` değerini değiştirin. Yayımdan sonra sahip ve bağlı cihazlar 5 dakika geçerli indirme bağlantısı alabilir. Kullanıcı yüklemeyi kendisi başlatır. Müzik paketi güncellemeden bağımsızdır.

## Erişim

Yönetim çağrısı `/api/sibling` üzerinden sahip oturumuyla yapılır. `/api/sibling/device` yalnızca izin verilen iki uygulama kökeninden gelen çerezsiz, cihaza özel kimlik bilgili istekleri kabul eder. Asıl erişim denetimi sahip doğrulaması veya cihaz anahtarına dayanır. Veritabanında yalnız kod ve anahtar özetleri tutulur. Özel tablolar istemciye kapalıdır. Sunucu, veritabanı işlevini servis rolüyle çağırır.

`pnpm test:all` içinde puanlama, erişim, kod tüketimi, eşzamanlı çalışma, hedefler, görevler ve cihaz iptali için testler yer alır.

## Android bağlantı kontrolü

2.2 ve sonraki Android sürümlerinde **Bağlantıyı sına** işlemi kimlik bilgisi veya yarış verisi döndürmeden erişimi kontrol eder. Bir bağlantı hatası olursa uygulama ikinci yolu dener. Supabase projesinde `kuromi-device` işlevi yalnız sabit YKSİM cihaz adresine istek iletir. Cihaz anahtarı ve eşleştirme kodu aynı sunucu işlevinde denetlenir. Başka bir adrese yönlendirme yapılamaz. İstek ve yanıt gövdelerini günlüklerde tutmayın. Yükleme öncesi iki bağlantı yolunu da doğrulayın.

Eşleşme yanıtı yolda kaybolursa aynı cihaz anahtarıyla boş bir eşitleme yapılarak sonraki denemede bağlantı geri alınır. İptal edilmiş cihazlar yeniden bağlanmak için yeni kod ister.

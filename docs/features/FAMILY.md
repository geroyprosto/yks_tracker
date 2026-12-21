# Ailem

Sahip hesabıyla [Ailem](https://yks-tracker-puce.vercel.app/?page=family) bölümünü aç. Her telefona aynı [Android APK](https://yks-tracker-puce.vercel.app/aile/YKSIM-Aile.apk) kurulur. Android 8 ve üzeri desteklenir.

1. Annem veya Babam satırında **Bağla**'yı seç. Kod tek kullanımlıktır ve 10 dakika geçerlidir.
2. Telefonda YKSİM Aile’yi aç. QR kodu okut veya altındaki 16 karakteri gir. Görüntü telefonda işlenir.
3. Akşam özetlerini almak için bildirimlere izin ver. **Ana ekrana ekle**'ye dokun. Başlatıcı bu işlemi desteklemiyorsa ana ekrana basılı tutup Widget’lar içinden YKSİM Aile’yi ekle.
4. Diğer telefon için kendi satırından yeni kod al. Erişimi kesmek için o satırda **Kaldır**'ı seç. Telefon çevrimdışıysa son kopya başarılı iptal kontrolüne kadar görünür kalabilir.

## Hesap

Soru kayıtlarındaki her soru 1 TL, her aktif çalışma saati 10 TL getirir. Deneme, görev ve test sayıları ayrıca eklenmez. Süre sayacı ile elle bildirilen süreler toplanır. Molalar sayılmaz. Gece yarısı geçen oturumlar İstanbul saatine göre bölünür. Her günün saniyeleri toplandıktan sonra tutar kuruşa yuvarlanır. Kayıtsız günler tabloda ayrı gösterilir.

Hafta pazartesi başlar. Ödenecek tutar bu özelliğin açıldığı haftanın başından beri birikmiş kazançtan alınan toplamın düşülmesiyle hesaplanır. **Düzenle** alanına o tarihten beri alınan toplam girilir. Bu kayıt para transferi yapmaz.

22.00 raporu o anın kopyasıdır. Pazar raporunda haftalık görünüm önce açılır. Sonraki düzeltmeler canlı özete ve bakiyeye yansır. Raporu paylaş ekranından güncel günlük veya haftalık görseli indir ya da desteklenen telefonlarda paylaşım menüsünden WhatsApp’ı seç. Görsel tarayıcıda oluşturulur.

## Veri akışı

- Sahip ekranı aynı kaynak ve canlı kullanıcı kontrolüyle `POST /api/family` kullanır. Telefonun ayrı `/api/family/device` yolu yalnızca eşleştirme, özet ve kendi bağlantısını sonlandırma işlemlerini kabul eder. Cihazda rastgele üretilen anahtar Android Keystore ile korunur. Sunucuda yalnızca kod ve anahtar özetleri tutulur. Uygulama paketinde kullanıcı bilgisi veya sunucu anahtarı bulunmaz.
- `20261221142102_family_widget.sql` özel tablolar, kısıtlı sunucu RPC’si ve GMT zaman diliminde 19.00 için `yksim-family-2200` görevini kurar. Üretimde pg_cron gerekir. Telefon güncel özet ile en son 22.00 raporunu alır. Günlük raporlar 14 gün sonra temizlenir.
- Android JobScheduler yaklaşık 15 dakikada bir kontrol eder. AlarmManager ile 22.00 için ek yenileme istenir. Pil tasarrufu ve bağlantı kesintisi bildirimleri geciktirebilir. Widget’a dokunmak uygulamayı açıp hemen kontrol başlatır.
- Windows PowerShell 7 üzerinde Android platform JAR, JDK 21 ve .NET Android araçları ile `./android-family/build.ps1 -WorkDir <geçici-klasör>` çalıştırılır. Dizinler parametrelerle verilebilir. İmzalama anahtarı ve Windows kullanıcısına bağlı DPAPI dosyası yerelde `%LOCALAPPDATA%\YksimAile\signing` altında kalır. İkisini koru, Git’e ekleme. Güncellemede sürüm kodunu yükselt. Komut mevcut APK ile sertifikanın eşleşmesini, v2/v3 imzasını ve hizalamayı denetler.
- Sözleşme ve erişim testleri `pnpm exec tsx --test tests/family.test.ts supabase/tests/family.test.ts supabase/tests/account-deletion.test.ts` ile çalışır.

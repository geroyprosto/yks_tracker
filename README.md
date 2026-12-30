# YKSim

**[Uygulamayı tanı](https://yks-tracker-puce.vercel.app/about)** · [Giriş yap](https://yks-tracker-puce.vercel.app/) · [Yerel demoyu çalıştır](#yerelde-çalıştır) · [Geliştirici belgeleri](docs/README.md)

YKSim, öğrencilerin günlük çalışma planlarını, odak sürelerini ve sınav sonuçlarını takip ettiği Türkçe bir web uygulaması. YKS’ye hazırlananlar, lise ve üniversite öğrencileri için ayrı çalışma profilleri sunar. Kırklareli Tıp öğrencileri için özel bir modül de bulunur.

**“Yarım saatim var, ne çalışayım?”** Koçum ekranında ayırabileceğin süreyi seç. YKSim, açık görevlerine ve son denemelerine göre bir çalışma önerir. Öneriyi görev listene ekleyebilir veya sayacı hemen başlatabilirsin.

<details>
<summary><strong>Koçum ekranını gör</strong> · Örnek öğrenciyle 30 dakikalık çalışma planı</summary>

![Yerel demoda Koçum, TYT Türkçe denemesindeki yanlışları incelemek için 30 dakika öneriyor.](docs/images/kocum.jpg)

</details>

## Yerelde çalıştır

[Node.js 24.x ve pnpm 11.19.0](package.json) gerekir. Depoyu klonladıktan sonra proje klasöründe şu komutları çalıştır.

```powershell
pnpm install --frozen-lockfile
pnpm dev:demo
```

[Demo hesapları](http://127.0.0.1:3300/demo) sayfasından bir öğrenci seç. **Koçum → Bugünkü planım** bölümünde **30 dk** seçeneğini işaretle ve **Planı güncelle** düğmesine bas.

Yerel demo PGlite kullanır. Gerçek hesap veya harici servis anahtarı gerekmez. Örnek veriler `tmp/classroom-demo/` altında tutulur. Üretimde demo kapalıdır.

Supabase hesabıyla geliştirmek için [kurulumu](docs/SETUP.md) izle. Ardından `pnpm dev` ile [localhost:3000](http://localhost:3000) adresini aç. Ortam değişkenleri olmadan açılan kurulum önizlemesi verileri buluta kaydetmez.

## Kodda nereden başlamalı?

| Soru | Uygulama | Testler |
| --- | --- | --- |
| Koçum süreye göre hangi görevi öneriyor? | [Günlük plan](src/lib/coach-plan.ts) | [Plan senaryoları](tests/coach-plan.test.ts) |
| Gece yarısını geçen bir oturum hangi güne yazılıyor? | [Sayaç ve gün sınırları](src/lib/timing.ts) | [Süre senaryoları](tests/timing.test.ts) |
| Görev ve süre hedefleri nasıl birleştiriliyor? | [İlerleme hesabı](src/lib/progress.ts) | [İlerleme senaryoları](tests/progress.test.ts) |

## Teknoloji ve mimari

Arayüz Next.js App Router, React, TypeScript ve Tailwind CSS ile geliştirildi. Supabase kimlik doğrulama, PostgreSQL ve dosya depolama hizmetlerini sağlar. Upstash Redis ve ek sunucu entegrasyonları isteğe bağlıdır. Sürümler [package.json](package.json) ve [pnpm-lock.yaml](pnpm-lock.yaml) içinde, veritabanı değişiklikleri [supabase/migrations](supabase/migrations) altındadır.

Öğrenci, öğretmen ve yönetici rolleri vardır. Öğretmen özellikleri geçici olarak duraklatıldı. Yapay zekâ raporları kullanıcı isteği ve bütçe denetimiyle çalışır. Otomatik ücretli rapor üretimi kapalıdır.

[Ürün ve güncel sınırlar](docs/PRODUCT.md) · [Geliştirme akışı](docs/DEVELOPMENT.md) · [Mimari, roller ve veri akışı](docs/ARCHITECTURE.md) · [Modül rehberleri](docs/README.md#konuya-göre-başvuru)

## Doğrulama

```powershell
pnpm lint
pnpm typecheck
pnpm test:all
pnpm build
```

`test:all` birim ve veritabanı testlerini çalıştırır. Tarayıcı testleri ve gerçek sağlayıcılarla doğrulama için [test rehberini](docs/TESTING.md) izle.

[İlk ürün talimatı](docs/archive/USER_REQUIREMENTS.md) · [Tarihsel kayıtlar](docs/archive/README.md)

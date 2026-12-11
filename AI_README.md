# AntennaLab proje rehberi

AntennaLab, RF anten tasarımını öğrenmek ve laboratuvar sonuçlarını incelemek için geliştirilmiş açık kaynaklı bir uygulama. Bir kullanıcı aynı arayüzde antenin ilk boyutlarını hesaplayabilir, bir Touchstone ölçümünü görüntüleyebilir ve desteklenen elektromanyetik modelleri yerelde çözebilir. Arayüz Türkçe ve İngilizce çalışır.

Hesaplayıcı ve Ölçümler tarayıcıda kullanılabilir. Simülasyon çalışma alanı, v0.16.0’da Apple Silicon macOS uygulamasıyla çevrimdışı çalışır. Bu sürümün Windows paketi için yerel başlangıç ve çözücü testleri bekliyor. [Kurulum ve indirme bağlantıları](README.md#download-the-desktop-preview)

## Nereden başladık, ne ekledik?

| Aşama | Kullanıcının yapabildiği iş |
| --- | --- |
| Anten hesaplayıcısı | Sekiz anten tipinde başlangıç boyutları, analitik ışıma desenleri, modellenen S11 ve tolerans grafikleri. PDF, DXF ve openEMS dışa aktarımı. |
| Ölçüm çalışma alanı | Touchstone 1.0 `.s1p` ve `.s2p` dosyalarını yerelde açma, uyumlu izleri karşılaştırma ve bir `.antennalab` proje dosyasında saklama. |
| Rust simülasyonları | Dalga kılavuzu ve koaksiyel hat örneklerinde dalga yayılımını hesaplama. Pasif T zayıflatıcı ve sabit kablolu RF zincirinin S-parametrelerini inceleme. |
| 3B çalışma alanı | Kapalı kutu, silindir ve halka kesitli silindir oluşturma, desteklenen modları çözme ve alan kesitlerini inceleme. Serbest taban çizimlerini JSON olarak saklama. |
| v0.16.0 | Hazır L biçimli kapalı vakum rezonatörünün seçili modunu çözme. 8 mm ve 4 mm ağ sonuçlarını karşılaştırma ve elektrik alanı büyüklüğünü hareketli XY, XZ ve YZ kesitlerinde görüntüleme. |

Serbest çizim aracı bir tabanı kapatıp Y yönünde yükseltir. Çözüm, desteklenen ölçülerle tam eşleşen dikdörtgenler ve sabit L örneği için açılır. Geometriyi tanıma kuralları çizimin kendisine uygulanır.

## Nasıl çalışıyor?

| Katman | Sorumluluk |
| --- | --- |
| [React, Vite ve TypeScript](frontend/src) | Çalışma alanları, grafikler, 3B kesitler, dil seçimi ve yerel dosya etkileşimleri. Sayfalar [workspaces.jsx](frontend/src/workspaces.jsx) üzerinden kaydedilir. |
| [Python hesap motoru](engine) | Analitik anten formülleri, parametreler ve mühendislik uyarıları. [Formüller ve kaynakları](FORMULAS.md) |
| [FastAPI](api) | Hesaplama, ölçüm örneği ve rapor istekleri. [Masaüstü simülasyon uçları](api/simulations.py) girdileri doğrular, Rust işlemini başlatır ve sonucunu arayüze iletir. |
| [Rust çözücü](solver) | Desteklenen fiziksel modellerin sayısal çekirdeği. Çalışma alanına göre rezonans frekansı, alan örnekleri veya S-parametreleri döndürür. |
| [Bağımsız doğrulama](solver/benchmarks) | Analitik çözümler, openEMS çıktıları ve SciPy sayısal referanslarıyla karşılaştırmalar. Her referans belirli bir laboratuvar düzeneğine aittir. |
| [Masaüstü paketleme](desktop) | macOS uygulaması arayüzü, yerel API’yi ve Rust çalıştırılabilir dosyasını paketler. Windows kaynakları ve derleme betikleri de bu dizindedir. |

Bir simülasyon isteği, **arayüz → yerel API → Rust çözücü → sonuç doğrulaması → grafik veya alan kesiti** yolunu izler. Tarayıcı sürümü hesaplayıcıyı ve ölçüm ekranını sunar. Simülasyon uçları masaüstü modunda açılır.

Analitik sonuç, simülasyon çıktısı ve fiziksel ölçüm ayrı kaynaklardır. Örneğin, bir antenin analitik S11 eğrisi formüllerden gelir. İçe aktarılan Touchstone dosyasının kaynağı ölçüm veya simülasyon olabilir. Sonuçları karşılaştırırken kaynak, birim, referans empedansı ve frekans örnekleri birlikte kontrol edilir.

## İlk çalışma

Python 3.12, Node.js 24 ve Rust 1.85 veya üzeriyle depo kökünden bağımlılıkları kur.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix frontend ci
```

Arayüzü hazırla ve yerel sunucuyu başlat.

```sh
npm --prefix frontend run build
.venv/bin/python -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

Tarayıcıda [yerel hesaplayıcıyı](http://127.0.0.1:8000/#/app) veya [yerel ölçüm ekranını](http://127.0.0.1:8000/#/measurements) aç. Simülasyon ekranını kaynaktan denemek için aşağıdaki komutları çalıştır ve terminalde yazan yerel adresi aç.

```sh
cargo build --manifest-path solver/Cargo.toml --release --offline --locked
.venv/bin/python -m desktop.antennalab --serve
```

Paketlenmiş macOS uygulamasını oluşturmak için [masaüstü derleme adımlarını](README.md#macos-desktop-preview) izle.

## L rezonatör sonucunu tekrar üret

Uygulamada **Simülasyonlar → 3B Tasarım → Serbest çizim → L biçimli örneği yükle → L biçimli modeli çöz** yolunu izle. Düzlem seçimi ve sürgü, alanı hacim boyunca incelemeyi sağlar.

Rust taban kesitinin özmodunu sayısal çözer. Y boyunca duran dalga ile birleştirip elektrik alanını hacim içinde örnekler. Renk, ilgili modun normalize elektrik alanı büyüklüğünü gösterir. 4 mm Rust ağında rezonans **2,566309 GHz**, bağımsız 0,5 mm SciPy sayısal referansında **2,563603 GHz**. Fark yaklaşık **%0,106**.

```sh
cargo build --manifest-path solver/Cargo.toml --release --offline --locked
.venv/bin/python solver/benchmarks/cavity/verify_l_reference.py \
  --solver solver/target/release/antennalab-fdtd \
  --output /tmp/antennalab-l-reference.json
```

## Değişiklik geliştirirken

- Bir hesap değişirse [formülleri](FORMULAS.md) ve [Python testlerini](tests) kontrol et. Bir simülasyon değişirse sınır koşullarını, model kimliğini, birimleri ve bağımsız referansını kaydet.
- Yerelde açılan proje dosyaları için eski şema sürümlerinin okunabildiğini doğrula. Grafik ve tablolarda sonuç kaynağını ve ölçü birimlerini göster.
- Platform desteğini kaynak kodu, derleme sonucu ve ilgili platformdaki çalışma testiyle ayrı ayrı doğrula.

```sh
.venv/bin/python -m pytest -q
npm --prefix frontend run lint
node --test frontend/src/features/measurements/*.test.js frontend/src/features/simulations/*.test.js
cargo test --manifest-path solver/Cargo.toml --offline --locked
```

İlk öncelik mevcut macOS simülasyonlarının doğrulanabilirliğini korumak ve Windows paketini gerçek bir cihazda aynı akışla test etmek. Yeni bir model veya analiz, tekrarlanabilir bir referans örneğiyle değerlendirilebilir. [Açık sorunlar](https://github.com/Sthonem/AntennaLab/issues)

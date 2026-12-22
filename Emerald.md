# Emerald

Ürün gereksinimleri ve arayüz tasarımı · 22 Aralık 2026 · v2.0

## 01. Emerald neyi doğrular?

Bir cüzdanın olay kayıtlarından hesapladığı bakiye, token kontratının aynı defter durumunda bildirdiği bakiyeyle uyuşuyor mu?

### Neden bu ürün?

Stellar Wallet Backend ekibinin #610 kaydı, aynı arayüze sahip tokenların farklı muhasebe kuralları kullanabildiğini belgeliyor. Comet LP örneğinde bazı paylar ihraç olayı üretmeden oluştuğu için olaylardan türetilen bakiye negatife düşebiliyor. Backend ilgili havuzu varsayılan olarak gizliyor. [1, 2]

### Ürün vaadi

Emerald iki değeri karşılaştırır, farkın ilk gözlendiği aralığı gösterir ve geliştiricinin aynı davranışı kendi ortamında yeniden çalıştırabilmesi için kanıt paketi üretir. Kullanıcı bu işlem için cüzdan bağlamaz.

### Sınır

Uyumsuzluk meşru bir pay hesaplama modelinden de kaynaklanabilir. Bir rapor, kontratın güvenliğini, varlığın değerini veya para kaybını kanıtlamaz. Araç fon taşımaz ve üçüncü taraf bakiyelerini değiştirmez.

### Birincil başarı ölçüsü

Bağımsız bir geliştirici, özel anahtar paylaşmadan örnek raporu açabilmeli, 150 paylık farkı yeniden üretebilmeli ve uyumlu sürümde farkın sıfırlandığını görebilmeli.

> 01  Karar ve kapsam   /   04  Arayüz   /   08  Motor   /   13  Test   /   16  Tasarım sistemi   /   25  Kaynaklar

## 02. Kimin hangi kararını değiştirir?

İlk dağıtım kanalı, token yayınlayan ekiplerin kod inceleme sürecidir. Cüzdan taraması aynı motoru bireysel kullanıcıya açar.

### Token geliştiricisi

Sürüm yayınlamadan önce mint, transfer ve burn işlemlerinin endekste beklenen bakiyeyi üretip üretmediğini görür. Çıktı, değişikliğe bağlanabilen başarısız test ve işlem dizisidir.

### Cüzdan veya endeks ekibi

Yeni bir varlığı listelemeden önce varsayılan hesaplama yöntemini dener. Uyum yoksa doğrudan kontrat okuması veya özel bir işleyici seçer. Desteklenmeyen token için son bilinen değeri güncelmiş gibi göstermez.

### Cüzdan sahibi

Herkese açık adresini girer. Sonuçtan hangi varlıkların incelendiğini, kaçının karşılaştırılabildiğini ve hangi kaynaktan fark çıktığını anlar. Tam raporu dışarı aktarmak kendi tercihidir.

### Pilot planı

İki bağımsız Stellar ekibine kendi test paketlerini çalıştırma daveti verilir. Bir ekipten önceki kontrol yöntemini, ilk rapora ulaşma süresini ve rapor sonrası kararını kaydetmesi istenir. İzin olmadan isim veya logo yayınlanmaz.

> Pilot hedefi   /   2 harici deneme, 1 tekrarlanan kullanım ve 1 belgeli ürün kararı.

## 03. Teslim için gerekenler

22 Aralık itibarıyla öncelik, yeni bir ekip tarafından tekrarlanabilen tek bir uçtan uca doğrulama akışıdır.

### P0   /   Karşılaştırma

Stellar Testnet, açık adres ve seçilmiş kontrat, ağ doğrulaması, güvenilir başlangıç bakiyesi, sayfalı olay alımı, aynı ledger kontrolü, tamsayı muhasebesi ve üç karşılaştırma sonucu.

### P0   /   Laboratuvar

Standart örnek, kaydı eksik pay örneği ve düzeltilmiş sürüm. Zaman çizgisi, dışa aktarılan JSON, yeniden oynatma komutu, Rust test şablonu ve GitHub Actions örneği. Her örnekte ham kayıt ve beklenen sonuç yer alır.

### P0   /   Teslim

Türkçe ve İngilizce temel metinler, erişilebilir mobil arayüz, tek komutla yerel deneme, canlı Testnet bağlantıları, sürüm kilitleri, sınırlamalar ve gerçek işlem kanıtı.

### P1   /   P0 geçerse

TypeScript istemcisini paketle, iki sürümü karşılaştır, salt okunur MCP araçlarını sun. İsteğe bağlı Soroban rapor kaydı yalnızca açık rıza ve rapor doğrulama testiyle yayınlanır.

### P2   /   Sonraki sürüm

Mainnet kapsamı, geniş varlık keşfi, uzun süreli arşiv, bildirimler ve ekosistem paneli. Temel sürümde rastgele WASM yükleme, otomatik bakiye düzeltme ve evrensel güvenlik puanı yoktur.

> Teslim kapısı   /   P0 senaryoları temiz kurulumda geçmeden P1 kapsamı genişletilmez.

## 04. Tarama ve ilk temas

Tek odak noktası, kullanıcının hangi bakiyeyi kontrol etmek istediğidir. İlk deneme için kayıt gerekmez.

Görsel referans için Emerald.html taslağına bakın.

### Üretim akışı

Ana ekranda ağ etiketi, G veya C adresi alanı ve kontrat seçici yer alır. Kayıtlı kontratlar dışında kullanıcı tam kontrat kimliği girebilir. Kimliği sunucuda tekrar doğrula. M ve W adreslerini ilk sürümde açıklamayla reddet.

### Durum geçişi

Başlatınca “Başlangıç bakiyesi okunuyor”, “Olaylar toplanıyor”, “Ledger eşleştiriliyor” metinlerini gerçek iş aşamasına bağla. İptal, bekleyen isteği durdurur. Boş sonuçta kapsamı ve yeni tarama seçeneğini göster.

> Tıklanabilir taslak   /   Örnek senaryolar çevrimdışı çalışır. Canlı tarama P0 gereksinimidir.

## 05. Farkı açıklayan rapor

Kullanıcı ilk bakışta iki değeri, farkın yönünü, ledger numarasını ve sonucun ne anlama geldiğini görür.

Görsel referans için Emerald.html taslağına bakın.

### Detay paneli

Her varlık satırı ayrı rapora açılır. İlk ekranda endeks, kontrat ve fark aynı birimde gösterilir. Alt bölümde kaynak, zaman, başlangıç noktası, kontrat kimliği, eksik aralıklar ve ilgili işlem bağlantıları bulunur.

### Paylaşım

Varsayılan rapor yereldir. JSON indirirken içerdiği açık adresleri bildir. Paylaşılabilir özet adresi kısaltır, ham işlem ayrıntılarını çıkarır. Rapor bağlantısı oluşturmak ayrı onay gerektirir.

> Metin kuralı   /   “150 pay fark var” denir. Kaynağı kanıtlanmadan “150 pay kayıp” denmez.

## 06. Laboratuvar ve tekrar

Geliştirici örneği değiştirir, ilk ayrışmayı görür ve düzeltilmiş sürümü aynı girdilerle yeniden sınar.

Görsel referans için Emerald.html taslağına bakın.

### Sürüm karşılaştırması

Aynı başlangıç durumu ve işlem sırası ile iki sürümü çalıştır. Öncesi ve sonrası sonuçlarını sütunlar halinde sun. Veri seti veya kural sürümleri farklıysa doğrudan kıyaslamayı engelle.

### Kanıta geçiş

Satıra odaklandığında önceki ve sonraki bakiyeyi, olay türünü, olay kimliğini ve varsa işlem hash değerini göster. “Testi indir” yalnızca desteklenen senaryolarda etkin olur. Mobilde ayrıntılar alttan açılır.

> Örnek senaryo   /   Görseldeki sayılar sentetik test verisidir. Canlı ağ bulgusu değildir.

## 07. Beyaz, zümrüt ve çelik

Apple arayüzlerindeki boşluk, tipografi ve kontrollü hareket temel alınır. Doctor Doom atmosferini koyu zümrüt yüzeyler, fırçalanmış çelik ve kesimli zümrüt simgesi taşır.

Palet: #FFFFFF, #F2F7F4, #063327, #075E47, #BCCDC4, #914800

### Yerleşim

Masaüstünde 1.100 px içerik, 12 sütun, 24 px aralık. Mobilde 4 sütun, 16 px kenar ve tek akış. 760 px altında işlem ayrıntıları satırın altında açılır. Kritik değerleri yalnızca üzerine gelince gösterme.

### Yazı ve bileşenler

Sistem yazı tipi, ardından Manrope. Başlık 56/60 px, mobil 34/38 px. Gövde 16/24 px. Sayılar sabit genişlikli. Beyaz kartlarda 24 px köşe, düğmelerde en az 44 px dokunma alanı. Turuncuyu farklar için ayır.

### Hareket

Basma 120 ms ve %97 ölçek. Sekme 180 ms. Rapor 320 ms boyunca 12 px yükselir. Kristal ilk açılışta bir kez belirir. Sürekli parlama yoktur. Hareket azaltma tercihinde dönüş ve yer değiştirme kapanır.

### Erişilebilirlik

Metinde 4,5:1 kontrast hedefle. Klavye odağı görünür olsun. Grafiğin tablo karşılığı, durumun metin etiketi ve ekran okuyucu duyurusu bulunur. Türkçede 1.000,25 biçimini kullan. Kopyalanan ham değeri değiştirme.

> Karakter resmi kullanılmaz. Metalik vurgu yalnızca kristal ve seçili odak ayrıntılarında görülür.

## 08. Aynı anda iki bakış

Kontratın bildirdiği bakiye referans alınır. Endeks, bilinen bir başlangıç değerine olayların net etkisini ekler. [3, 5, 6]

### 01   /   Başlangıç noktası

Ağ, kontrat ve hesap anahtarıyla B0 bakiyesini L0 kapanışında kaydet. Sıfır başlangıç ancak doğrulanmış oluşum geçmişiyle kabul edilir. Yeni adresin yalnızca güncel okuması varsa izlemeyi şimdi başlat. İlk anda eşleşme verme.

### 02   /   Bitiş noktası

Başarılı balance(account) simülasyonunun bağlı olduğu ledger L1 ve ham değer B1 kaydedilir. Sağlayıcı durum yüksekliğini güvenilir biçimde belirtemiyorsa karşılaştırmayı durdur. Demo için tek işlemde bakiye ve ledger döndüren salt okunur gözlemci kontratı kullanılabilir.

### 03   /   Olayların kapsamı

L0 hariç, L1 dahil başarılı olayları tüm sayfalardan sırayla al. Sonraki ledgerları filtrele. Kaynak başı L1 gerisindeyse bekle. Arşiv boşluğu veya eksik sayfa varsa kesin karar verme. Cursor ve toplamı aynı veritabanı işleminde kaydet.

### 04   /   Hesaplama

Endeks = B0 + gelen + ihraç − giden − yakım − geri alma. Fark = B1 − endeks. Rust tarafında taşması denetlenen tamsayı, TypeScript tarafında BigInt, JSON içinde ondalık rakam dizisi kullan. Görsel yuvarlama karşılaştırmayı değiştirmez.

> İki değer aynı kaynaktan kopyalanamaz. Hesaplanan endeks ve kontrat okuması ayrı saklanır.

## 09. Yanlış alarmı önlemek

Yalnızca başarılı işlemlerin ilgili token kontratından yayılan olaylarını işle. Token simgesi tek başına kimlik belirlemez.

### Olay normalizasyonu

Transfer, mint, burn ve clawback için desteklenen ham i128 veya amount haritasını oku. İşlemdeki iki ayrı olayı tek kayıt sayma. Olay kimliği ve ağ ile yinelenen kayıtları önle. Kendi hesabına transferin net etkisi sıfırdır. Approve harcama yetkisini etkiler, bakiyeyi etkilemez.

### Adresler ve hassasiyet

Muxed kimliği ayrı bir u64 alanı olarak kayıpsız sakla. Alıcı ana adresinin toplam bakiyesine tutarı bir kez uygula. Bir W adresinden müşteri bakiyesi varsayma. Kimlikte ağ ve kontrat her zaman bulunur. [7]

### Eşleşti   /   MATCH

Aralık eksiksiz, başlangıç güvenilir, iki okuma aynı bitiş ledgerına ait ve ham fark sıfır. Sonuç yalnızca gözlenen aralık, adres ve desteklenen kurallar için geçerlidir.

### Fark bulundu   /   MISMATCH

Gerekli kontroller geçti ancak ham fark sıfır değil. Kanıtı sakla. Beklenen dinamik bakiye modeli ile indeksleme hatasını ayrı açıklama alanlarında değerlendir. Tek başına fark sebebi göstermez.

### Veri yetersiz   /   INCONCLUSIVE

Geçmiş kesik, bakiye okunamadı, kaynaklar farklı ağda, desteklenmeyen bilanço etkisi var veya format belirsiz. Sonucu gerekçe kodu ve tekrar deneme seçeneğiyle göster. Bilinmeyen değeri sıfıra dönüştürme.

> Çalıştırma hatası ayrı iş durumudur. Zaman aşımı başarı veya bakiye farkı sayılmaz.

## 10. Tek motor, üç erişim yolu

Web, komut satırı ve CI aynı sürümlenmiş kuralları çalıştırır. Ağ erişimi gerektirmeyen tekrar modu, saklanan kanıt paketini okur.

### Arayüz ve iş kuyruğu

Next.js ve TypeScript istemcisi tarama talebi oluşturur. API girdileri doğrular. Aynı kullanıcı, ağ, hesap, kontrat ve pencere için açık bir iş varsa onu döndürür. İş durumu queued, running, complete, failed veya cancelled olur.

### Kaynak bağdaştırıcıları

Stellar RPC ile olayları ve kontrat okumalarını al. Kendi olay hesabını “Emerald endeksi” olarak etiketle. Haricî wallet backend bakiyesini yalnızca kaynağı ve karşılaştırılabilir yüksekliği biliniyorsa ayrı sütunda göster.

### Rust motoru

Saf bir fonksiyon başlangıç kaydı, sıralı olaylar, bitiş kaydı ve kural sürümünü alır. Sonuç, fark ve gerekçeleri üretir. İlk sürümde Node işçisi Rust CLI ile JSON üzerinden haberleşir. Kullanıcı verisini kabuk komutuna ekleme.

### Kalıcı kayıt

PostgreSQL içinde runs, snapshots, events ve reports tabloları tutulur. Koşu kimliği ile kaynak, ağ, token, aralık, sürüm ve durum bağlanır. Aynı paketin yeniden oynatılması aynı normalleştirilmiş sonucu vermelidir.

### Hata yönetimi

RPC yoğunluğunda beklemeyi artırarak en çok üç kez dene. Son güvenilir cursor üzerinden sürdür. Ağ sıfırlanırsa eski başlangıcı geçersiz kıl. Veri aralığı tamamlanana kadar rapor yayımlama.

> Veri yolu   /   Açık adres → RPC ve kayıtlar → Rust hesabı → Kanıt paketi → Web veya CI

## 11. API ve yeniden oynatma

Aşağıdaki uçlar ve komutlar hedef arayüzdür. Bu belgede çalışan bir paket veya yayımlanmış API sunulmamaktadır.

### Tarama başlat

POST /v1/scans çağrısı network, account, contractId ve isteğe bağlı baselineId alır. İstemci aynı iş için aynı istek anahtarını kullanır. 202 ile runId ve status döner. Aynı anahtar farklı gövdeyle gelirse 409, geçersiz adres için 422, oran sınırında 429 dön.

### Rapor oku

GET /v1/scans/{runId} iş durumunu ve hazırsa reportId değerini döndürür. GET /v1/reports/{id} sonucu döndürür. Yetkisiz ve süresi geçmiş özel raporlar içerik döndürmez. Sayılar ham birimlerde dizgi olarak tutulur.

### Örnek cevap   /   Sadeleştirilmiş

{"status":"MISMATCH","fromLedger":10001,"toLedger":10004,"indexedRaw":"700", "contractRaw":"850","deltaRaw":"150","decimals":0,"ruleVersion":"1.0"}

### Kanıt paketi

manifest.json içinde kaynak kimliği, ağ, sürüm, L0 ve L1, başlangıç ve bitiş örnekleri, sıralı olaylar, okuma hataları ve dosya özetleri bulunur. Tekrar modu uzak ağa gitmez. Kaynağın doğruluğu ayrıca denetlenir.

### CI sözleşmesi

emerald replay report.json ile doğrula. Çıkış kodu 0 eşleşme, 1 fark, 2 yetersiz veri, 3 çalışma hatasıdır. Varsayılan CI politikası yalnızca 0 ile geçer. Beklenen fark senaryosu testinde sonuç kodunu ayrıca doğrula.

> Komut satırında özel anahtar gerekmez. SDK aynı rapor şemasını tüketir.

## 12. Rapor neyi kanıtlar?

Rapor, incelenen koşulları ve eldeki veriyi açıklar. Bir tokenın bütün sürümlerine ilişkin genel bir onay anlamına gelmez.

### Zaman çizgisi

Her adımda ayrı gözlem varsa ilk farklı gözlemi işaretle. Sadece iki snapshot varsa son eşleşen ve ilk farklı ledger arasını göster. Geçmiş bir kontrat durumunu güncel RPC okumasından çıkarma.

### Otomatik test üretimi

Yalnızca tanınan eylemleri güvenilir Rust şablonlarına dönüştür. Tanınmayan işlemde ham veri paketi sun. Token modelini düzeltmek ile eksik olay işleyicisini değiştirmek farklı müdahalelerdir. Kullanıcıya doğru yolu açıkla.

### MCP ve Raven   /   P1

verify_balance, inspect_token ve get_report araçları yalnızca yetkili raporları okur. Raven teknik belgelere erişim için kullanılır. Model çıktısı karşılaştırmayı değiştiremez. Özel rapor içeriği üçüncü tarafa varsayılan olarak gönderilmez.

### Soroban kaydı   /   P1

Kullanıcı açıkça seçerse yayıncı imzasıyla rapor özeti, ağ, kontrat, WASM özeti, kural sürümü ve zaman kaydedilir. Açık hesaba bağlı veri zincire yazılmaz. Özet, raporun sonradan değişip değişmediğini kontrol eder. Verinin kaynağını tek başına doğrulamaz.

### Saklama politikası

Özel tarama girdilerini ve ham paketleri varsayılan 24 saat sonunda sil. Günlüklere tam adres yazma. Ortak bağlantıyı iptal edilebilir yap. Zincir kaydının silinemeyeceğini onay ekranında belirt. Yerel paket kullanıcı denetimindedir.

> İlk sürüm yalnızca okur. Demo kontratlarını yayımlamak ayrı bir geliştirici işlemidir.

## 13. Dört hareket, üç farklı sonuç

Senaryodaki token sıfır ondalıklıdır. Her adımın ardından aynı hesaba ait bir gözlem saklanır. Gerçek ağda oluşan ledger numaraları değişecektir.

### T01   /   İlk hareketler

10 001 kapanışında 1.000 pay kaydedilir. Başlangıç mint olayı yeniden sayılmaz. 10 002’de 200 pay dışarı gider. Endeks ve kontrat 800 pay göstermeli.

### T02   /   Ayrışma

10 003’te deneme kontratı 150 pay ekler. Standart mint olayı yayımlanmaz. Endeks 800, kontrat 950 olur. 10 004’te 100 pay gönderildikten sonra endeks 700, kontrat 850 ve fark +150 olmalı.

### T03   /   Düzeltilmiş sürüm

Aynı başlangıçtan aynı eylemleri çalıştır. Bu kez 150 paylık mint olayı yayımlanır. İki sonuç da 850 olur. Önceki rapor değişmez. İkinci sürümün kimliği raporda görülür.

### T04   /   Eksik veri

Başlangıcı veya bir ara sayfayı kaldır. Beklenen sonuç INCONCLUSIVE. Fark alanı boş, gerekçe görünür ve CI çıkışı 2 olmalı. Tekrar denemede tam geçmişle doğru sonuca dönülür.

### T05   /   Muhasebe sınırları

Aynı olayı iki kez, aynı işlemde iki farklı olayı, kendi hesabına transferi, başarısız çağrıyı ve 9.007.199.254.740.992 üzerindeki sayıları sınayarak ham sonucu doğrula. Hatalı biçim sessizce atlanamaz.

### T06   /   Ürün

320, 390, 768 ve 1440 px genişliklerde yatay taşma testi yap. Klavye ile raporu aç, indirme akışını tamamla. Hareket azaltma açıkken bilgi kaybı olmamalı.

> Yayın koşulu   /   Altı test grubunun beklenen çıktıları PR içinde görünür olmalı.

## 14. 22–29 Aralık 2026

Teslim 29 Aralık saat 23.00, Türkiye saati. Hedef, son gün 18.00 itibarıyla başvuruyu göndermektir.

### 22 Aralık   /   Erken doğrulama

İki örnek kontratı yerelde çalıştır. Testnet üzerinde bir olay ve bakiye gözlemini aynı ledgerda ilişkilendir. Bu mümkün olmazsa kontrollü gözlemci kontratına geç. Kanıtlanamayan haricî veriyi kapsam dışına çıkar.

### 23 ve 24 Aralık   /   Motor

Rust normalizasyonu, cursor yönetimi, snapshot depolama ve üç sonuç durumunu tamamla. Testnet örneklerine ait kimlikleri kaydet. İlk haricî pilot davetlerini hazırla.

### 25 ve 26 Aralık   /   Ürün

Tarama, rapor ve laboratuvar ekranlarını bağla. Kanıt paketinden tekrar çalıştırmayı, CI çıkışlarını ve iki sürüm karşılaştırmasını tamamla. Altyapı hatalarını gerçek kullanıcı mesajlarıyla eşleştir.

### 27 Aralık   /   Pilot

Bir token geliştiricisi ve bir endeks geliştiricisiyle temiz kurulum denemesi hedefle. İlk rapor süresi, belirsiz metinler ve raporun etkilediği kararı kaydet. Yalnızca katılan ekipleri bildir.

### 28 Aralık   /   Dondurma

P0 testlerini çalıştır, rapor bağlantılarını temiz tarayıcıdan dene. Belgeleri İngilizce hazırla. Öncelikle başarısız veri ve eski snapshot senaryolarını düzelt. Yeni kapsam ekleme.

### 29 Aralık   /   Teslim

Bağımsız kurulum, demo videosu, herkese açık depo, Testnet bağlantıları, sürüm etiketi ve başvuru metnini denetle. Son saatleri yalnızca teslim sorunları için ayır.

> Kesinti sırası   /   Ekosistem paneli, bildirimler, zincir kaydı ve MCP önce ertelenir.

## 15. 90 saniyelik ürün demosu

İzleyici ilk 30 saniyede problemi görmeli, son 30 saniyede sonucu kendi ortamında nasıl doğrulayacağını öğrenmeli.

### 00–15 saniye   /   Belge

Wallet Backend #610 kaydını ve gizlenen havuz örneğini göster. Sorunun kapsamını açıkla. Ekranı kontrollü Testnet örneğine geçir. Comet üzerinde canlı bir deney yapıldığı izlenimini verme.

### 15–40 saniye   /   Kanıt

Örnek adresi seç. 700 ve 850 değerlerini aynı ledgerda karşılaştır. 150 payın kayıtlara yansımadığı adımı aç. Orijinal işlem ve ham olay bağlantısını göster.

### 40–65 saniye   /   Tekrar

Paketi indir. Çevrimdışı testte aynı farkı üret. Uyumlu sürümü aç. Aynı işlemlerden sonra iki değerin de 850 olduğunu göster. Ardından eksik geçmişin başarı sayılmadığını göster.

### 65–90 saniye   /   Teslim

GitHub Actions sonucunu ve desteklenen token tiplerini göster. README içindeki tek komut, Testnet kontrat adresleri, örnek işlem hash değerleri ve bilinen sınırlamalar görünür olsun.

### Başvuru için İngilizce taslak

Emerald helps Stellar developers test whether a wallet can reconstruct a token balance from its events. It compares the event history with a contract reading at the same ledger and exports a reproducible test case. If the records are incomplete, Emerald explains what is missing before a team makes a listing decision.

> Metni yalnızca çalışan özelliklerle yayınla. Planlanan özellikleri ayrı yol haritasında tut.

## 16. Emerald uygulama haritası

Tarama tek bir soruyla başlar. Bir fark gözlendiğinde geliştirici, raporu kaybetmeden ilgili ledger aralığına ve test paketine geçer.

### Uygulama kabuğu   /   P0

Next.js App Router ve TypeScript strict kullan. Sunucu bileşenleri sayfa çerçevesini ve izinli ilk veriyi sağlar. İstemci sınırlarını tarama formu, hareket katmanı, grafik ve eylemlerle sınırla. Ana sekmeler Tarama, Rapor ve Laboratuvar. Yardım bağlantısı görünür kalır.

### Scan   /   /scan

Açık adres, ağ ve kontrat alanlarını tek formda topla. Adres girişinde otomatik istek atma. Buton “Bakiyeyi karşılaştır” olsun. Birincil butonun altında “Örnek raporu aç” bağlantısı çalışır. Ağ bilgisini her görünümde göster.

### Report   /   /reports/[id]

Durum, sözlü açıklama ve fark üst bölümde. Kaynak ve ledger menüsü altında salt okunur kanıtlar bulunur. Kullanıcı grafikten bir aralık seçer, seçili satırın ayrıntılarını açar. Geri dönüşte aynı filtreler ve kaydırma konumu korunur.

### Lab   /   /lab

Hazır örnek veya yerel kanıt paketi seçilir. Beklenen ve gözlenen sonuç ayrı gösterilir. “Tekrar çalıştır” ve “Testi indir” aynı rapor sürümünü kullanır. Eşleşmeyen kural sürümünde karşılaştırma düğmesi açıklamayla pasiftir.

### Bileşen sınırları

AppShell, ScanForm, RunProgress, VerdictHeader, BalanceDiff, LedgerSeries, EvidenceSheet, ReplayPanel. Tüm ekranlar tek durum eşlemesini kullanır. Durum, etiket renginden veya grafikten türetilmez.

> Ekran başına tek birincil eylem. Özel rapor kimliği tek başına erişim yetkisi sağlamaz.

## 17. Zümrüt kesiminin geometrisi

Sekiz kenarlı, köşeleri kırpılmış taş iki iç kontur taşır. İç yüzey kontrat okumasını, dış kontur olay kayıtlarını temsil eder. Sonuç her zaman metinle de okunur.

### Marka ve malzeme

Koyu orman yeşili #063327, eylem yeşili #075E47, kristal ışığı #AAEACC, çelik #BCCDC4, beyaz #FFFFFF ve sis #F2F7F4. İkincil metin #50655D. Yalnızca fark uyarısında #914800 metni #FFEFD7 üzerinde kullan. İnce çelik çerçeve ve simetrik yüzeyler güçlü görünüm verir.

### Tarama simgesi

Masaüstünde 240–280 px, telefonda 104–132 px, tek SVG. Duran simge yatay kesimlidir. Ölçüm sırasında ince bir ışık yüzey üzerinden bir kez geçer. Eşleşmede iki çizgi birleşir. Farkta aralık açılır. Yetersiz veride kontur kesiklidir. Dekoratif SVG ekran okuyucudan gizlenir.

### Tipografi

Apple cihazlarında sistem yazı tipi, diğer cihazlarda yerel Manrope veya sistem alternatifi. Gövde 400, başlık 700. Kimlikler monospace, tutarlar tabular nums. Adresin baş ve son altı karakteri görünür, kopyala düğmesi tam değeri alır.

### Hiyerarşi

Sayfa kenarları 16, 24 veya 40 px. Satır yüksekliği en az 48 px. Odak halinde 3 px görünür halka kullan. Buzlu cam yalnızca üst çubukta ve arka planı destekleyen cihazlarda. Finansal veriler opak beyaz zeminde kalır.

> Kartların üzerinde neon parıltı, sürekli dönen kristal, yoğun gölge ve dekoratif veri sayaçları yoktur.

## 18. Motion for React

Üretim arayüzünde motion paketi ve motion/react kullan. Paket sürümünü uyumlu React sürümüyle birlikte kilit dosyasına kaydet. Hareket yalnızca durum değişimini ve yönü açıklamalı. [9, 10]

### Kök ve sahne

İstemci kökünde MotionConfig reducedMotion="user" kullan. AnimatePresence initial={false} mode="wait" altında yalnızca değişen sonuç içeriğini değiştir. Anahtar, rapor kimliği ve görünümden oluşur. Polling sırasında aynı rapor yeniden canlandırılmaz.

### Geçiş değerleri

Giriş 0,32 sn, y 12 px → 0, opaklık 0 → 1. Çıkış 0,14 sn. Eğri [0.22, 1, 0.36, 1]. Sekme vurgusu layoutId ile 0,18 sn kayar. Buton basışı 0,12 sn ve 0,97 ölçek. Klavye odağı anında görünür.

### Kanıt paneli

Geniş ekranda sağdan 24 px, telefonda alttan 16 px gelir. Spring için stiffness 380, damping 36 ve mass 0,85. Escape kapatır. Modal odak kapanı açılır, arka plan kaydırması durur. Çıkınca tetikleyiciye odak geri döner.

### Grafik ve ölçüm

İlk güvenilir sonuçta çizgi 420 ms boyunca açılır. Sonraki güncellemede 140 ms opaklık geçişi kullan. Tutarı sıfırdan saydırma. Eksen, renk ve aralıkları karşılaştırma boyunca sabitle. Yetersiz veride aradaki boşluğu çizgiyle kapatma.

### Hareket azaltma

useReducedMotion true ise konum, yay, çizgi çizimi ve dekoratif tarama kapanır. CSS prefers-reduced-motion için aynı kuralı uygula. Durum yazısı anında değişir. Hareket tercihi iş sonucunu, odağı ve okuma sırasını etkilemez.

> Teslimde gerçek uygulama Motion kullanır. Emerald.html çevrimdışı CSS davranış referansıdır.

## 19. Arayüz geliştirme akışı

EmeraldKit.zip içindeki CLAUDE.md, proje becerileri ve ekran kabul koşulları geliştiricinin deposuna eklenir. Bu dosyalar ekip için tekrarlanabilir uygulama talimatlarıdır. [11, 12]

### 01   /   Tasarım yönü

Anthropic frontend-design rehberini incele. Ardından /emerald-ui scan ile önce tek bir dikey akışı uygula. Tipografi, taşın geometrisi ve kaynak göstergesi ayırt edici kalmalı. Yeni bir arayüz kütüphanesi eklemeden önce mevcut bileşenleri denetle.

### 02   /   Uygulama

/emerald-ui report ve /emerald-ui lab ile görünüm bazında ilerle. TypeScript tiplerini paylaşılan rapor şemasından üret. CSS değişkenleri tek kaynaktan gelsin. Demo veri bağdaştırıcısı ile RPC bağdaştırıcısını farklı modüllerde tut.

### 03   /   Hareket

/emerald-motion ile sekme, detay paneli, form ve grafik geçişlerini gözden geçir. Framer Motion’ın güncel React paketini kullan. CSS ve Motion aynı elemanın transform değerini birlikte yönetmesin.

### 04   /   Denetim

/emerald-review komutunda 320, 390, 768 ve 1440 px ekranları, koyu sistem tercihini, klavye kullanımını ve hareket azaltmayı çalıştır. Her hata için görünüm, yeniden üretim adımı ve beklenen sonucu kaydet. Koşulmayan kontrolü açıkça belirt.

### 05   /   İnceleme

Her değişiklik için bileşen listesi, test çıktısı ve önceki davranıştan sapmaları ekle. Sadece görünüm değiştiğinde muhasebe koduna dokunma. Otomatik üretilen metin durum kodunu asla değiştirmez.

> Paket Emerald için yazılmış üç yerel beceri içerir. Anthropic’in resmî eklentisi ayrıca edinilebilir.

## 20. Bekleme, hata ve geri dönüş

İstemci ağ geçişlerini iptal edebilir olmalı. Bir tarama yarıda kaldığında önceki sonuç yeni adres için görünmemeli.

### Veri yönetimi

TanStack Query ile durum anahtarı ağ, runId ve şema sürümünden oluşur. Bekleyen işte 2 saniyede bir sorgula. 30 saniye sonrasında 5 saniyeye çık. Arka plan sekmesinde duraklat. Nihai durumda dur. AbortController ile eski isteği iptal et.

### Boş ve hatalı durumlar

İlk kayıt alındıysa “İlk ölçüm kaydedildi” metnini, L0 değerini ve yeniden ölçüm düğmesini göster. 429 yanıtında Retry After süresine uy. RPC kesilirse teknik kodu ayrıntı bölümünde göster. Örnek veriye sessiz geçiş yapma.

### Mobil tablo

320–759 px genişlikte tutarlar uzun olduğunda kartları dikey sırala. Kimlikler kesilebilir ancak tutarlar tam değeri açılabilir biçimde kalır. 760–1023 px görünümde kanıt alanı tam genişlikte açılır. 1024 px üzerinde sabit sağ panel desteklenir.

### Erişilebilirlik

Türkçe ve İngilizce dili belge kökünde belirt. Düğmelerin erişilebilir adı ve sıra bilgisi bulunur. Yalnızca aşama değişimini nazikçe duyur. Hatalarda ilk geçersiz alana odaklan. Yüzde 200 yakınlaştırmada veri veya eylem kaybolmaz.

### Performans bütçesi

Hedef LCP ≤ 2,5 sn, CLS ≤ 0,1 ve INP ≤ 200 ms. Gerçek kullanıcı verisinde 75. yüzdelik izlenir. Laboratuvar sonucu ayrı tutulur. İlk sayfada ağır grafik, MCP ve Stellar SDK paketleri yüklenmez. Grafik tembel yüklenir.

> Kabul   /   İptal edilen A taramasının geç yanıtı, B taramasının raporunu değiştiremez.

## 21. Kesin ledger aralığı

Tüm hesaplama kapanmış bir başlangıçtan bir bitiş noktasına ilerler. Aynı anda iki farklı RPC çağrısı yapmak, tek başına aynı durumu okuduklarını kanıtlamaz.

### Sürüm ve ağ

Yarışma metni başlangıç profili olarak Protocol 30, Stellar CLI 30.0.1, Rust SDK 30.0.0, JS SDK 17.4.0 ve Node 22.12 veya üstünü belirtir. Kurulumda uyumluluğu kontrol et, seçilen sürümleri Cargo.lock ve paket kilidinde sabitle. Ağ parolası ve RPC ağı eşleşmeden işi başlatma.

### Gözlem kontratı

observe(token, holder) çağrısı aynı yürütme bağlamında balance(holder), ledger.sequence ve ağ kimliğini döndürür. Kullanıcı yetkisi, para transferi ve kalıcı yazma yoktur. Simülasyon bağlamının kapanmış ledger ile eşleşmesini kontrol et. Kesin ilişki kurulamıyorsa yetersiz veri döndür.

### Sayfalama

İlk getEvents isteği startLedger = L0 + 1 ve endLedger = L1 + 1 kullanır. Üst sınır hariçtir. Cursor kullanırken uç noktanın izin vermediği başlangıç ve bitiş alanlarını çıkar. Her sayfayı istemcide de (L0, L1] aralığına sınırla. Aynı cursor tekrarlanırsa işi belirsiz olarak durdur. [5]

### Geçmiş ve kayıt

Güvenilir kaynağın sorulan aralığı kapsadığını doğrula. Başarıyla işlenmiş son sayfa ve ilişkili toplam tek işlemde yazılır. Son olay zamanı ile veri kaynağının kapsadığı son ledger ayrı alanlardır. Eski aralığa erişilemiyorsa yeniden başlangıç iste.

> Kabul   /   L0 olayları dışarıda, L1 olayları içeride, L1 + 1 olayları dışarıda kalmalıdır.

## 22. Saklama ve yineleme

Raporlar değişmez. Aynı adres için daha sonra alınan ölçüm ayrı bir sürüm oluşturur. Tanımlayıcılarda ağ bilgisi zorunludur.

### runs   /   İş kimliği

id UUID, ownerId, networkId, holder, tokenId, baselineId, status, requestDigest, cursor, createdAt, expiresAt. ownerId ve idempotencyKey birlikte benzersizdir. İstek gövdesi değişmişse aynı anahtarı kabul etme.

### snapshots   /   Gözlem

networkId, tokenId, holder, ledger, ledgerHash, balanceRaw, decimals, observedAt, source ve codeHash. Ağ, token, hesap, ledger ve kaynak bileşik anahtar olur. Farklı kod sürümlerinin aralıkta bulunması rapor üzerinde açıklanır.

### events   /   Defter hareketi

networkId ile eventId çiftini benzersiz tut. ledger, txHash, eventIndex, tokenId, kind, from, to, amountRaw, muxedId ve ham XDR referansı saklanır. Bir olay birden çok raporda kullanılabilir. Rapor ve olay eşlemesini ayrı tabloda tut.

### reports   /   Kanıt

id, runId, schemaVersion, ruleVersion, baselineId, observationId, status, reasonCodes, indexedRaw, contractRaw, deltaRaw ve reportDigest. Tutarlar NUMERIC(39,0) ve i128 aralık kontrolüyle, muxed kimlikler NUMERIC(20,0) ve u64 sınırıyla korunur. JSON dizgi taşır.

### Tutarlılık

Yeni sayfa yazımında iş satırını kilitle. Önceden uygulanan olayları aynı rapora ikinci kez ekleme. İşçi yarıda kapanırsa son kalıcı cursor üzerinden yeniden başlat. Silme işçisi, başka raporun dayandığı kaydı korur.

> İndeks   /   networkId + tokenId + ledger ve ownerId + createdAt alanlarında sorgu planını ölç.

## 23. Başarısızlık da bir sonuçtur

Bir ölçümün durumu ile ağ isteğinin teknik sonucu ayrı taşınır. Raporun durumunu istemci tahmin etmez.

### İş sözleşmesi

POST /v1/scans/{id}/cancel yalnızca sahibine açıktır. Tekrarlanan iptal aynı durumu döndürür. GET /v1/reports/{id}/bundle paket indirir. POST /v1/replays yalnızca izinli örnek kimlikleriyle çalışır. Yüklenen özel paket varsayılan olarak yerel CLI ile açılır.

### Neden kodları

BASELINE_MISSING, HISTORY_GAP, LEDGER_UNALIGNED, FORMAT_UNKNOWN ve SOURCE_BEHIND için INCONCLUSIVE. DELTA_NONZERO için yalnızca kapsam tam ise MISMATCH. INVALID_ADDRESS ve NETWORK_MISMATCH iş başlamadan reddedilir. Taşma teknik hatadır.

### Dışa aktarım

report.json, manifest.json, observations.json ve events.ndjson aynı dizinde yer alır. Manifest, kendisi hariç her dosyanın SHA 256 özetini ve sırasını taşır. Şema ana sürümü uyumsuzsa işlemi durdur. İmzasız özet tek başına yayıncı kimliğini kanıtlamaz.

### Çevrimdışı tekrar

CLI önce manifesti, ardından ağ ve aralık eşleşmesini denetler. Kayıtlı sonucu kullanmadan yürütür ve raporla kıyaslar. Değişmiş dosyada 3, eksik geçmiş içeren sağlam pakette 2 döndürür. Cursor tekrarını ve olay sırasını test et.

### Gizlilik ve sınırlar

Tanımlı RPC listesi, istek başına tek kontrat, en fazla 10 MB yerel örnek ve üst sınırı ayarlanabilir iş kuyruğu. Açık adresi URL sorgusuna, hata izine veya analitik veriye ekleme. Özel içerikte Cache-Control: no-store kullan.

> Birincil test   /   Kanıt paketi ağ kapalıyken aynı ham farkı ve durum kodunu üretmelidir.

## 24. Depo, komutlar ve kalite

Önerilen dizinler apps/web, services/api, crates/engine, contracts/observer, contracts/fixtures, packages/sdk ve fixtures. Tek bir JSON Schema hem testleri hem istemciyi besler.

### Sıfırdan kurulum

README içinde Node, pnpm, Rust ve Stellar CLI sürümlerini belirt. Yerel örnek için Docker Compose profili sun. Hedef komut docker compose up --build ile web, API ve kayıtlı test verisi başlar. İlk derleme bağımlılık indirmesi gerektirebilir.

### Yapılandırma

APP_MODE değeri fixture veya testnet olur. STELLAR_RPC_URL, NETWORK_PASSPHRASE, OBSERVER_ID ve DATABASE_URL örneklerini .env.example içinde açıkla. Gerçek erişim anahtarı ekleme. İstemciye sunucu sırlarını taşıma.

### CI denetimi

Temiz derleme, cargo fmt, clippy, Rust birim ve özellik testleri, TypeScript tip kontrolü, istemci testleri ve Playwright senaryolarını sırayla çalıştır. Yerel testlerde RPC kesintisini taklit et. Testnet duman testini ayrı raporla. Başarısız canlı testi yerel sonuçla kapatma.

### İzlenebilirlik

Koşu süresi, sayfa sayısı, tekrar sayısı, veri yetersizliği nedenleri ve ilk tamamlanan rapora kadar geçen süreyi topla. Ölçüm sayısını cüzdan veya kullanıcı sayısı olarak sunma. P95 süreyi yerel örnek ve canlı ağ için ayrı yayınla.

### Teslim kontrolü

Katılımcı kimliği gerektirmeyen Testnet örneği, kontrat kimlikleri, işlem bağlantıları, test çıktısı, örnek kanıt paketi, açık lisans ve sınırlamalar. PRD ile uygulama arasındaki sapmaları sürüm notunda belirt.

> Bu komut ve yollar ürün geliştirme hedefidir. EmeraldKit yalnızca tasarım ve uygulama başlangıç dosyalarıdır.

## 25. Teknik dayanak ve sınırlar

22 Aralık 2026 tarihli tasarım kararı. Aşağıdaki başlıklara tıklayarak ilgili belgeye ulaşabilirsiniz.

[Wallet Backend · Issue 610   ›](https://github.com/stellar/wallet-backend/issues/610)

Token arayüzü ile iç muhasebe modelinin farklılaşması. Açık sorun kaydı, bütün cüzdanların etkilendiğini göstermez.

[Wallet Backend · Hiding Tokens   ›](https://github.com/stellar/wallet-backend/blob/main/docs/deploy/hiding-tokens.md)

Comet LP örneği ve belirli kontratların API yanıtından çıkarılması. Bu davranış veri silmez.

[Wallet Backend · Protocols   ›](https://github.com/stellar/wallet-backend/blob/main/docs/architecture/protocols.md)

Olay türleri, bakiye etkileri ve desteklenen veri biçimleri. Üretim uyumluluğu için referans sürümü sabitle.

[Wallet Backend · Integration Tests   ›](https://github.com/stellar/wallet-backend/blob/main/docs/contributing/integration-tests.md)

Mevcut test düzeneği ve örnek kontratlar. Emerald haricî ekiplerin kendi davranışlarını tekrar çalıştırmasına odaklanır.

[Stellar RPC · getEvents   ›](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents)

Sayfalama, aralık ve geçmiş sınırları. Veri kaynağının sunduğu kapsamı her raporda belirt.

[Stellar · Differential Tests   ›](https://developers.stellar.org/docs/build/guides/testing/differential-tests)

Aynı girdilerle iki sürümün davranışını kıyaslamak için test yaklaşımı.

[CAP 84 · Muxed contract addresses   ›](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md)

Kod referansları ve muxed kontrat adresleri ayrı kavramlardır. Bağlantı, olaylardaki adres kimliğini tanımlayan CAP 84 belgesine gider.

[Stellar Hacks · Full Orbit   ›](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

Teslim kuralları ve değerlendirme. Bu PRD teslim edilmiş uygulama veya ağda doğrulanmış ürün iddiası taşımaz.

## 26. Uygulama rehberleri

Bağlantılar geliştirme sırasında davranışı doğrulamak içindir. Kitteki örnekler proje için hazırlanmıştır.

[Motion · React kurulumu   ›](https://motion.dev/docs/react-installation)

motion paketinin kurulumu, istemci bileşenleri ve motion/react içe aktarma düzeni. Sürümü kilit dosyasına ekleyin.

[Motion · Erişilebilirlik   ›](https://motion.dev/docs/react-accessibility)

MotionConfig ve useReducedMotion ile sistem tercihini destekleyin. Grafik çizimini ve CSS animasyonlarını ayrıca yönetin.

[Claude Code · Skills   ›](https://code.claude.com/docs/en/skills)

Proje içindeki .claude/skills klasör yapısını ve SKILL.md üst bilgisini doğrulayın. Proje kökünden çalıştırın.

[Anthropic · Frontend Design   ›](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)

Tipografi, renk, boşluk ve ayırt edici görsel dil için tasarım rehberi. Emerald için bağlayıcı ölçüler 17 ve 18. bölümlerde yer alır.

[Stellar RPC · simulateTransaction   ›](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/simulateTransaction)

Simülasyonun döndürdüğü verileri inceleyin. Başarılı simülasyon tek başına olay geçmişinin eksiksiz olduğunu göstermez.

> Sürüm 2.0   /   Marka, hareket sistemi, Claude Code iş akışı ve teknik kabul koşulları eklendi.

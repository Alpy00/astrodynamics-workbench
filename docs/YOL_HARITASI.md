# Trajectarium | v2.0'a giden yol

26 Aralık 2026. ChatGPT ile hazırlanan yol haritasının, kodun bugünkü hâline ve kaba deneme hesaplarına göre
yeniden sıralanmış biçimi. 1.2 ve 1.3'ün işleri bitti ve birlikte **1.3.0** olarak yayımlandı. **1.4'ten 2.0'a kadar
olan her şey** de bitti ve birlikte **2.0.1** olarak yayımlandı.

**Hedef:** Kullanıcı bir uzay görevi tasarlasın, tek bir şeyi değiştirsin ve hangi gereksinimin neden bozulduğunu
tek ekranda görsün.

## 1. Bir bakışta

| Sürüm | Konu | Yeni modüller |
|---|---|---|
| **1.2** ✓ | 1.1.0'dan beri biten işler | Yok, 1.3.0 ile yayımlandı |
| **1.3** ✓ | Haberleşme | Ground stations, Link budget |
| **1.4** ✓ | Uydu grupları ve Ay | Lunar relay, Constellations |
| **1.5** ✓ | Uçuş deneyleri | Atmospheric entry, Asteroid deflection, Launch to orbit |
| **1.6** ✓ | Uydunun kendisi | Earth observation, Pointing, Spacecraft budget |
| **2.0** ✓ | Hepsi tek görevde | Yeni modül yok, Mission Builder genişler |

Toplam 10 yeni modül var: 25'ten 35'e. İlk belgedeki iki başlık ayrı modül olmuyor:

- **Görevler** (Connect the Moon gibi), ilgili modül bitince onun içine eklenir.
- **Optimizasyon**, modüllerin içinde bir "Find the best" düğmesi olur.

1.3, 1.4 ve 1.6 birbirinin üstüne kurulur. 1.5 bağımsızdır; istenirse öne alınabilir ya da bölünebilir.

## 2. Bir kez yazılıp her yerde kullanılacak parçalar

En büyük risk, birleştirmeyi v2.0'a bırakmak. Bu yüzden ortak parçalar ilk gerektikleri sürümde yazılır.

| Parça | Ne yapar | İlk sürüm | Sonra kim kullanır |
|---|---|---|---|
| Zaman aralıkları | Aralıkları birleştirir, kesiştirir, kesintileri bulur | 1.3 | Ay rölesi, Dünya gözlemi, görevler |
| Ortak tanımlar | İstasyon, uydu, anten ve bağlantı için tek biçim | 1.3 | 2.0'daki proje dosyası |
| Karşılaştırma | İki tasarımı yan yana gösterir | 1.3 | Bütün yeni modüller |
| Görev çerçevesi | Koşulları, başarıyı ve son iki denemenin farkını gösterir | 1.4 | Bütün görevler |
| Hava modeli | Yerden 120 km'ye kadar standart atmosfer | 1.5 | Giriş ve fırlatma |
| Depo hesabı | Üretilen, saklanan, harcanan ve taşan miktar | 1.6 | Batarya ve veri belleği |

## 3. Sürüm 1.3 · Haberleşme

### Ground stations
- **Soru:** Uydun ne kadar süre ulaşılmaz kalıyor?
- **Değiştirdiğin:** Yörünge, en fazla 6 istasyon, en düşük görüş açısı.
- **Gördüğün:** Dünya haritası, istasyon şeritleri, ağın toplamı ve yeni istasyon için en iyi yer haritası.
- **Dayandığı hesap:** Mevcut geçiş hesabı. Eski API değişmez.
- **Denetim:** 60 dakikalık örnek 35 dakika erişim ve 10 dakika kesinti verir. Tek istasyon eski sonuçla aynıdır.
  Aynı yere ikinci istasyon hiçbir şeyi değiştirmez.
- **Kaba deneme (3 gün):** Yalnız İstanbul 16,9 saat kesinti. Kaliforniya eklenince 5,8 saat. İstanbul'un yanına
  eklenince yine 16,9 saat.

### Link budget
- **Soru:** Uyduyu görmek, veri almak için yeterli mi?
- **Değiştirdiğin:** Verici gücü, anten çapı, frekans, veri hızı.
- **Gördüğün:** Geçiş boyunca sinyal payı ve indirilen veri. Payın yetmediği anlar şeritte ayrı renkte.
- **Dayandığı hesap:** Ground stations'tan gelen uzaklık ve standart bağlantı denklemi.
- **Denetim:** Uzaklık iki katına çıkınca kayıp 6,02 dB, güç iki katına çıkınca pay 3,01 dB artar. 1 Mbit/s hızla
  100 saniye, 100 Mbit eder.
- **Kaba deneme:** 500 km'deki uydu 10° yükseklikteyken sinyal, tam tepedekinden 10,6 dB zayıf. Ay'dan gelen sinyal
  buna göre 47 dB daha zayıf.

- **Eklenen gerçek koşullar:** Yükseklik haritasından tepeler, yağmur, uydu anteninin yönü ve kanal genişliği. Hepsi
  ayrı açılır, her birinin veriden ne kadar götürdüğü ayrı görünür.
- **Eklenen yükseklikler:** Dünya küresinde dağlar gerçek yükseklik haritasından kabarır. İstasyonun çevresi 28 km
  genişliğinde 3B arazi olarak görünür; yukarıdan ya da çanağın yanından bakılır.
- **İstasyon yeri:** Hazır şehir listesi, küreye tıklama ya da koordinat yazma.

**Sürümün örneği:** İstanbul'a ikinci istasyon ekle, sonra anteni küçült ve kazancın ne kadarının kaldığını gör.

## 4. Sürüm 1.4 · Uydu grupları ve Ay

### Lunar relay ✓
- **Soru:** Ay'ın güney kutbundaki bir ekip, bir uydu bozulunca Dünya ile konuşabilir mi?
- **Değiştirdiğin:** Uydu sayısı, yörünge, uyduların aralığı, Dünya istasyonları, bozulan uydu.
- **Gördüğün:** Ay çevresinde röleler, iki ayağın şeritleri ve her kesintinin nedeni.
- **Dayandığı hesap:** Orbit gallery'deki donmuş Ay yörüngesi, Ay ve Dünya'nın konumu, 1.3'ün istasyon ve bağlantı
  hesabı.
- **Denetim:** Bir röle yalnız yüzeyi, diğeri yalnız Dünya'yı görüyorsa hizmet sıfırdır. Aynı anda çalışan iki röle
  bir kez sayılır. Doğrudan bağlantı ayrı gösterilir.
- **Kaba deneme:** Eşit aralıklı 3 röle, biri bozulsa bile kutbu ve Dünya'yı hep birlikte görüyor. Asıl darboğaz
  Dünya: Ay, zamanın %41'inde İstanbul'dan, %77'sinde iki istasyondan, %95'inde üç kıtadaki üç istasyondan görülüyor.
- **Sonuç:** 28 günde üç röleyle bağlantı %95, en uzun kesinti 3,8 saat; bir röle bozulunca neredeyse aynı. Yalnız
  İstanbul'la %39. Kesinti süreleri, Lunar Pathfinder için yayımlanan değerlerle ortalamada 0,1 saat içinde uyuşuyor.
  Ayrıntı: `docs/LUNAR_RELAY.md`.

### Constellations ✓
- **Soru:** Aynı sayıda uyduyu nasıl dizersen kesinti en kısa olur?
- **Değiştirdiğin:** Uydu ve düzlem sayısı, düzlemler arası kayma (faz), yükseklik, eğim.
- **Gördüğün:** 3B yörüngeler, seçtiğin yerin zaman şeridi ve kapsama haritası.
- **Denetim:** Tek uydu ve tek yer, Ground stations ile aynı sonucu verir. Harita, seçilen noktadaki hassas hesapla
  uyuşur.
- **Kaba deneme:** İstanbul ve 12 uydu, 550 km: 3 düzlemde 20 dakika, 6 düzlemde 22–40 dakika kesinti. 1200 km'de
  6 düzlem, yalnız faza göre 10 ile 39 dakika arasında değişiyor. Modülün asıl konusu bu yüzden faz.
- **Sonuç:** Kaba deneme doğrulandı: 12 uyduyla kesinti yalnız kaymayı değiştirerek 39'dan 10 dakikaya iniyor, tek
  düzlemde 11,9 saat. Yeni bulgu: 28 dizilişin 12'sinde iki uydu aynı anda aynı noktadan geçiyor; sayfa bunları işaretler
  ve önermez. Sonuçlar Ground stations, Seul için yayımlanmış bir grup ve Iridium'un yüksekliğiyle uyuşuyor.
  Ayrıntı: `docs/CONSTELLATIONS.md`.

### Görevler ✓
- **Connect the Moon:** Bir arızaya rağmen hedeflenen hizmeti en az uydu ve istasyonla sağla. %99 hedefi,
  denenen üç istasyonla bile tutmuyor. Eşik, çözülebilir olduğu gösterildikten sonra konur.
  - *Sonuç:* %99 tutuyor, ama doğru üç istasyonla: 3 röle ile İstanbul, Bogotá ve Sidney %99,99 veriyor. İki röle ya
    da iki istasyon yetmiyor. İstanbul, Los Angeles ve Sidney %95,3'te kalıyor.
- **Save the Mars Mission:** 10 günlük gecikme Mission Builder'da zaten var ve kolay: toplam 6,09'dan 6,25 km/s'ye
  çıkıyor. 30 günlük gecikme 6,83 km/s ile daha iyi bir bulmaca.
  - *Sonuç:* Roket ve kütle sınırlarını birlikte yalnız 31 Ocak–6 Şubat 2034 varışları karşılıyor.
- **Land Near Shackleton:** Landing simulator'a hedefe en fazla 500 m hata ve iniş boyunca bağlantı koşulu eklenir.
  - *Sonuç:* Dünya, kutuptan ayın yalnız %38'inde yeterince yüksekte ve yalnız yakın yüzden gelirken iniş boyunca
    görünüyor. Son 500 metre elle uçuluyor. Ayrıntı: `docs/CHALLENGES.md`.

**Sürümden sonra mola:** Uygulamayı birkaç öğrenci denesin. Takıldıkları yerler 1.5 ve 1.6'yı belirlesin.

## 5. Sürüm 1.5 · Uçuş deneyleri

### Atmospheric entry ✓
- **Soru:** Eve dönerken ne kadar dik girmelisin?
- **Değiştirdiğin:** Giriş açısı, hız, kapsülün ağırlığı ve burun yarıçapı.
- **Gördüğün:** Üç uçuş yan yana: yavaşlama, ısınma ve düşülen yer.
- **Denetim:** Hava yokken sürükleme ve ısınma sıfırdır. Sonuç, bilinen yaklaşık çözümle ve bir gerçek kapsül
  uçuşunun yayımlanmış değerleriyle karşılaştırılır.
- **Kaba deneme:** Alçak yörüngeden 1,5° ile giriş 8,5 g, 12° ile giriş 35 g. Ama toplam ısı sığ girişte 2,4 kat
  fazla. Ay'dan dönüşte 3° ile giren kapsül atmosferden geri çıkıyor, 6° 11 g, 12° ise 58 g veriyor.
- **Sonuç:** Kaba deneme büyük ölçüde doğrulandı: 1,5° 8,6 g, 12° 36,3 g, ısı 2,4 kat. Ay'dan dönüşte 6° 7,9 g, 12° 59 g.
  Ay'dan dönen kapsül için güvenli aralık yalnız 5,6° ile 6,3° arası. Stardust kapsülünün gerçek uçuşuyla %15 içinde
  uyuşuyor. Ayrıntı: `docs/ATMOSPHERIC_ENTRY.md`.

### Asteroid deflection ✓
- **Soru:** Bir asteroidi ne kadar erken itmelisin?
- **Değiştirdiğin:** İtme zamanı, hız değişimi; sonra çarpan aracın kütlesi ve hızı.
- **Gördüğün:** İki yörünge ve Dünya'nın yanından geçiş. Senaryonun hayalî olduğu ekranda yazar.
- **Dayandığı hesap:** Mars arrival'daki hedef düzlemi yaklaşımı.
- **Denetim:** Sıfır itme ilk yörüngeyi verir. Çarpma deneyi, DART görevinin yayımlanmış sonucuyla sınanır.
- **Kaba deneme:** Saniyede 1 cm'lik itme 1 ay önce 26 km, 1 yıl önce 1.100 km, 10 yıl önce 9.200 km kaydırıyor.
  Sonuncusu Dünya'nın yarıçapının 1,4 katı.
- **Sonuç:** Dünya'nın çekimi yüzünden kaydırma, yarıçapı değil 10.900 km'yi aşmalı. 1 cm/s 5 yıl önce yetmiyor, 1,2 cm/s 8 yıl
  önce asteroidi 2.027 km açıktan geçiriyor. En iyi an, Güneş'e en yakın geçiş. DART'ın yayımlanmış sonucu tutuyor.
  Ayrıntı: `docs/ASTEROID_DEFLECTION.md`.

### Launch to orbit ✓
- **Soru:** Roket neden dümdüz yukarı gitmiyor?
- **Değiştirdiğin:** Eğilme zamanı ve açısı, kademeler, yük.
- **Gördüğün:** İki uçuş yan yana: yükseklik, hız, havanın baskısı ve ulaşılan yörünge.
- **Denetim:** Yerçekimi ve hava kapalıyken roket denklemiyle uyuşur. Atılan kademe bir kez düşülür.
- **Kaba deneme:** Aynı roket 1° eğilince yörünge hızına ulaşıyor, 2° eğilince geri düşüyor.
- **Sonuç:** Örnek roket 2,5° eğilince yörüngeye giriyor. Dümdüz gidince 4.738 km'ye çıkıp geri düşüyor. Yalnız 2,4° ile 2,6° arası
  çalışıyor. Apollo 11'in ilk kademesiyle %10 içinde uyuşuyor. Ayrıntı: `docs/LAUNCH.md`.

## 6. Sürüm 1.6 · Uydunun kendisi

### Earth observation ✓
- **Soru:** Uydun İstanbul'u ne zaman ve ne kadar net çekebilir?
- **Değiştirdiğin:** Yükseklik, kamera, yana bakma açısı, geçiş saati, istasyonlar.
- **Gördüğün:** Yerde çekilen şerit, aydınlık geçişler, belleğin dolup boşalması.
- **Denetim:** Odak uzaklığı iki katına çıkınca piksel yarıya iner. Üretilen veri; saklanan, indirilen ve kaybolanın
  toplamına eşittir.
- **Kaba deneme (500 km, 60 gün):** 30° yana bakabilen uydu İstanbul'u 18 gün çekebiliyor, en uzun bekleme 5 gün.
  45° ile 32 gün. Tek uyduyla "her gün" sözü verilemez. 1 m ayrıntı için ayna en az 34 cm olmalı.
- **Sonuç (510 km, 30 gün):** 30° ile 10 gün, 45° ile 15 gün; en uzun bekleme 5 gün. 560 km'de uydu günde 15 tur atıp hep aynı
  yerlerden geçiyor ve İstanbul'u hiç göremiyor. Yalnız İstanbul istasyonuyla verinin üçte ikisi kayboluyor.
  Ayrıntı: `docs/EARTH_OBSERVATION.md`.

### Pointing ✓
- **Soru:** Uydu hedefe zamanında dönebilir mi?
- **Değiştirdiğin:** Uydunun ağırlığı, tekerlerin gücü, dönüş açısı; sonra kontrol ayarları.
- **Gördüğün:** Dönen uydu, yönelim hatası, tekerlerin dolması ve kaçan çekimler.
- **Denetim:** Dış etki yokken açısal momentum ve enerji korunur.
- **Kaba deneme:** 60°'lik dönüş küçük bir uyduda 20 saniye, güçsüz tekerli büyük bir uyduda 92 saniye. İstanbul
  çekimi için fırsat ise yaklaşık bir dakika.
- **Sonuç:** Küçük uydu 60°'yi 27 saniyede dönüyor ve 6 çekimin 6'sını yapıyor. Güçsüz tekerli büyük uydu 216 saniyede dönüyor
  ve 2 çekim yapabiliyor. Fazla sert kontrol 4 çekimi bulanıklaştırıyor. Ayrıntı: `docs/POINTING.md`.

### Spacecraft budget ✓
- **Soru:** Bir parçayı değiştirince uydunun tamamı ne kadar değişir?
- **Değiştirdiğin:** Anten, kamera, güç ihtiyacı, yakıt.
- **Gördüğün:** Kütle ve güç dağılımı, önceki tasarımla fark ve hangi sayının girdi, tahmin ya da hesap olduğu.
- **Dayandığı hesap:** Eclipse & power, Link budget ve Pointing.
- **Denetim:** Hesap yakınsamazsa sonuç geçersiz sayılır ve kalan fark yazılır. Aynı pay iki kez eklenmez.
- **Sonuç:** Örnek uydu 164 kg. Kameraya eklenen 1 kg, uydunun tamamını 1,9 kg ağırlaştırıyor. Kamera kuralı tek bir gerçek
  kameradan geliyor ve başka bir gerçek kamerayla sınanıyor. Ayrıntı: `docs/SPACECRAFT_BUDGET.md`.

### Görev ✓
- **Rescue in Orbit:** Docking ile batarya hesabı aynı saatte çalışır. Enerji bitmeden hedefe yanaş.
  - *Sonuç:* Yalnız 64–67 km aşağıdan başlamak bütün koşulları sağlıyor. Daha yakını bataryayı, daha uzağı yakıtı bitiriyor.

## 7. Sürüm 2.0 · Hepsi tek görevde ✓

Mission Builder iki hazır görevle açılır: **İstanbul'u gözleyen uydu** ve **Ay'ın güney kutbuyla bağlantı**.
Bugünkü Mars görevi de yerinde kalır.

1. Kullanıcı gereksinimleri yazar: hedef yer, en uzun kesinti, ayrıntı, kütle sınırı.
2. Bir tasarımı kopyalar ve tek bir şeyi değiştirir. Eskiyen sonuçlar hemen işaretlenir.
3. Tablo her gereksinim için hedefi, sonucu, kalan payı ve durumu gösterir: sağlandı, sağlanmadı, değerlendirilemedi.
4. "Find the best" küçük bir aralığı tamamen tarar ve denediği en iyi tasarımı açar.
5. Görev, bilgisayardaki bir dosyaya kaydedilir ve yeniden açılır. Rapor yazdırılabilir bir sayfadır.

**v2.0 olmuştur, eğer:** Anteni küçülttüğünde hangi gereksinimin neden bozulduğu tek ekranda görünüyorsa, internet
olmadan yeniden açılan görev aynı sayıları veriyorsa ve eksik bir hesap asla "sağlandı" görünmüyorsa.

**Sonuç:** Üçü de sağlandı. İstanbul uydusunun anteni 20'den 10 cm'ye inince hız 485'ten 122 Mbit/s'ye düşüyor, kameranın
ürettiği 945 Gbit'in yalnız 525'i iniyor ve "3 saatte yere ulaşsın" gereksinimi bozuluyor. Diğer üçü yerinde kalıyor. "Find the
best" 294 tasarım deneyip 164 kg'lık uydu yerine 136 kg'lık bir uydu buluyor. Ay görevinde üç röle yerine ikisi yetiyor.
Ayrıntı: `docs/MISSION_BUILDER.md`.

## 8. v2.0'dan sonra

**Uygulamaya iyi uyanlar:** Solar sailing, Orbital refueling, Space debris evolution, Artificial gravity, What if?
(Ay'ın kütlesini değiştir), Build your solar system.

**Ayrı düşünülmesi gerekenler:** Space elevator, Interstellar travel, Relativistic flight, Exoplanets, Pulsar
navigation, Binary stars. Güzel konular, ama uygulamanın "gerçek görev" kimliğinden uzaklar.

**İleri yöntemler:** NSGA-II gibi yöntemler, küçük taramanın yetmediği somut bir problem çıkınca eklenir.

**Mevcut iş listesinden:**

| İş | Yeri |
|---|---|
| Ay'dan kalkış ile yanaşmayı birleştirmek | 2.0 sonrası; Rescue in Orbit yalnız yanaşmayı ve bataryayı birleştirdi |
| Ömür hesabına daha iyi atmosfer | 2.0 sonrası; bugün sakin, ortalama ve etkin Güneş seçilebiliyor |
| Halo veya NRHO'ya varan uçuş | 2.0 sonrası; röle için şart değil |
| Navigasyon ve TV uyduları için SGP4 | 2.0 sonrası |
| Sonlu uzaklıkta kalkış ve varış durumları | 2.0 sonrası |
| Kalman filtresi, daha iyi istasyon koruma | 2.0 sonrası |
| GitHub deposunun adını değiştirmek | İstediğin zaman |

## 9. Her modülde izlenecek yol

1. **Dene:** Soruyu tek cümleyle yaz, kaba hesapla cevabın ilginç olup olmadığına bak.
2. **Hesapla:** Python çekirdeğini yaz, bilinen bir sonuçla sına.
3. **Göster:** Ekran, animasyon, On board görünümü (uygunsa), **?** rehberi ve matematik bölümü.
4. **Denetle:** Bütün testler, telefon ve açık tema, web ve masaüstü derlemesi, belgeler.
5. **Kullan:** Sen denersin. Takıldığın yer düzelmeden sıradakine geçilmez.

Yayımlama yalnızca senin onayınla yapılır.

## 10. Bilinmesi gereken riskler

- **Menü kalabalıklaşır.** Dünya grubu 6 modülden 11'in üstüne çıkar. 1.6 ile altıncı bir grup açıldı: *The satellite itself*.
  Eclipse & power, Link budget, Earth observation, Pointing, Spacecraft budget ve Mission Builder orada.
- **Kaydetme için karar gerekir.** Karar yazıldı (`DECISIONS.md`): hesap ve sunucu yok, görev yalnızca
  kullanıcının kendi dosyasına kaydedilir.
- **Uydu ve roket sayıları uydurulamaz.** Kütle oranları yayımlanmış kaynaklardan gelir. Kaynağı olmayan sayı
  kullanıcı girdisi olur. Örnek roket "eğitim roketi" diye adlandırılır.
- **Ay yörüngeleri zamanla kayar.** Birkaç günlük hesap, yörüngenin aylarca kararlı kalacağını kanıtlamaz. Orbit
  gallery'deki 120 günlük inceleme burada da kullanılır.
- **Haritalar ağır olabilir.** Uydu, nokta ve zaman sayısı hesaptan önce sınırlanır.
- **Buradaki sayılar kaba denemedir.** Fikirleri elemek için hesaplandı. Uygulamaya girecek sayılar test edilmiş
  hesaptan gelir.

## 11. Sıradaki adım

1. İnternet sürümü yayında: <https://trajectarium.app>. Sen ve birkaç öğrenci deneyin. Takıldığınız
   yerler düzelsin.
2. Railway'deki deneme 26 Ocak 2027'de biter. Ondan önce ücretsiz plana geçilsin.
3. İstersen GitHub deposunun adı da Trajectarium olsun.
4. Sonraki konu 8. bölümden seçilsin.

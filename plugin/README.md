# KentOS modül eklentisi

*Read this page in [English](#english).*

KentOS, bir kurumun uygulamalarını kendi sunucularına kuran, güncelleyen ve yedekleyen bir kontrol panelidir. Yalnız **modül** kurar: sürümü sabit bir imaj ve uygulamanın neye gerek duyduğunu anlatan `kentos.module.json` dosyası. Bu Claude Code eklentisi modülleri hazırlar.

| Beceri | Ne yapar |
| --- | --- |
| `/kentos-module:create` | Bir fikirden yeni bir uygulama yazar. İşinizi sorar, bir plan gösterir, oturumu, rolleri, listesi ve denetim kaydı hazır olan bir başlangıç uygulamasından yola çıkar ve sonucu çalışırken gösterir. |
| `/kentos-module:convert` | Var olan bir uygulamayı modüle çevirir. Uygulamanın hangi dilde yazıldığı fark etmez. Bir modülün yeni sürümünü de hazırlar, kurulmayan ya da başlamayan bir modülün sorununu bulur. |
| `/kentos-module:catalog` | Birden çok modülü bir katalogda toplar ve bir web sitesinde yayımlamaya hazırlar. |

Eklenti her modülü panelin kurallarına göre gözden geçirir. Docker varsa modülü bilgisayarınızda KentOS'un sınırlarıyla da dener: root yetkisi ve kabuk olmadan, salt okunur dosyalarla, sınırlı bellekle ve kapalı bir ağda.

## Kurulum

Claude Code içinde bir kez:

```text
/plugin marketplace add mcihad/kentos-module
/plugin install kentos-module@kentos
```

Sonraki sürümler için terminalde `claude plugin update kentos-module@kentos` yazın ve yeni bir oturum açın.

## Örnekler

Boş bir klasörde ya da uygulamanızın klasöründe Claude Code'u açın ve ne istediğinizi yazın:

- "KentOS için bir izin takip modülü yaz. Çalışanlar izin istesin, amirleri onaylasın."
- "Bu uygulamayı KentOS modülüne çevir."
- "Modülümün yeni sürümünü hazırla ve güncellemeyi eski verilerle dene."
- "Modülüm KentOS'ta başlamıyor. Nedenini bul."
- "Bu klasördeki modüllerden bir katalog hazırla."

Eklenti yalnız kodun yanıtlamadığı şeyleri sorar, hepsini bir kez ve kendi önerisiyle birlikte.

## Gerekenler

- **Claude Code:** Eklenti orada denendi. Bilgisayarınızdaki klasörle ve Docker ile çalıştığı için Claude'un sohbet ekranı ona uygun değildir.
- **KentOS programı ya da denetleyici, isteğe bağlı:** Modülün dosyasını panelin kurallarıyla tam olarak denetler. İkisi de yoksa Claude kuralları tek tek kendisi karşılaştırır ve bunu raporunda söyler. Denetleyiciyi [bu deponun sayfasındaki](https://github.com/mcihad/kentos-module#denetleyici) gibi kendiniz edinirsiniz.
- **Docker:** İmajı oluşturmak ve modülü denemek için. Docker yoksa dosyalar yine yazılır, ama modül denenmemiş olur. Eklenti bunu raporunda söyler.
- **Go:** Yalnız yeni bir uygulamayı Docker olmadan da çalıştırmak ve sınamak için.

## Eklenti neler yapar

Eklenti yalnız yazılardan oluşur: talimatlar ve Claude'un projenize yazdığı örnek dosyalar. İçinde betik, program, kanca (hook) ya da MCP sunucusu yoktur. Hesap ve anahtar istemez, kullanım bilgisi toplamaz.

- **Yazar:** Yalnız çalıştığınız klasöre. Deneme için `kentos.trial` klasörünü oluşturur. Bu klasör denemenin parolalarını içerir ve Git onu yok sayar.
- **Çalıştırır:** Kendisi hiçbir şey. Claude, Docker'ı ve kullandığınız dilin araçlarını çalıştırır, örneğin `go test`. Bilgisayarınızda varsa `kentos` programını ya da denetleyiciyi de çalıştırır. Bunların hepsi için Claude Code'daki izin ayarlarınız geçerlidir.
- **İndirir:** Eklentinin kendisi hiçbir şey indirmez. Docker imajları `docker.io`, `gcr.io`, `ghcr.io` ve `mcr.microsoft.com` adreslerinden alır, dilinizin paket yöneticisi de uygulamanızın paketlerini kendi kaynağından.
- **Gönderir:** Hiçbir şey. Yalnız `npm audit` gibi bir araç, uygulamanızın paketlerinde bilinen bir güvenlik açığı olup olmadığını kendi kaynağına sorar.
- **Açar:** Deneme sırasında, yalnız kendi bilgisayarınızdan ulaşılan bir kapı (`127.0.0.1:8080`).
- **Yayımlar:** Siz onaylamadan hiçbir şey. Kodunuzu göndermez, imaj yüklemez, sürüm çıkarmaz.

## Diller

Yeni uygulamalar için başlangıç uygulaması Go ile yazılmıştır. Go, Rust, Node.js, Next.js, Python, .NET ve Java için, bir de yalnız sayfalardan oluşan uygulamalar için denenmiş şablonlar vardır. Hepsinin imajı kabuksuzdur ve root yetkisi istemez. PHP önerilmez, çünkü resmî imajı kabuk içerir. Yine de kurulabilir; panel bu riski yöneticiye gösterir.

## Sorun giderme

| Ne oluyor | Ne yapmalı |
| --- | --- |
| `Cannot connect to the Docker daemon` | Docker'ı başlatın. |
| `port is already allocated` | Claude'dan denemeyi başka bir kapıyla yeniden hazırlamasını isteyin. |
| Panel modülü kabul etmiyor ya da modül başlamıyor | Panelin iletisini yapıştırıp nedenini sorun. Önce eklentiyi güncelleyin, çünkü yeni bir KentOS yeni kurallar getirebilir. |
| Eklentinin eski sürümü çalışıyor | `claude plugin update kentos-module@kentos` yazın ve yeni bir oturum açın. |

Soruları ve hataları [GitHub'da](https://github.com/mcihad/kentos-module/issues) yazabilirsiniz.

## Lisans

[MIT](LICENSE). Becerilerin projenize kopyaladığı dosyaları lisans metnini eklemeden de kullanabilirsiniz. Kendi uygulamanızın lisansını siz seçersiniz.

## English

KentOS is a control panel with which an institution installs, updates, and backs up applications on its own servers. It installs only **modules**: an image with a fixed version, and the file `kentos.module.json`, which says what the application needs. This plugin for Claude Code makes these modules. It speaks your language. The texts that people see in a module are Turkish, because KentOS is made for institutions in Türkiye.

| Skill | What it does |
| --- | --- |
| `/kentos-module:create` | Writes a new application from an idea. It asks about your work, shows a plan, begins with a starter that already has sign-in, roles, a list, and an audit, and shows the result while it runs. |
| `/kentos-module:convert` | Turns an existing application into a module, in whatever language it is written. It also prepares a new version of a module, and finds out why one does not install or start. |
| `/kentos-module:catalog` | Collects several modules into a catalog, and prepares it for a web site. |

The plugin goes through every module with the rules of the panel. If Docker is there, it also tries the module on your computer under the limits of KentOS: without root and without a shell, with read-only files, limited memory, and a closed network.

**Install** it once in Claude Code:

```text
/plugin marketplace add mcihad/kentos-module
/plugin install kentos-module@kentos
```

**Examples.** Open Claude Code in an empty folder, or in the folder of your application, and write what you want:

- "Write a KentOS module for leave requests. Employees ask for leave, and their superiors approve it."
- "Turn this application into a KentOS module."
- "Prepare a new version of my module, and try the update with old data."
- "My module does not start on KentOS. Find out why."
- "Make a catalog from the modules in this folder."

**It needs** Claude Code, where it was tried, because it works with the folder on your computer. Docker builds and tries the module. Without it, the files are still written, but not tried, and the report says so. Go is needed only to run a new application without Docker. The program of KentOS or [the checker](https://github.com/mcihad/kentos-module#english), which you get yourself, checks the file completely. Without both, Claude compares the rules one by one, and says so in its report.

**What the plugin does.** It consists only of texts: instructions, and examples of files that Claude writes into your project. It has no script, no program, no hook, and no MCP server. It asks for no account and no key, and collects nothing about you.

- **It writes** only into the folder in which you work. For the trial, it creates the folder `kentos.trial`, which contains the passwords of the trial and which Git ignores.
- **It runs** nothing itself. Claude runs Docker and the tools of your language, such as `go test`, and also the program of KentOS or the checker, if you have one. Your permission settings in Claude Code apply to all of this.
- **It downloads** nothing itself. Docker gets images from `docker.io`, `gcr.io`, `ghcr.io`, and `mcr.microsoft.com`, and the package manager of your language gets the packages of your application from its own source.
- **It sends** nothing. Only a tool such as `npm audit` asks its own source whether the packages of your application have known weaknesses.
- **It opens** one port during a trial, which only your own computer reaches (`127.0.0.1:8080`).
- **It publishes** nothing without your yes: no push, no image in a registry, no release.

**If something fails:** if Docker does not answer, start it. If a port is already in use, ask for the trial with another one. If the panel refuses a module, update the plugin, paste the message, and ask for the reason. Write other questions and mistakes [on GitHub](https://github.com/mcihad/kentos-module/issues).

**License:** [MIT](LICENSE). You may use the files that the skills copy into your project also without the text of the license. You choose the license of your own application.

# KentOS modülleri için araçlar

*Read this page in [English](#english).*

KentOS, bir kurumun uygulamalarını kendi sunucularına kuran, güncelleyen ve yedekleyen bir kontrol panelidir. Bu depo, KentOS modülü hazırlayanlar içindir.

| Klasör | İçinde ne var |
| --- | --- |
| [`plugin`](plugin) | Claude Code eklentisi: Bir fikirden yeni bir modül yazar, var olan bir uygulamayı modüle çevirir. Yalnız yazılardan oluşur, içinde çalışan bir dosya yoktur. |
| [`tools`](tools) | [Denetleyici](#denetleyici): Modülü KentOS olmadan denetler ve denemesini hazırlar. |
| [`templates`](templates) | Her dil için `Dockerfile` ve `kentos.module.json`, GitHub için iş akışları |
| [`starter`](starter) | Go ile yazılmış, oturumu ve rolleri hazır olan başlangıç uygulaması |
| [`schemas`](schemas) | `kentos.module.json` dosyasının şeması |

Eklentiyi Claude Code içinde bir kez kurarsınız:

```text
/plugin marketplace add mcihad/kentos-module
/plugin install kentos-module@kentos
```

Neler yaptığını [eklentinin kendi sayfası](plugin/README.md) anlatır.

## Denetleyici

Denetleyici, `kentos.module.json` dosyasına panelin kurallarını uygular ve modülü bilgisayarınızda KentOS'un sınırlarıyla başlatan dosyaları yazar. Eklentinin parçası değildir ve eklenti onu kendiliğinden indirmez. İsterseniz siz indirirsiniz: Bu depoyu klonlayın ya da GitHub'da "Code" düğmesinden ZIP olarak alın. Node.js 20 ya da yenisi yeter. Başka bir program başlatmaz ve ağa bağlanmaz.

```bash
node tools/kentos-module.mjs validate ../uygulamam
node tools/kentos-module.mjs trial ../uygulamam
node tools/kentos-module.mjs catalog ../moduller --name "Örnek modüller" --output index.json
```

- `validate` dosyayı, simgesini ve Dockerfile yolunu denetler, sonra yöneticinin onaylaması gereken riskleri sayar.
- `trial`, `kentos.trial` klasörünü yazar ve Docker komutlarını gösterir. Yanıtlar `settings.json` dosyasındadır.
- `catalog`, içindeki her klasörü bir modül sayar ve hepsini tek dosyada toplar.

Claude'a klasörün yerini söylerseniz modülünüzü bununla denetler.

`templates/github` içindeki iş akışları da denetleyiciyi kullanır. Onlar için `tools` klasörünü kendi deponuzda `.github/kentos` olarak kopyalayın.

## Lisans

[MIT](LICENSE)

## English

KentOS is a control panel with which an institution installs, updates, and backs up applications on its own servers. This repository is for people who make modules for it.

- [`plugin`](plugin) is the plugin for Claude Code. It contains only texts, and no file that runs.
- [`tools`](tools) is the checker. It applies the rules of the panel to `kentos.module.json`, and writes a trial for Docker with the limits of KentOS. It is no part of the plugin, and the plugin never loads it. Clone this repository if you want it, and run `node tools/kentos-module.mjs validate <folder>`, `trial <folder>`, or `catalog <folder>` with Node.js 20 or newer. It starts no other program and uses no network. Tell Claude where it lies, and Claude checks your module with it.
- [`templates`](templates), [`starter`](starter), and [`schemas`](schemas) are the files that the plugin shows as text. The workflows in `templates/github` expect a copy of `tools` in `.github/kentos` of your own repository.

The license is [MIT](LICENSE).

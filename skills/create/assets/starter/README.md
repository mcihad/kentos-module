# Talep Takip

Çalışanların taleplerini kaydeder ve durumlarını gösterir. Bir KentOS modülüdür: Kurumun KentOS paneli onu kurar, bir veritabanına bağlar ve günceller.

- Yöneticiler bütün talepleri görür ve kullanıcıları yönetir. Diğer kullanıcılar yalnız kendi taleplerini görür.
- Go ile yazılmıştır. Yalnız bir PostgreSQL veritabanı ister.

## Bilgisayarınızda çalıştırma

[Go](https://go.dev/dl/) ve Docker gerekir. Veritabanını bir kez başlatın:

```bash
docker run --detach --name talep-takip-db --publish 127.0.0.1:5432:5432 --env POSTGRES_PASSWORD=gelistirme postgres:18
```

Sonra tabloları hazırlayın ve uygulamayı başlatın. Adres http://localhost:8080 olur:

```bash
export DATABASE_URL='postgres://postgres:gelistirme@localhost:5432/postgres'
ADMIN_LOGIN=yonetici ADMIN_PASSWORD=gelistirme-parolasi go run ./cmd/app migrate
go run ./cmd/app serve
```

`PORT` başka bir kapı seçer.

## Testler

Her test kendi boş veritabanını oluşturur ve sonunda siler:

```bash
TEST_DATABASE_URL="$DATABASE_URL" go test ./...
```

## Kodun yapısı

| Klasör | İçinde ne var |
| --- | --- |
| `cmd/app` | Program: `migrate` tabloları hazırlar, `serve` sayfaları sunar. Ayarları ortamdan okur. |
| `internal/store` | Veritabanı: bütün SQL ve kimin neyi görebileceği |
| `internal/store/migrations` | Tablolar. Yayımlanmış bir dosya değişmez, her değişiklik için yeni bir dosya eklenir. |
| `internal/web` | Sayfalar, formlar ve oturum |
| `internal/jobs` | Arka planda ve her gece yapılan işler |
| `internal/mail` | E-posta gönderimi |
| `internal/files` | Yüklenen dosyalar: denetimi, deposu ve indirilmesi |
| `kentos.module.json` | Modülün neye gerek duyduğu ve nasıl çalıştığı |

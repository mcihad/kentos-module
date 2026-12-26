# Turkish texts, letters, and numbers

Everything here was tried with Go 1.27, Node.js 24, Python 3.14, Java 25, PostgreSQL 19, MySQL 9.7, and MariaDB 12.3.

## Letters

Turkish has two letters where English has one: `ı I` and `i İ`. The usual functions therefore turn "IŞIK" into "işik", and "istanbul" into "ISTANBUL".

| | For texts that people read |
| --- | --- |
| Go | `strings.ToUpperSpecial(unicode.TurkishCase, s)`, `strings.ToLowerSpecial(unicode.TurkishCase, s)` |
| JavaScript | `s.toLocaleUpperCase("tr")`, `s.toLocaleLowerCase("tr")` |
| Python | `s.translate({ord("i"): "İ", ord("ı"): "I"}).upper()`, `s.translate({ord("I"): "ı", ord("İ"): "i"}).lower()` |
| Java | `s.toUpperCase(Locale.of("tr", "TR"))` |
| .NET | `s.ToUpper(CultureInfo.GetCultureInfo("tr-TR"))` |
| PostgreSQL | `upper(s COLLATE "tr-x-icu")` |

- **Names for machines are the opposite:** codes, names of files, keys, and names of users must never use the Turkish rules, because "TITLE" then becomes "tıtle". Use `Locale.ROOT` in Java and `ToUpperInvariant` in .NET, and allow only `a-z`, `0-9`, and a few signs in the name of a user.
- **Search:** compare without marks and without the difference between large and small letters. The starter has the SQL function `plain()` for this. In MySQL, `utf8mb4_tr_0900_ai_ci` finds "IŞIK" for "ışık", but not for "isik".

## Order

`Ç` comes after `C`, `I` before `İ`, and `Ö` after `O`. Without a rule, they all come after `Z`.

| | Order |
| --- | --- |
| PostgreSQL | `ORDER BY name COLLATE "tr-x-icu"` |
| MySQL | `ORDER BY name COLLATE utf8mb4_tr_0900_ai_ci` |
| MariaDB | `ORDER BY name COLLATE utf8mb4_uca1400_turkish_ai_ci` |
| JavaScript | `names.toSorted((a, b) => a.localeCompare(b, "tr"))` |
| Java | `Collator.getInstance(Locale.of("tr", "TR"))` |

Let the database sort, because it also cuts the pages.

## Time and numbers

- Store a moment as `timestamptz`, and show it as `25.12.2026 18:45` with `TZ=Europe/Istanbul`. Store a day without a time as `date`, such as the first day of a leave.
- A day begins at midnight in Istanbul, not in UTC: `date_trunc('day', created_at, 'Europe/Istanbul')`.
- The week starts on Monday.
- People write `1.234,56` and `₺1.234,50`. Read both forms from a form, and store money as `numeric(15,2)`, never as a floating-point number.
- Holidays that follow the moon move every year. Let somebody enter them, and do not put a list into the code.

## Numbers with check digits

They find a typing mistake, but do not say that the number exists. Ask first whether the application needs them at all, see [personal data](application.md#personal-data).

```js
// The identity number. A valid one for tests is 10000000146.
const isIdentityNumber = (text) => {
  if (!/^[1-9]\d{10}$/.test(text)) return false
  const d = [...text].map(Number)
  const odd = d[0] + d[2] + d[4] + d[6] + d[8]
  const even = d[1] + d[3] + d[5] + d[7]
  return (((odd * 7 - even) % 10) + 10) % 10 === d[9] && (odd + even + d[9]) % 10 === d[10]
}

// The tax number. A valid one for tests is 1234567890.
const isTaxNumber = (text) => {
  if (!/^\d{10}$/.test(text)) return false
  const d = [...text].map(Number)
  let sum = 0
  for (let i = 0; i < 9; i++) {
    const x = (d[i] + 9 - i) % 10
    sum += x === 9 ? 9 : (x * 2 ** (9 - i)) % 9
  }
  return (10 - (sum % 10)) % 10 === d[9]
}

// The number of a bank account. A valid one for tests is TR33 0006 1005 1978 6457 8413 26.
const isIBAN = (text) => {
  const s = text.replaceAll(" ", "")
  return /^TR\d{24}$/.test(s) && BigInt(s.slice(4) + "2927" + s.slice(2, 4)) % 97n === 1n
}
```

## Words

Use the same word for the same thing on every page. The starter has these:

| Use | For |
| --- | --- |
| Ekle, Kaydet, Sil, Vazgeç, Ara | Buttons |
| Oturum aç, Oturumu kapat | Signing in and out. Never "giriş yap" or "login" beside them |
| Kullanıcı, Yönetici, Yetki, Parola | People and their rights. Never "şifre" beside "parola" |
| "Kayıt eklendi.", "Değişiklik kaydedildi." | After something worked |
| "Henüz talep yok." | An empty list, with the button that adds the first one |

- Say "siz". A message says what happened and what to do next, without a code or an English word: not "Hata: 409 Conflict", but "Siz düzenlerken başka biri bu kaydı değiştirdi. Kaydı yeniden açın ve değişikliğinizi yineleyin."
- Write only the first word of a title or button with a capital letter: "Yeni talep", not "Yeni Talep".
- Say "kurum" and "birim" instead of the kind of one institution, because others install the module too.

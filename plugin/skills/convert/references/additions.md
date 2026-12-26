# What the images without a system do not contain

Take only what the application really needs. All of this is copied from another stage while the image is built, so the last image still has no shell and no package manager. Every example was tried under the limits of KentOS.

## Fonts

Whoever draws text needs a font: PDF files, pictures, charts, captchas. Without one, the text is missing, or every letter is the same empty box. The image for Java has fonts already.

```dockerfile
FROM debian:trixie-slim AS fonts
RUN apt-get update && apt-get install --yes --no-install-recommends fonts-dejavu-core
```

In the last stage:

```dockerfile
COPY --from=fonts /usr/share/fonts/truetype/dejavu /usr/share/fonts/dejavu
COPY fonts.conf /etc/fonts/fonts.conf
```

- [`fonts.conf`](files/more.md) tells programs where the fonts are, for example `sharp` in Node.js. Its cache lies in `/tmp`, so name `/tmp` in `temporary`.
- DejaVu contains all Turkish letters. If the application names another font, such as Arial, take `fonts-liberation`, which has the same widths, or put the own font files into the repository.
- .NET: use `SkiaSharp` with the package `SkiaSharp.NativeAssets.Linux.NoDependencies`. `System.Drawing` does not work on Linux.
- Look at a real picture or PDF during the trial, with the letters `ğ`, `İ`, and `ş`.

## Libraries of the system

A package that loads a library of the system, such as `python-magic`, stops with `cannot open shared object file`. Take the files of its Debian package. The last images are Debian 13 (trixie) too, so they fit.

```dockerfile
FROM debian:trixie-slim AS system
RUN apt-get update && cd /tmp && apt-get download libmagic1t64 libmagic-mgc \
 && mkdir /system && for package in *.deb; do dpkg-deb --extract "$package" /system; done
```

In the last stage: `COPY --from=system /system /`.

- `apt-get download` does not load what a package depends on. If another file is missing, add its package too: https://packages.debian.org shows which one contains it.
- Look first for a variant that brings its library: `psycopg[binary]` instead of `psycopg2`, `sharp`, `Pillow`, `lxml`, and `numpy` contain theirs.
- The images of .NET are Ubuntu 24.04, so use `ubuntu:noble` in the first line there.

## Programs

Programs that the application starts, such as `pdftotext` or `ffmpeg`, come with every library that they load:

```dockerfile
FROM debian:trixie-slim AS programs
RUN apt-get update && apt-get install --yes --no-install-recommends poppler-utils
# /lib is a link to /usr/lib in every image of Debian.
RUN mkdir /found && for program in /usr/bin/pdftotext; do \
      for file in $program $(ldd $program | grep -o '/[^ ]*' | sed 's|^/lib|/usr/lib|'); do \
        cp --parents --dereference --update "$file" /found; \
      done; \
    done
```

In the last stage: `COPY --from=programs /found /`.

- `ldd` finds only libraries. A program with files of its own, such as ImageMagick, needs its folders below `/usr/lib` and `/etc` too.
- Start it in the code with a list of arguments: `execFile("pdftotext", [input, output])`, never `exec("pdftotext " + input)`. There is no shell, and a file name from outside could run commands. What a pipe did, such as `| head`, the code now does with the output.
- LibreOffice, Chrome (Puppeteer, Playwright), and `wkhtmltopdf` start with shell scripts or need hundreds of files. First look for a library that does the same, such as one that writes PDF files itself. If there is none, make them a process of their own with their own `image`, and ask for the privilege `shell`. The rest of the module then stays in an image without one. Chrome also needs `--no-sandbox` and `sharedMemoryMb`.

## Turkish locale

Only programs in C and Python's `locale` need it. Node.js, Java, and .NET (`-extra`) have the Turkish rules themselves.

```dockerfile
FROM debian:trixie-slim AS locale
RUN apt-get update && apt-get install --yes --no-install-recommends locales \
 && mkdir -p /system/usr/lib/locale && localedef --no-archive -i tr_TR -f UTF-8 /system/usr/lib/locale/tr_TR.utf8
```

In the last stage: `COPY --from=locale /system /`.

Do not set `LANG=tr_TR.UTF-8` for the whole application without need. In Turkish, `I` becomes `ı`, and code that changes names to small letters then finds nothing any more.

## Time zones

The images contain the time zones, except the smaller ones of .NET without `-extra`. `"TZ": { "value": "Europe/Istanbul" }` in `env` changes the local time of the process.

## Certificates

The images contain the certificates of the public authorities. A mail server or an API of an institution often has a certificate of the institution's own authority. The connection then ends with a message such as `UNABLE_TO_VERIFY_LEAF_SIGNATURE` or `certificate signed by unknown authority`. Never turn the check off. Let the administrator enter the certificate of the authority instead:

```json
{
  "env": {
    "CA_CERTIFICATE": {
      "ask": {
        "title": "Kurumun kök sertifikası", "type": "multiline", "optional": true,
        "description": "Bağlanılan sunucunun sertifikasını kurum kendisi imzaladıysa kurumun kök sertifikası (PEM). Yoksa boş bırakın."
      }
    }
  }
}
```

The program adds it to the public ones if the variable is not empty:

| Language | Code |
| --- | --- |
| Node.js 24 | `tls.setDefaultCACertificates([...tls.getCACertificates(), process.env.CA_CERTIFICATE])` before the first connection |
| Python | `context = ssl.create_default_context(); context.load_verify_locations(cadata=os.environ["CA_CERTIFICATE"])` |
| Go | `pool, _ := x509.SystemCertPool(); pool.AppendCertsFromPEM([]byte(os.Getenv("CA_CERTIFICATE")))` |
| Java with Spring | A bundle, which may be empty: `spring.ssl.bundle.pem.institution.truststore.certificate=${CA_CERTIFICATE}`. The client names it, such as `spring.mail.ssl.bundle=institution`. |

## Private packages

An image is built where only the internet is certain. So look for addresses of the institution in `.npmrc`, `pip.conf`, `nuget.config`, `settings.xml`, `GOPRIVATE`, and `.cargo/config.toml`. If there are any:

- Build the image in the CI of the institution, which reaches them, and publish it with `image`. Do not use `build`.
- Give the CI the access key as a secret of the build: `RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci`. A key in `ARG`, `ENV`, or a copied file stays readable in the image for everybody.

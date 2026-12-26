---
name: catalog
description: >-
  Collects several KentOS modules into a catalog and publishes it as static files, so an institution adds one address to
  its KentOS and then sees every module and every new version. Use when somebody has more than one module, wants to offer
  modules to others, or asks for a catalog ("modül kataloğu oluştur", "modüllerimizi yayımla", "modülü kataloğa ekle",
  "index.json hazırla"). To turn an application into a module, use the skill convert first.
---

# A catalog of KentOS modules

A catalog is one file, `index.json`, on a web site. It contains the `kentos.module.json` and the icon of every module. There is no program behind it, and no registry: the image of a module stays where its author published it.

## Rules

- **A published version never changes.** Another image or another manifest needs a new version, because the servers of an institution trust the number.
- A catalog holds only finished modules: each one names an `image`, best with its digest, never `build`.
- Do not remove a module that somebody uses. It leaves the list, and its installations get no new versions until it comes back. Its `id` never changes either.
- Write the texts of the catalog in Turkish. They say "kurum" and never name an institution.
- Publishing makes the file public. Ask the developer before you push, and before you turn on a web site.

## 1. The folder

Each module has a folder with its `id` as the name. Nothing else lies beside these folders, because every folder counts as a module.

```text
modules/
  basvuru-takip/
    kentos.module.json
    icon.svg
  arsiv/
    kentos.module.json
    icon.svg
site/
  index.json      written by the command below
```

Take `kentos.module.json` and the icon from the release of the module. The workflow of the skill `convert` has put the digest of the image into this file. In a file from the source code, add it yourself:

```bash
docker buildx imagetools inspect ghcr.io/example/basvuru-takip:2.4.1 --format '{{.Manifest.Digest}}'
```

Then write `"image": "ghcr.io/example/basvuru-takip:${version}@sha256:..."`.

## 2. Check and build

First [check each module](../convert/SKILL.md#6-check-the-file) as in step 6 of the skill `convert`, because the panel leaves out a module that is not valid. Repair a mistake at the source of the module, not only in the catalog.

If the program of KentOS is on this computer, it does everything at once, and writes nothing if one module is not valid. The checker for developers has the same command `catalog`:

```bash
kentos catalog build modules --name "Örnek modüller" --output site/index.json
```

Otherwise, build the file with `jq`. It has this form, and `icon` is a data address, or an empty text without an icon:

```json
{ "catalogVersion": 1, "name": "Örnek modüller", "modules": [{ "icon": "data:image/svg+xml;base64,...", "manifest": { "manifestVersion": 1 } }] }
```

For each module, this writes one entry. Take `image/png` or `image/webp` for such an icon:

```bash
mkdir -p site entries
base64 --wrap=0 modules/arsiv/icon.svg > entries/arsiv.txt
jq --rawfile icon entries/arsiv.txt '{icon: ("data:image/svg+xml;base64," + $icon), manifest: .}' modules/arsiv/kentos.module.json > entries/arsiv.json
```

At the end, this joins all entries:

```bash
jq --slurp '{catalogVersion: 1, name: "Örnek modüller", modules: .}' entries/*.json > site/index.json
```

- `name` is what an administrator sees in the list of catalogs.
- No `id` stands there twice. A catalog has at most 1000 modules and 20 MB.
- On macOS, `base64 --input` takes the place of `base64 --wrap=0`.
- `entries` is only for the build. Name it and `site` in `.gitignore`.

Then compare with the published file. For each module whose content changed, the version must be a higher one:

```bash
jq --raw-output '.modules[].manifest | "\(.id) \(.version) \(.image)"' site/index.json
```

## 3. Publish

Any web server with `https` can offer the file, also one inside the network of an institution. KentOS accepts no plain `http`.

For GitHub Pages, write a workflow with two jobs. The first one builds `site/index.json` as above, for each module in `modules`, and uploads the folder `site` with `actions/upload-pages-artifact`. The second one publishes it with `actions/deploy-pages`, only after a push to the main branch, with the rights `pages: write` and `id-token: write` and the environment `github-pages`. A pull request only builds. The developer chooses "GitHub Actions" as the source under Settings → Pages.

## 4. Use it

The administrator chooses "Katalog ekle" in KentOS and enters the complete address of the file, such as `https://example.github.io/modules/index.json`. KentOS reads it again every night, or at once with "Yenile". A new version changes nothing by itself: somebody updates the installation.

If a module is missing in the panel, the list of catalogs says which one was skipped and why.

Tell the developer at the end: the modules with their versions, the address, what an administrator must do, and what you did not check.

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

```bash
mkdir -p site
node "${CLAUDE_PLUGIN_ROOT}/skills/convert/scripts/kentos-module.mjs" catalog modules --name "Örnek modüller" --output site/index.json
```

- `--name` is what an administrator sees in the list of catalogs.
- The command checks every module as the panel does. If one is not valid, it names the fields and writes nothing. Repair the module at its source, not only in the catalog.
- A catalog has at most 1000 modules and 20 MB.
- The script belongs to the skill `convert` of this plugin. If it is not at this path, load that skill, and use the script in its folder. It needs Node.js 20 or newer, or Docker, as step 6 of that skill says. Do not write `index.json` by hand.

Then compare with the published file. For each module whose content changed, the version must be a higher one:

```bash
jq --raw-output '.modules[].manifest | "\(.id) \(.version) \(.image)"' site/index.json
```

## 3. Publish

Any web server with `https` can offer the file, also one inside the network of an institution. KentOS accepts no plain `http`.

For GitHub Pages, copy `assets/publish-catalog.yml` to `.github/workflows/`, and adapt the name. It builds the catalog with a copy of the script, so copy the whole folder in which `kentos-module.mjs` lies to `.github/kentos/`. The developer chooses "GitHub Actions" as the source under Settings → Pages. Every change of the main branch then publishes the catalog, and a pull request only checks it.

## 4. Use it

The administrator chooses "Katalog ekle" in KentOS and enters the complete address of the file, such as `https://example.github.io/modules/index.json`. KentOS reads it again every night, or at once with "Yenile". A new version changes nothing by itself: somebody updates the installation.

If a module is missing in the panel, the list of catalogs says which one was skipped and why.

Tell the developer at the end: the modules with their versions, the address, what an administrator must do, and what you did not check.

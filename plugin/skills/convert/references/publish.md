# Publishing the module

A server of an institution loads the image from a registry. The panel reads `kentos.module.json` from a catalog, from a repository on GitHub, or from a text that an administrator pastes.

Pushing an image or a tag publishes something for others. Prepare everything, and let the developer push, or ask before each step.

## Versions

- One version for everything: `version` in the file, the tag `v2.4.1` in Git, and the tag of the image.
- **A published version never changes.** Another content always gets a new number, even after a small mistake. Never publish or name `latest`.
- `2.5.0-rc.1` is for trials.
- A new version that needs work by the administrator, or that the old one cannot follow back, stands in `breakingVersions`.
- `id`, the names of processes and volumes, and the names of generated variables stay the same. Otherwise an update starts with empty volumes and new secrets.

## A new version

Whoever has the former version also has its data, its passwords, and its answers. The new one must fit them:

1. Compare the code with the tag of the former version, for example with `git diff v1.0.0`. A new variable, service, process, folder, or address on the internet belongs into `kentos.module.json`, and one that is gone leaves it.
2. Raise `version`: the last number for a repair, the middle one for something new, and the first one if somebody must do something by hand. Name such a version in `breakingVersions` too.
3. Look for what holds up the update in the panel. Avoid it, or name it in the notes of the release:

   | The new version | What the panel does |
   | --- | --- |
   | asks for a value without a default, or needs one more service | It waits for an administrator. A default or `optional` avoids this. |
   | has one more risk, such as `internet` or an access to data | It waits until an administrator accepts it. |
   | no longer calls a value a secret | It refuses the update. Give the variable another name. |
   | wants another `kind` for a requirement | It refuses the update. The new version must then be installed beside the former one, and somebody moves the data. |
   | wants a higher `minVersion`, or allows fewer copies | It refuses the update until the service is newer, or until fewer copies run. |
   | lost a service, a port, or data that another module uses | It refuses the update as long as somebody uses it. |

4. [Try the update](trial.md#try-an-update) with data of the former version, and then go on with step 6 of the skill.

## GitHub

1. Write a workflow that starts with a tag such as `v1.2.0`. The image is the one in `kentos.module.json`, such as `ghcr.io/<owner>/<repository>:${version}`, in small letters. The workflow has one job with these steps, and only the rights `contents: write` for the release and `packages: write` for the image:

   | Step | How |
   | --- | --- |
   | Get the code | `actions/checkout`, with `persist-credentials: false` |
   | Compare the version in the file with the tag, and stop if they differ | `jq` |
   | Sign in to the registry | `docker/login-action`, with the token that GitHub gives to each run, as the action describes it |
   | Build and push the image with the version as its only tag | `docker/setup-buildx-action` and `docker/build-push-action` for `linux/amd64` |
   | Write the image with its digest, the output `digest` of the step before, into a copy of the file | `jq`, with the value as an argument and never as a part of the program |
   | Make a release with this copy and the icon | `gh release create`, with the same token |

   Take the newest version of each action, and [check the file](../SKILL.md#6-check-the-file) before you set the tag.
2. Look whether the `Dockerfile` names the image of its last stage with the digest, such as `FROM gcr.io/distroless/static-debian13:nonroot@sha256:...`. The [command below](#the-digest-of-an-image) shows it. Then every build uses the image that you tried.
3. Write [`.github/dependabot.yml`](files/more.md). The image of the last stage gets security updates under the same tag. Dependabot notices them only if the digest is there, and then opens a pull request. So the module needs a new version from time to time even if its code did not change.
4. Push the change and then the tag. The workflow checks the file, builds the image, and makes a release with `kentos.module.json`, which now contains the digest, and the icon.
5. **A new image on ghcr.io is private.** Open the package on GitHub, and change its visibility to public. If it must stay private, the administrator enters an account for the registry in the panel.

Another CI does the same: compare the version, build and push the image, and write the image with its digest into a copy of the file.

### The digest of an image

A digest is the only name of an image that nobody can change later:

```bash
docker buildx imagetools inspect ghcr.io/example/requests:2.4.1 --format '{{.Manifest.Digest}}'
```

## Processors

Most servers have `linux/amd64`. An image from a computer with an Apple processor is `linux/arm64` and does not start there. So let the CI build it, or name the platform: `docker buildx build --platform linux/amd64 --push --tag ... .`

`linux/amd64,linux/arm64` makes one image for both. The templates for Go, .NET, Java, and plain pages compile on the processor of the builder and need only a few seconds more. Node.js, Python, and Rust need emulation (`docker/setup-qemu-action@v4` before `setup-buildx-action`) and many times longer.

## How the module reaches KentOS

| Way | What the administrator does | Good for |
| --- | --- | --- |
| A catalog | Adds the address of its `index.json` once and sees every new version | Several modules or institutions. The skill `catalog` of this plugin makes one. |
| A repository on GitHub | "Modül ekle" with the address and a tag. The repository is public and has the file and the icon in its root. | One module |
| A text | "Modül ekle" with the content of the file, without an icon | A trial, or a repository that is not on GitHub |

## An application that is already in use

KentOS cannot import data yet. Plan with the developer how the existing ones get there, and let somebody try it with a copy first.

- **Database.** The simplest way is to keep it. The administrator adds the old server under "Dış hizmetler" with the account that the application has today ("Hazır hesap"), and chooses it during the installation. Nothing is copied, but the first task then changes the real database, so make a backup before. Otherwise, the module gets a new, empty database, and somebody copies the data with the tools of the database, such as `pg_dump`.
- **Files.** A new volume is empty. After the installation, an administrator copies the files on the server. With `--archive`, they belong to the user of the process:

  ```bash
  docker cp --archive ./uploads/. kentos-<code>-web-1:/var/lib/app
  ```

  `<code>` is the code of the installation, and `web` the process with the volume.
- **Paths in records.** The database often contains the old folder, such as `uploads/2024/a.pdf` or `C:\Files\a.pdf`. Let the code look for the file in the folder of its setting, so old and new records work.
- **Keys.** `generate` always creates a new one. If stored data depend on the old key, such as encrypted columns, ask for it. A new key for sessions only ends the open ones, and hashes of passwords need no key.

  ```json
  {
    "env": {
      "ENCRYPTION_KEY": {
        "ask": {
          "title": "Şifreleme anahtarı", "type": "secret",
          "description": "Uygulama daha önce kullanıldıysa eski anahtarı girin. Yeni bir kurulumda 32 baytlık rastgele bir değer (base64) girin."
        },
        "immutable": true
      }
    }
  }
  ```

- **The old server.** Stop it before the module works with the same database, otherwise scheduled jobs run twice. If it goes on for a while with the changed code, it needs the new variables too.

## Without an image

`build` lets the server of the institution build the image from the repository:

```json
{
  "build": { "context": "server", "dockerfile": "Dockerfile", "target": "release", "arguments": { "EDITION": "standard" } }
}
```

Use it only for a small application without a CI. All four fields can be left out. It works only for a public repository on GitHub, never in a catalog, and with limits:

- Each step of the build has 2 GB of memory and 2 processors. This is too little for Rust and for large web applications.
- The build reaches only the internet, and gets no secret. Private packages and private base images do not work.
- A line `ADD` with an address is refused. Download the file in a step (`RUN`), or put it into the repository.
- An image in the `Dockerfile` comes from Docker Hub or from a registry with its full name, such as `ghcr.io`, not from an IP address or `localhost`.
- KentOS chooses the builder: no argument starts with `BUILDKIT_`, and a line such as `# syntax=docker/dockerfile:1-labs` has no effect. The `Dockerfile` is a file of the repository, not a link.
- The source comes as an archive of the commit: without the folder `.git`, without submodules, and with only the pointers of Git LFS. A step such as `git describe` fails.
- Every server builds for itself, and a package that has disappeared from the internet stops the installation.

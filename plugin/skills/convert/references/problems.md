# Problems and their solutions

The messages of the log come from trials under the limits of KentOS, and the ones of the panel from its code. Repair the application, the image, or the manifest. Do not ask for a privilege because it is quicker.

## Messages of the panel

| The panel says | Cause | Solution |
| --- | --- | --- |
| `Sağlık adresi (…) 8080 numaralı portta yanıt vermiyor.` | The program listens on `127.0.0.1`, on another port, or only on the name of its container (Next.js). Or it needs longer for its start. | Listen on `0.0.0.0` and the port of the manifest. Set `HOSTNAME=0.0.0.0` for Next.js. Raise `startSeconds`. |
| `Sağlık adresi (…) 500 yanıtı verdi.`, or 400, 401, 403 | The address fails, wants a sign-in, or does not accept the host `localhost` | See [health](container.md#health) |
| `Süreç 1 koduyla kapandı.` | The program ended by itself | Read its last lines in the output of the job (`Son kayıtları işin çıktısında.`), or its log, and look into the next table |
| `Hiçbir kayıt yazmadı.` after another message | The program writes its log into a file, or keeps it in memory until the end | Write to the standard output, for Python with `PYTHONUNBUFFERED=1` |
| `… kendisine tanınan sürede kapanmadığı için zorla kapatıldı.`, and every stop and update takes 30 seconds | The program does not handle SIGTERM | A handler that ends it, see the reference of the language |
| `Süreç bellek sınırını aştığı için kapatıldı.` | It needs more than `memoryMb`, together with its temporary folders | Limit the heap or the number of workers, or raise `memoryMb` |
| `İmajın içinde komut satırı var (…), ama modülün dosyası bunu bildirmiyor.` | The last stage contains a shell | Use one of the images of the templates. Also look whether a copied folder contains one. |
| `… süreci en yetkili kullanıcıyla (root) başlıyor, …` | The image has no `USER`, or root | Use the variant `:nonroot`, or write `user` in the process |
| `İmaj "…" kullanıcısıyla başlıyor, ama bu kullanıcının numarası imajda okunamıyor.` | `USER app`, but the image has no `/etc/passwd` with it, or no `/etc/group` with its group | `USER 65532:65532` |
| `İmaj arm64 işlemciler için, sunucunun işlemcisi ise amd64.` | The image was built and published on a computer with another processor | Build it for `linux/amd64`, see [publishing](publish.md#processors) |
| `İmaj oluşturulamadı.` | Only with `build`: the build needs more than 2 GB of memory, a file outside of the repository, an address of the institution, or an image that is not public | Publish a finished image |

## Messages in the log

| The log says | Cause | Solution |
| --- | --- | --- |
| `Read-only file system`, `EROFS`, `ENOENT … mkdir` below the folder of the application | It writes into the image | Name the folder in `temporary`, make it a volume, or give the program another path |
| `failed to map segment from shared object`, often in an `UnsatisfiedLinkError` or a `DllNotFoundException` | A library unpacks native code into a temporary folder, where nothing can be started | [Java](java.md#libraries-with-native-code), [.NET](dotnet.md#one-file), [Python](python.md#the-code) |
| `Default extraction directory [/home/app] either doesn't exist or is not accessible` | A .NET program in one file unpacks its native code at the start | See [one file](dotnet.md#one-file) |
| `permission denied` for a program in `/tmp` | A program is unpacked and started there | Bring it along in the image, see [programs](additions.md#programs) |
| `EACCES: permission denied, open '/app/…'` | The file was copied with rights only for its owner, such as mode 600 | `COPY --chmod=a+rX`, or the right modes in the repository |
| `/bin/sh: no such file or directory`, `spawn /bin/sh ENOENT`, `exec: "sh": executable file not found` | The code starts a program through a shell, or `command` contains a text for a shell | A list of arguments, one for each entry |
| `exec: "npm": executable file not found`, or the same for `uvicorn`, `flask`, `gunicorn` | This image contains only the program of the language | Start the file with `node`, or the package with `python -m` |
| `cannot open shared object file`, `failed to find libmagic` | A library of the system is missing | See [libraries](additions.md#libraries-of-the-system) |
| `server misbehaving`, `EAI_AGAIN`, `Temporary failure in name resolution`, `Resource temporarily unavailable` | The name leads to nothing in the network of the module | Use the host from the environment. For a public address, declare `internet`. |
| `Only the invariant culture is supported` | An image of .NET without `-extra` | `aspnet:10.0-noble-chiseled-extra` |
| `unsupported locale setting` | Python asks for `tr_TR.UTF-8` | See [the Turkish locale](additions.md#turkish-locale) |
| `Fontconfig error: Cannot load default config file`, `cannot open resource` | There is no font | See [fonts](additions.md#fonts) |
| `Unable to create tempDir. java.io.tmpdir is set to /tmp` | `/tmp` is missing in `temporary` | Name it |
| `Neither user profile nor HKLM registry available. Using an ephemeral key repository.` | The keys of ASP.NET lie only in memory | See [data protection](dotnet.md#the-code) |
| `permission denied to create extension`, `extension "…" is not available` | The migration creates an extension that the manifest does not name | Add it to `features` |
| `NOPERM`, `No permissions to access a channel` | Redis forbids a command, a channel, or another number | See [Redis](services.md#redis) |
| `[CRITICAL] WORKER TIMEOUT`, and nobody gets an answer for half a minute | `gunicorn` without threads waits for a browser that sends nothing, or a request takes longer than 30 seconds | `--threads=4`, see [Python](python.md#the-code). Long work belongs into a worker. |
| `Control server error`, `/home/nonroot/.gunicorn` | `gunicorn` opens a socket in the home folder | `--no-control-socket` |
| `CSRF_TRUSTED_ORIGINS setting must start with a scheme` | Nobody has opened an address yet, and the list has an empty entry | Leave out empty entries, see [Django](python.md#django) |
| `unexpected keyword argument 'sslmode'` | SQLAlchemy with `asyncpg` | Use `psycopg`, see [PostgreSQL](services.md#postgresql) |
| `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `certificate signed by unknown authority` | The other server has a certificate of the institution's own authority | See [certificates](additions.md#certificates) |
| `password authentication failed`, or an address that cannot be read | The code puts the address together from its parts without encoding the password | Use the finished `uri`, `jdbcUri`, or `adoNet` |

## Without a message

| What happens | Cause | Solution |
| --- | --- | --- |
| Everybody must sign in again after an update | Sessions or keys lie in memory | Store them in the database or in Redis |
| Nobody can sign in, but no error appears | Cookies with `Secure` over plain `http`. The trial does not show it, because most browsers accept them from `localhost`. | See [the public address](container.md#public-address) |
| Links in mails lead to `localhost` or to the name of a container | The code takes the host of the request, or a fixed address | `${addresses.main.url}` |
| The browser is sent to `https` and finds nothing | An own redirect to `https` | See [the public address](container.md#public-address) |
| A picture or PDF has boxes instead of letters | There is no font with these letters | See [fonts](additions.md#fonts) |
| Dozens of workers start, and the memory is not enough | The number comes from the processors of the server | Set the number |
| A job runs twice | A scheduler runs in every copy, or during an update | A process of its own without `copies`, and a lock in the database |
| Files in a volume are missing after the first start | The image has files at this path, which the volume hides | Create them in the program, or use another path |

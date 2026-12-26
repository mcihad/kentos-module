# Go

Template: [files](files/go.md). Tried with Go 1.27 in `gcr.io/distroless/static-debian13:nonroot`: the image has 21 MB, and a server with PostgreSQL needs 3 MB of memory.

## The image

- `CGO_ENABLED=0` makes one file that needs nothing from the system. The template compiles on the processor of the builder for the one of the server, so an image for `linux/arm64` needs no emulation.
- Packages with C code do not compile this way. Look for one in pure Go first: `modernc.org/sqlite` instead of `mattn/go-sqlite3`, `franz-go` instead of `confluent-kafka-go`. If there is none, set `CGO_ENABLED=1`, remove `--platform=$BUILDPLATFORM`, and use `gcr.io/distroless/cc-debian13:nonroot`.
- Put templates, web pages, and migrations into the program with `embed`. Then nothing depends on the folder in which it starts.

## The code

- **SIGTERM:** `ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)`, then `server.Shutdown` with a time limit below `stopSeconds`.
- **Address:** `http.Server{Addr: ":8080"}` listens everywhere. `"localhost:8080"` does not.
- **Migrations:** a second command of the same program, such as `app migrate`, with `goose`, `golang-migrate`, or `tern` as a library and the embedded files.
- **Uploads:** `ParseMultipartForm` writes large files to `/tmp`. Name it in `temporary`, or read the parts as a stream.
- **Memory:** Go does not know the memory limit. A program that keeps much in memory gets `"GOMEMLIMIT": { "value": "230MiB" }` in `env`, about 90% of `memoryMb`. It reads its share of the processors by itself.
- **Programs inside the program:** a package that writes a program to `/tmp` and starts it stops with `fork/exec /tmp/…: permission denied`. Copy the program into the image and give the package its path.

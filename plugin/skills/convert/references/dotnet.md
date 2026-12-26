# .NET

Template: [files](files/dotnet.md). Tried with ASP.NET Core 10, Npgsql, MailKit, ClosedXML, and SkiaSharp in `mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra`: the image has 250 MB, and a small server needs 30 to 50 MB of memory.

## The image

- **Take the image with `-extra`.** The one without it has no cultures and no time zones: `CultureInfo.GetCultureInfo("tr-TR")` then stops with `Only the invariant culture is supported in globalization-invariant mode`, and `Europe/Istanbul` is not found. Never set `InvariantGlobalization` for an application with Turkish texts.
- A program without a web part, such as a worker, uses `mcr.microsoft.com/dotnet/runtime:10.0-noble-chiseled-extra`.
- The user is 1654, not 65532. The images listen on port 8080, because they set `ASPNETCORE_HTTP_PORTS`. Remove `UseUrls` and `Kestrel:Endpoints` with a fixed address from the code and the settings.
- A solution with several projects: copy every `*.csproj` into its folder before `dotnet restore`, or copy everything first, and name the project: `dotnet publish src/Web/Web.csproj`.
- .NET Framework, WebForms, and `System.Drawing` run only on Windows. Such an application must first be moved to .NET.

## The code

- **Settings** come from the environment without code: `ConnectionStrings__Main` fills `ConnectionStrings:Main`, and `Mail__Host` fills `Mail:Host`. Remove real passwords from `appsettings.json`, also from the image.
- **SIGTERM** is handled by the host. `HostOptions.ShutdownTimeout` is 30 seconds; keep it below `stopSeconds`.
- **Data protection.** Cookies and tokens are protected with keys that lie only in memory here. After each update, everybody must sign in again, and a second copy cannot read the cookies of the first one. Store the keys: `AddDataProtection().SetApplicationName("app").PersistKeysToDbContext<AppDbContext>()` (package `Microsoft.AspNetCore.DataProtection.EntityFrameworkCore`), `PersistKeysToStackExchangeRedis`, or `PersistKeysToFileSystem` in a folder of the volume, if the application has one anyway.
- **Uploads below `wwwroot`** cannot be written here, and everybody who knows their address can open them. Store them in S3 or on a volume, and send them with `Results.File` from an address with `RequireAuthorization()`.
- **Migrations.** `dotnet ef` needs the development kit, which the image does not have. Add a command to the program: `if (args is ["migrate"]) { await context.Database.MigrateAsync(); return; }`. Do not call it at each start of the server.
- **Redirect.** `UseHttpsRedirection` and `UseHsts` depend on the [public address](container.md#public-address).
- **Allowed hosts.** `AllowedHosts` stays `*`, or contains `localhost` for the health check.
- **Npgsql 10** writes `Cannot load library libgssapi_krb5.so.2` into the log. It does no harm. `GssEncryptionMode = GssEncryptionMode.Disable` in the connection string builder ends it.
- **Temporary files** of uploads and `Path.GetTempFileName` need `/tmp` in `temporary`.
- **Fonts and pictures:** see [fonts](additions.md#fonts). ClosedXML writes Excel files without one.
- **Known weaknesses:** `dotnet restore` names packages that have one, with `NU1901` to `NU1904`. Look for these lines in the output of the build.

## One file

`PublishSingleFile` is not needed in an image. If the application uses it, native libraries must stay beside the program:

- With `IncludeNativeLibrariesForSelfExtract`, the program unpacks them when it starts. It then stops with `Default extraction directory [/home/app] either doesn't exist or is not accessible for read/write`. With `DOTNET_BUNDLE_EXTRACT_BASE_DIR=/tmp/x`, it stops with `failed to map segment from shared object`, because nothing in a temporary folder can be loaded.
- Without this option, `dotnet publish` puts them beside the program, and it works.

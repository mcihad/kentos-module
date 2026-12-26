# Templates: Java

Write these files into the root of the repository, and adapt every place with "Adapt".

## `Dockerfile`

```dockerfile
# For Spring Boot with Maven. Adapt: the version of Java. With Gradle, the steps of the build are others.
FROM --platform=$BUILDPLATFORM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /src
COPY . .
# The packages stay in a cache of the builder and never get into the image.
RUN --mount=type=cache,target=/root/.m2 mvn --batch-mode --no-transfer-progress package -DskipTests
RUN cp target/*.jar app.jar && java -Djarmode=tools -jar app.jar extract --layers --destination /out

# Libraries such as sqlite-jdbc unpack native code into /tmp when they start, and in KentOS nothing in /tmp can be
# started. So the native code is unpacked here. Without such a library, the folder stays empty.
ARG TARGETARCH
RUN <<'END'
set -eu
case $TARGETARCH in
  amd64) names='x86_64|x86-64|amd64|linux64' ;;
  arm64) names='aarch64|aarch_64|arm64' ;;
esac
mkdir /native /unpacked
cd /unpacked
for library in /out/dependencies/lib/*.jar; do
  files=$(jar --list --file "$library" | grep '\.so$' | grep -iE 'linux|META-INF/native' | grep -ivE 'musl|android' | grep -E "$names" || true)
  if [ -n "$files" ]; then jar --extract --file "$library" $files; fi
done
find . -name '*.so' -exec mv --target-directory=/native {} +
END

FROM gcr.io/distroless/java25-debian13:nonroot
WORKDIR /app
COPY --from=build /native ./native
COPY --from=build /out/dependencies/ ./
COPY --from=build /out/spring-boot-loader/ ./
COPY --from=build /out/snapshot-dependencies/ ./
COPY --from=build /out/application/ ./
# The heap may take 70% of the memory that KentOS gives the process.
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=70", "-XX:+ExitOnOutOfMemoryError", "-Djava.library.path=/app/native", "-jar", "app.jar"]
```

## `.dockerignore`

```text
# Adapt: add every folder with data of this computer, such as uploads, logs, and databases in a file.
**/target
**/build
**/.gradle
**/.git
**/.env*
Dockerfile
kentos.*
```

## `kentos.module.json`

```json
{
  "$schema": "https://raw.githubusercontent.com/mcihad/kentos-module/main/schemas/kentos.module.v1.json",
  "manifestVersion": 1,
  "id": "ornek-uygulama",
  "name": "Örnek Uygulama",
  "description": "Uygulamanın ne işe yaradığını bir iki cümleyle anlatır.",
  "category": "application",
  "icon": "icon.svg",
  "version": "1.0.0",
  "repository": "https://github.com/example/ornek-uygulama",
  "image": "ghcr.io/example/ornek-uygulama:${version}",
  "requires": {
    "database": { "kind": "postgresql", "minVersion": "16", "title": "Veritabanı" }
  },
  "env": {
    "SPRING_DATASOURCE_URL": { "value": "${requires.database.jdbcUri}" },
    "APP_PUBLIC_URL": { "value": "${addresses.main.url}" }
  },
  "processes": {
    "web": {
      "title": "Web uygulaması",
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/actuator/health/liveness" }, "startSeconds": 120 },
      "resources": { "memoryMb": 512, "cpus": 1 },
      "temporary": ["/tmp"]
    }
  },
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["migrate"], "when": "beforeStart" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http" }
  }
}
```

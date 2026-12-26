# Java

Template: [files](files/java.md), for Spring Boot. Tried with Spring Boot 4.2 and Java 25 in `gcr.io/distroless/java25-debian13:nonroot`: 340 MB, and a small application with PostgreSQL needs 180 MB of memory and 7 to 12 seconds to start with one processor.

## The image

- There are images for Java 17, 21, and 25. Take the same version in both stages.
- **Gradle:** replace three lines of the template. This was tried too.

  ```dockerfile
  FROM --platform=$BUILDPLATFORM gradle:9-jdk25 AS build
  RUN --mount=type=cache,target=/home/gradle/.gradle gradle --no-daemon bootJar
  RUN cp build/libs/*.jar app.jar && java -Djarmode=tools -jar app.jar extract --layers --destination /out
  ```

- Without Spring Boot, build one file with all packages (`maven-shade-plugin`, `shadowJar`) or copy the packages into a folder: `ENTRYPOINT ["java", "-cp", "/app/lib/*", "org.example.Main"]`.
- A WAR file for an application server needs that server in the image. Spring Boot can start it by itself: change the packaging to `jar`.
- The image contains no `keytool`, no `jcmd`, and no shell. A start script (`catalina.sh`, `mvnw`) does not work.

## Memory

- The heap is only a part of the memory. The template gives it 70%, and the rest is for classes, threads, and buffers. The small application also started with a limit of 256 MB and then used 160. Begin with 512 MB for a real one, and measure.
- `-XX:+ExitOnOutOfMemoryError` ends the process, so KentOS starts it again. Without it, the application hangs half dead.
- Remove `-Xmx` from other places, such as `JAVA_TOOL_OPTIONS`. An administrator who raises the limit of the module then changes the heap too.

## Libraries with native code

Nothing in a temporary folder can be loaded in KentOS. Many libraries unpack native code to `/tmp` when they start, and then stop with `UnsatisfiedLinkError: /tmp/...: failed to map segment from shared object`. The template therefore unpacks this code into `/app/native` while the image is built, and names the folder in `java.library.path`. Each line was tried:

| Library | Without this step | With the template | Also needed |
| --- | --- | --- | --- |
| Netty (`epoll`, `tcnative`), zstd-jni, RocksDB | Stops | Works | |
| lz4-java | Works slower, in Java | Works | |
| SQLite (`sqlite-jdbc`) | Stops | Works, with an error in the log | `-Dorg.sqlite.lib.path=/app/native` ends the error |
| Snappy (`snappy-java`) | Works slower, in Java, with an error in the log | The same | `-Dorg.xerial.snappy.lib.path=/app/native` |
| Jansi | Stops | Works, with an error in the log | `-Dlibrary.jansi.path=/app/native` ends the error |
| JNA (also below OSHI and others) | Stops | **Stops** | `-Djna.boot.library.path=/app/native` |

- Write an option that is needed into `ENTRYPOINT`, before `-jar`.
- For another library, look for its own setting of the path. If it has none, look for a variant in pure Java.
- `mvn dependency:tree` or `gradle dependencies` shows whether one of them is there. It often comes with another library.
- `-Djava.io.tmpdir` helps only if it names a volume, and a volume limits the module to one copy.

## Spring Boot

- `/tmp` is required in `temporary`. Without it, Tomcat stops with `Unable to create tempDir`.
- **Settings** come from the environment without code: `SPRING_DATASOURCE_URL` fills `spring.datasource.url`. Give it `${requires.database.jdbcUri}`, which contains the account, and remove `username` and `password` from the settings.
- **Health:** the package `spring-boot-starter-actuator` with `management.endpoint.health.probes.enabled=true`. Use the path `/actuator/health/liveness`, which does not ask the database. With Spring Security, allow it without a sign-in.
- **Migrations:** Flyway and Liquibase run at each start by default. Turn this off with `spring.flyway.enabled=false`, and run them in a task:

  ```java
  if (arguments.length == 1 && arguments[0].equals("migrate")) {
      var context = new SpringApplicationBuilder(Application.class).web(WebApplicationType.NONE).run("--spring.flyway.enabled=true");
      System.exit(SpringApplication.exit(context));
  }
  ```

  Without `System.exit`, a thread of a pool can keep the task running for ever. `spring.jpa.hibernate.ddl-auto` is `validate` or `none`, never `update`.
- **Sessions** in memory end with each update. Use Spring Session with the database.
- **Start:** a slow start needs `startSeconds`. The template has 120.
- **Scheduled jobs** (`@Scheduled`) run in every copy. Use ShedLock with the database, or leave out `copies`.

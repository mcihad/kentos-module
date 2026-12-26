# Adapt: the name of the program, here app.dll, and the project if the folder has more than one.
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0-noble AS build
ARG TARGETARCH
WORKDIR /src
COPY *.csproj ./
RUN dotnet restore --arch $TARGETARCH
COPY . .
RUN dotnet publish --configuration Release --arch $TARGETARCH --no-restore --output /out

# "extra" contains the cultures and time zones. Without it, tr-TR and Europe/Istanbul do not exist.
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra
WORKDIR /app
COPY --from=build /out ./
ENTRYPOINT ["dotnet", "app.dll"]

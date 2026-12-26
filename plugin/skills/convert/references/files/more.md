# Files that several languages share

Write a file only if the module needs it.

## `icon.svg`

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <rect x="4" y="4" width="40" height="40" rx="9" fill="#475569"/>
  <path d="M24 12l10 5.5v13L24 36l-10-5.5v-13zM14 17.5l10 5.5 10-5.5M24 23v13" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round"/>
</svg>
```

## `fonts.conf`

```xml
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>/usr/share/fonts</dir>
  <cachedir>/tmp/fontconfig</cachedir>
</fontconfig>
```

## `.github/dependabot.yml`

```yaml
# Looks every week for newer images in the Dockerfile and newer actions, and opens a pull request for each one.
# Adapt: add the packages of the application, with gomod, npm, pip, nuget, maven, gradle, or cargo.
version: 2
updates:
  - package-ecosystem: docker
    directory: /
    schedule:
      interval: weekly
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

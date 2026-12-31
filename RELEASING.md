# Releasing Isle06

Installers are published to a **public** GitHub
repo, and installed apps find them there.

## How it works

- **Source code** is in `Saeed-Hussain/dynamic-island`.
- **Installers** go to the public repo `Saeed-Hussain/dynamic-island-releases`, under *Releases*. It must
  stay public, because installed apps download from it without logging in.
- An installed app looks for a newer version 15 seconds after it starts and then every
  6 hours. It shows a message in the island, and the update is under **Settings > Updates**.
- Updates never install by surprise. With *Automatic updates* on, a new version downloads
  by itself. A downloaded update is installed with **Restart and install**, or when Isle06
  is next closed.

## One-time setup

1. The public repo `Saeed-Hussain/dynamic-island-releases` must exist and hold at least a README.
   For another name, change `owner` and `repo` under `build.publish` in `package.json`
   **before** you give the first installer to anyone: installed apps keep the old address.
2. Signed in to your own GitHub profile, create a token that can publish releases there
   (classic token, `public_repo` scope).
   Never commit it or paste it in a chat.
3. Run `npm install` in this folder.

## Releasing a version

```powershell
$env:GH_TOKEN = "ghp_yourtoken"   # the token from your own profile
npm test                          # runs every state of the island
npm version patch                 # 1.0.0 -> 1.0.1 (or: minor, major)
npm run release                   # builds and publishes
```

The very first release can go out with the version already in `package.json` (1.2.0), so skip
`npm version` that time. Later releases
need a higher version, or installed apps will not see them.

`npm version` also makes a git commit and tag when the folder is a git repo. Push them with
`git push --follow-tags`.

## Check every release

1. On the releases page, the new version is marked **Latest**, is not a draft, and has three
   files: `Isle06-Setup-<version>.exe`, its `.blockmap`, and `latest.yml`.
2. In an installed older version, **Settings > Updates > Check for updates** offers it.

To try an installer without publishing, run `npm run build-win` and open
`dist\Isle06-Setup-<version>.exe`.

## If something goes wrong

| What you see | Reason and fix |
|---|---|
| "No release has been published yet" | The repo is missing or private, the release is a draft, or `latest.yml` is not in it. |
| Publishing fails with 401, 403 or 404 | The token has expired or has no access to `dynamic-island-releases`. |
| Nobody is offered the update | The version was not raised. |
| Windows says "Windows protected your PC" | The installer is not signed. Choose **More info > Run anyway**. Only a paid code signing certificate removes this. |

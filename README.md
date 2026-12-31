# Isle06

A light Dynamic Island for Windows 10 and 11: a small pill at the top of the screen that opens
when you point at it.

- **Music**: song, cover, progress with seeking, previous, play and next, for any player that
  works with the Windows media controls
- **Volume**: popup, slider, mute, and scrolling over the island
- **Battery**: level, charging and low battery alerts
- **Notifications**, with do not disturb
- **Microphone and camera**: a dot when an app is using them, and which app it is
- **File shelf**: drop files on the island and drag them out later. Files are never copied or moved.
- **Clipboard history**: the last 25 texts, in memory only. Copies marked private are skipped.
- **Search** with Ctrl + Alt + Space: opens apps, does sums, opens websites and searches the web.
  Star an app or website, or add a folder, to keep it as a favorite.
- **Sound**: the volume of each app, and switching between speakers and headphones
- **To-do list and reminders**: "call Ali tomorrow at 5pm" pops up at that time, with snooze.
  "every day at 8am" and "every monday at 10" repeat.
- **Focus timer**: 25 minutes of work and a 5 minute break, without notifications while you work
- **Calendar**
- **Controls**: brightness, microphone mute, do not disturb, stay awake, screenshot, lock, timer,
  stopwatch, and live CPU, RAM and network speed
- **Weather** for a city you choose, and a message when the sound output changes
- **Looks**: dark, light or matching Windows, solid or transparent, seven accent colors, size
  and position
- **Updates** from GitHub Releases

Right-click the island for the menu, or click its tray icon for settings.

## Download

Get the newest installer from the
[releases page](https://github.com/Saeed-Hussain/dynamic-island-releases/releases/latest).
Windows may warn about an unknown publisher, because the installer is not signed: choose
**More info > Run anyway**. Isle06 then finds its own updates.

## Development

```powershell
npm install
npm run build:helper   # C# compiler included with Windows, nothing to install
npm start
npm test               # logic checks, then a run through every state with pictures
npm run build-win      # installer in dist\, not published
```

See [RELEASING.md](RELEASING.md) for publishing.

| Folder | Contents |
|---|---|
| `src/main.js` | Windows, tray, menu, helper process |
| `src/updater.js` | Update check, download and install |
| `src/settings.js` | Allowed settings and their limits |
| `src/weather.js` | Weather from open-meteo.com |
| `src/island/` | The island itself, with its tabs in `panels.js` |
| `src/settings/` | Settings window |
| `native/helper.cs` | Reads volume, music, battery, notifications and device use from Windows |

## Why it is light

- One small window without GPU use. The settings window only exists while it is open.
- The window is cut to the shape of the pill, so it does not follow the mouse elsewhere.
- Volume, music and device use are reported by Windows when they change. Notifications are only
  read after Windows has stored a new one, and CPU, RAM and network only while you look at them.
- The update library is only loaded when there is a new version.

Settings, tasks and favorites are stored in `%APPDATA%\Isle06` and are kept by updates. Isle06 uses the
internet only for the update check and, if you enter a city, for the weather.

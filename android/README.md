# Zom's Feed for Android

The phone runs the real Zom's Feed. When the app is built, the feed rules and service readers from `server/` and the feed page from `web/` are copied into it as they are, so a fix there is a fix here too.

## Build it

You need Node.js 20 or newer, a JDK (17 or newer) and the Android SDK with the Android 36 platform and build tools. There's no Gradle and there are no libraries to download.

```bash
export ANDROID_HOME=~/Android/Sdk
npm run android
```

The app ends up in `android/build/`. Add `-- --debug` for one you can look inside with Chrome's `chrome://inspect`.

It's signed with the test key your Android SDK made for itself. To use your own key, make `android/keystore.properties` with `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. Git ignores that file. Android only installs an update over an app signed with the same key, so keep that key safe.

## How it fits together

- `app/engine.js` takes the place of the web server. It runs in the background of the page, answers the pages, and looks for new posts.
- `app/shell.js` and `index.html` are the frame around the pages. It stays put, so moving between your feed and your sources doesn't stop a check.
- `app/phone.js` makes the shared pages use the phone for sharing, copying and saving pictures.
- `app/manage.js` is Sources and Settings. It's a smaller manager, since there's only you.
- `app/store.js` saves your setup and pictures.
- `app/node/` has small stand-ins for the parts of Node.js that the shared code uses. `test/android.test.mjs` checks them against the real thing.
- `src/` is the Android side:
  - `MainActivity.java`: the window, the back button, sharing and the gallery
  - `Net.java`: the only way the app goes online
  - `Disk.java`: the app's private storage
  - `Pages.java`: serves the pages and pictures to the window
  - `Shared.java`: lets an app you share a picture with read that one picture

## What it can and can't do

- It asks for two permissions: the internet, and knowing whether you're on Wi-Fi.
- The pages can't go online. Only `Net.java` can, with the same rules as on a computer: https only, no cookies or sign-ins, no addresses on your own network, and limits on time and size.
- Other apps can't read its storage, and Android's cloud backup skips it.
- It has no analytics, no ads and no accounts.

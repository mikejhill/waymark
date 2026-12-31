# Waymark for Android

Waymark on an Android phone, in full screen and with what a page in a browser cannot do: reminders as
the phone's own notifications, and a small window to add a task from anywhere. It replaces installing
the web app from the browser. The [decision](../docs/decisions/0031-android-app.md) says why it is built this way.

It needs Android 10 or later, and your own Waymark server.

## Install It

1. On the phone, open the [latest release](https://github.com/mikejhill/waymark/releases/latest) and download
   the file that ends in `.apk`.
2. Open it, and allow the browser to install apps when Android asks.

Nothing updates it by itself: install a newer one the same way, over the old one. The page inside the app is the
server's and is always as new as the server, so most updates need nothing on the phone.

## Connect It

1. Open the app and enter the address where you open Waymark, or Home Assistant if Waymark runs in it.
   `https://` is assumed; type `http://` in front for a server without it.
2. Sign in as you do in a browser. In Home Assistant, tick **Keep me logged in**: the app needs that to
   hear of reminders while it is closed.
3. Allow notifications when Android asks.

If the server uses a [certificate that Waymark made](../docs/https.md), install that on the phone first,
in Android's settings under **Security**.

To change the address, the notifications, or to disconnect, open Waymark's Settings, then
Notifications, and choose **App settings**.

## Use It

| To                         | Do this                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| Add a task from anywhere   | Tap the **Add Task** widget or quick settings tile, or hold Waymark's icon and choose **Add Task** |
| Add what is in another app | Share text or a link to **Add to Waymark**                                                         |
| Answer a reminder          | **Complete**, **Snooze 10 min**, or **Snooze…** with words such as `2h` or `tomorrow 9am`          |
| Get reminders in time      | Nothing: the phone keeps those of the next days itself, and rings without a connection too         |

A reminder that is new or was changed elsewhere reaches the phone when Waymark is opened or closed, and
otherwise within about 15 minutes, when Android lets the app ask.

## Known Limits

- **Screen readers can find an empty page.** When Waymark's screen was closed and is opened again while
  the app still runs in the background, Android's WebView often (about every second time on the test
  emulator, with WebView 133) shows the page but tells screen readers nothing of it. Force-stop the app
  and open it again. It also happens to a WebView without any of this app's code; newer versions of
  WebView are untested. The quick add window did not have this in 30 tries.

## Work on It

You need JDK 25, and the Android SDK with platform 37. A build
installs no part of the SDK and accepts no license. Name the SDK's folder in `ANDROID_HOME`, or in
`local.properties` as `sdk.dir`.

```powershell
./gradlew check                       # tests, coverage, lint, style, and architecture; changes nothing
./gradlew ktlintFormat                # formats
./gradlew :waymark-app:assembleDebug  # an app to try, in waymark-app/build/outputs/apk/debug
```

The tests on an emulator run against a real server, from the repository's root:

```powershell
pnpm build
pnpm e2e:android
```

| Module                  | Role                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `waymark-core`          | What the app does: reminders, addresses, and what the server says. No Android.     |
| `waymark-storage`       | Keeps the connection, the reminders, and the sign-in, the last encrypted           |
| `waymark-notifications` | Notifications, alarms, and the regular look at the server                          |
| `waymark-page`          | Waymark's page in a window, and the messages between the two                       |
| `waymark-app`           | The screens, widget, tile, and receivers, and the one place that puts all together |
| `waymark-build-logic`   | The rules every module is held to                                                  |

Everything depends on `waymark-core`, only `waymark-app` on the others; a test enforces it. After a
change to a version in `gradle/libs.versions.toml`, write the lockfiles again by running
`./gradlew :<module>:dependencies --write-locks` for each module.

### Sign a Release

The version is that of the repository's `package.json`. `./gradlew :waymark-app:assembleRelease` signs with the
key that these name, and leaves the app unsigned without them: `WAYMARK_KEYSTORE`,
`WAYMARK_KEYSTORE_PASSWORD`, `WAYMARK_KEY_ALIAS`, and `WAYMARK_KEY_PASSWORD`. Never commit a key. Android
installs an update only if it has the same key as the version before.

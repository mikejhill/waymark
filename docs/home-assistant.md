# Waymark in Home Assistant

Waymark can run as an app (formerly add-on) of [Home Assistant](https://www.home-assistant.io/).
It then opens from Home Assistant's sidebar and goes by who is signed in there, with no password
of its own. Wherever you can reach Home Assistant, such as through Nabu Casa, you can reach
Waymark, and no port is opened for it unless [scripts and agents](#scripts-and-agents) need one.

## Before You Start

- Apps need Home Assistant OS. **Settings**, then **About**, says which installation you have.
- **Waymark shares Home Assistant's web address.** A flaw in Waymark that let someone run a script
  in your browser could act as you in Home Assistant, on locks and alarms too, and the other way
  round. If that is too much, run Waymark [on its own](../README.md#quick-start).
- Home Assistant's sign-in is the only one, so turn on multi-factor authentication there: open your
  profile, then **Security**.

## Install

1. In Home Assistant, open **Settings**, then **Apps**, then the app store.
2. In the menu at the top right, choose **Repositories** and add
   `https://github.com/mikejhill/waymark`.
3. Open **Waymark** in the store and select **Install**. Home Assistant builds the app from the
   released image, for 64-bit ARM and Intel processors.
4. Select **Start**, then turn on **Show in sidebar**.
5. Open Waymark yourself before anyone else does: the first account owns the server.

If an update fails to install within minutes of a release, its image is still being published. Try
again a little later.

## Use the Full Page

Waymark can also have the whole browser tab, with nothing of Home Assistant around it:

- Open Waymark in Home Assistant, open the account menu at the bottom of the sidebar, and choose
  **Open full page**. This browser then always shows Waymark that way, from Home Assistant's
  sidebar too. **Show in Home Assistant**, in the same menu, turns that off.
- The page has an address of its own, which starts with `/api/hassio_ingress/` and can be
  bookmarked. Do so after the first visit, as each browser has to come from Home Assistant once.
  Home Assistant chooses the address; it changes only when the app is installed again.
- Stay signed in when Home Assistant asks; the full page opens only then. Waymark uses that
  sign-in to go on after a pause of more than 15 minutes. Signing out of Home Assistant in this
  browser closes the full page too.
- A bookmark needs HTTPS, as Nabu Casa has. At a plain `http://` address, the bookmark stops working
  after 15 minutes without use; open Waymark from Home Assistant's sidebar there.
- In Home Assistant's Android app, **Open full page** opens the phone's browser. Sign in there once,
  with **Keep me logged in**. On an iPhone, open Home Assistant in the browser yourself.

### Use the Android App

The [Waymark app](../android/README.md) for Android opens the full page by itself, and shows reminders as the
phone's own notifications. Give it the address where you open Home Assistant from anywhere, such as
Nabu Casa's, and sign in with **Keep me logged in**: the app needs that to hear of reminders while it is
closed. It replaces installing the page from the browser, and the automation below.

### Install It as an App

Open the full page in the phone's or computer's browser, at an `https://` address such as Nabu Casa's,
and choose **Install app** or **Add to Home screen** in the browser's menu. Waymark then has an icon
and a window of its own. It needs a connection to open. If Waymark is removed from Home Assistant and
installed again, install the app again too, as its address is new.

At home, Home Assistant's phone app can use a local `http://` address, and **Open full page** then
opens that one. Open the `https://` address in the browser yourself to install Waymark.

## Bring Your Tasks Along

On the server you used before, open Settings, then Your Data, and choose Export Everything. In
Home Assistant, open the same page and import that file. The audit trail and the trash stay behind, as
[backups and exports](data.md#import-an-export) says.

## Accounts

Everyone who can sign in to Home Assistant gets an account of their own the first time they open
Waymark. Nobody sees another's tasks unless they share them. When you remove someone's user from
Home Assistant, their account in Waymark stays until you remove it in Settings under People. Someone
whom you remove only from Waymark gets a new, empty account the next time they open it.

### Add Someone Before They Open Waymark

You can share projects with someone and give them tasks before their first visit:

1. In Settings under People, select **Add Someone** and enter the name they have in Home Assistant, as
   its **Settings**, **People**, **Users** shows it. Capitals do not matter.
2. Share projects with them and give them tasks. They get this account the first time they open Waymark.

If the names differ, or two users have the same one, select **Set Home Assistant ID** beside the person
and enter the user's ID, which Home Assistant shows when you open the user in that list. Waymark then goes
by the ID alone. If they already came in under another name and got an account of their own, remove
that account first.

## Reminders on Your Phone

On Android, the [Waymark app](#use-the-android-app) shows reminders without any setup here.

Browser notifications do not work inside Home Assistant, but its own app can show Waymark's reminders:

1. In Home Assistant, make an automation from this, with a webhook id that nobody can guess and
   your phone's action:

   ```yaml
   alias: Waymark reminders
   mode: queued
   triggers:
     - trigger: webhook
       webhook_id: choose-a-long-random-id
       allowed_methods: [POST]
       local_only: true
   actions:
     - action: notify.mobile_app_your_phone
       data:
         title: Waymark
         message: "{{ trigger.json.data.task.title | default('Test from Waymark') }}"
   ```

2. In Waymark, open Settings, then Integrations. Under Webhooks, add
   `http://homeassistant:8123/api/webhook/choose-a-long-random-id` and choose **Reminders** only.
3. Select **Send Test**.

Only the owner of the server can use an address inside Home Assistant. Each person needs an
automation and a webhook of their own. If Home Assistant itself serves HTTPS, use the address and
name on its certificate instead.

Email works, too: fill in a mail server on the app's **Configuration** page.

## Scripts and Agents

Programs cannot sign in to Home Assistant, so the API has a port of its own, which is closed until
you open it. It serves nothing but the [API](api.md), over HTTPS. Whoever has no token gets only its
description there, which is public anyway:

1. In Home Assistant, open **Settings**, then **Apps**, then **Waymark**, then **Configuration**.
   Under **Network**, enter `29296` (or another free port), save, and let the app restart.
2. In Waymark, open **Settings**, then **Integrations**, and make a token under **API Tokens**.
   Choose **Read Only** unless the program changes things.
3. Run the commands shown beside the token where the script or agent works. If you chose another
   port, put it in them.

A token opens Waymark as the person who made it, and nothing of Home Assistant. Do not give a
program one of Home Assistant's own long-lived tokens: those open the whole house.

- **Nabu Casa does not lead to the port.** At home, `homeassistant.local` or the device's address does.
  To use it from elsewhere, forward the port on your router, and only with
  [a certificate of your own](#use-home-assistants-certificate). It is then open to the whole
  internet, with the tokens as its only lock, so give each an end date.
- **Tokens outlive a Home Assistant user.** Home Assistant does not tell Waymark that you removed
  someone, so remove them in Waymark as well, under People. That ends their tokens.
- **The certificate is one Waymark makes**, about every two years. The app's log shows the new
  fingerprint, and each client has to [accept it](https.md#trust-it-in-the-command-line-client).

### Use Home Assistant's Certificate

If your Home Assistant has a name and a certificate of its own, such as one from Let's Encrypt, the API can
use both. Programs then trust it without being asked, and the commands beside a new token have that name:

1. On the app's **Configuration** page, enter the certificate's file in Home Assistant's `ssl` folder
   under **Certificate for the API**, usually `fullchain.pem`, and its key, usually `privkey.pem`.
2. Save, and let the app restart.

Waymark reads the files when it starts, so restart the app after the certificate is renewed. A daily
backup of the app does that by itself. If the files cannot be used, the app's log says why, and the
API has Waymark's own certificate until they can.

## Backups

Home Assistant's backups hold Waymark when the app is chosen in them. The app stops for a moment
meanwhile, so that its database is whole. Keep a copy somewhere else than on the same device.
Waymark's own [daily backups](data.md) are inside the app's data, and so in those backups.

## What Is Different

| Elsewhere                                         | In Home Assistant                                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Password, two-step sign-in, and signed-in devices | Home Assistant's, in your profile there                                                    |
| Invites                                           | Not needed: every user of Home Assistant can open Waymark, and can be added before they do |
| Opens without a connection                        | Needs a connection to open; once open, changes wait until it is back                       |
| An app of its own on a phone                      | The Android app, or installed from the full page, in the browser                           |
| API                                               | At a port of its own, closed until you open it                                             |
| Calendar links                                    | Left out: calendar apps cannot sign in to Home Assistant                                   |

## How It Is Protected

The app takes requests from Home Assistant's proxy at `172.30.32.2` only, so another app cannot
pretend to be you. The API's port is the exception: it takes tokens from anyone who can reach it, which
until you open it is the other apps in Home Assistant, and pays no heed to who a request says it is
from. It learns who is asking from headers that the proxy sets itself and removes from
what a browser sends. It can read Home Assistant's `ssl` folder, but not change it, and
gives that up with root once it has started. It has no access to Home Assistant's API, runs without root, and its page can
be framed only by Home Assistant's own.

These are the settings the app is started with, should you want to run the image behind Home
Assistant's proxy another way:

| Setting                  | Meaning                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `WAYMARK_HOME_ASSISTANT` | The IP address of the proxy. Every other address is turned away, and passwords are off |
| `WAYMARK_PLAIN_HTTP`     | Must be `true`: the proxy speaks plain HTTP, inside the device                         |
| `WAYMARK_API_PORT`       | A second port that has the API alone, over HTTPS                                       |
| `WAYMARK_API_TLS_CERT`   | A certificate file for that port; otherwise, Waymark makes one                         |
| `WAYMARK_API_TLS_KEY`    | The file with its key. Set both together                                               |

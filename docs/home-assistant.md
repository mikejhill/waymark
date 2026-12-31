# Waymark in Home Assistant

Waymark can run as an app (formerly add-on) of [Home Assistant](https://www.home-assistant.io/).
It then opens from Home Assistant's sidebar and goes by who is signed in there, with no password
of its own. Wherever you can reach Home Assistant, such as through Nabu Casa, you can reach
Waymark, and no port is opened for it.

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

### Install It as an App

Open the full page in the phone's or computer's browser, at an `https://` address such as Nabu Casa's,
and choose **Install app** or **Add to Home screen** in the browser's menu. Waymark then has an icon
and a window of its own. It needs a connection to open. If Waymark is removed from Home Assistant and
installed again, install the app again too, as its address is new.

At home, Home Assistant's phone app can use a local `http://` address, and **Open full page** then
opens that one. Open the `https://` address in the browser yourself to install Waymark.

## Bring Your Tasks Along

On the server you used before, open Settings, then Your Data, and choose Export Everything. In
Home Assistant, open the same page and import that file. History and the trash stay behind, as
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
| An app of its own on a phone                      | Installed from the full page, in the browser                                               |
| API tokens and calendar links                     | Left out: other programs cannot sign in to Home Assistant                                  |

## How It Is Protected

The server takes requests from Home Assistant's proxy at `172.30.32.2` only, so another app cannot
pretend to be you. It learns who is asking from headers that the proxy sets itself and removes from
what a browser sends. It has no access to Home Assistant's API, runs without root, and its page can
be framed only by Home Assistant's own.

These are the settings the app is started with, should you want to run the image behind Home
Assistant's proxy another way:

| Setting                  | Meaning                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `WAYMARK_HOME_ASSISTANT` | The IP address of the proxy. Every other address is turned away, and passwords are off |
| `WAYMARK_PLAIN_HTTP`     | Must be `true`: the proxy speaks plain HTTP, inside the device                         |

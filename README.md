<div align="center">
  <img src="icon.png" width="82" alt="">
  <h1>Cue · Private Contacts</h1>
  <p>An encrypted address book you can use offline. Keep it on one device or sync through your own Dropbox.</p>
  <p>
    <a href="https://yangit.github.io/cue/"><img src="https://img.shields.io/badge/Launch%20Cue-%E2%86%97-0675eb?style=for-the-badge" alt="Launch Cue"></a>
    <a href="#quick-start"><img src="https://img.shields.io/badge/Quick%20start-243449?style=for-the-badge" alt="Quick start"></a>
  </p>
  <p><a href="#install">Install</a> · <a href="#import-contacts">Import</a> · <a href="#dropbox-sync">Dropbox</a> · <a href="#backups-and-restore">Backups</a> · <a href="#self-hosting">Self-host</a> · <a href="#faq">FAQ</a></p>
</div>

![Desktop preview of Cue with sample contacts, groups and actions for a selected contact](screenshots/contacts.png)

## Quick start

**Want to look around first?** [Open Cue](https://yangit.github.io/cue/) and choose **Preview with sample contacts**. Try a search or open Birthdays. Preview changes disappear when you leave.

> [!IMPORTANT]
> **There is no password recovery.** Save your vault password somewhere safe. Neither a Dropbox login nor an encrypted backup can replace it.

1. **Create your vault.** Choose **Create local vault** and set a unique password. You can use Cue indefinitely without an account. Already have a Cue vault on Dropbox? Choose **Connect Dropbox** instead.
2. **Add contacts.** Select **+** for one person or **Settings → Import contacts** for a list. On phones, open the top-left menu to find Settings.
3. **Make a backup.** Choose **Settings → Download encrypted backup** and keep the file somewhere other than this device.

## Everyday use

| Find someone | Reach them | Remember birthdays |
| :---: | :---: | :---: |
| <img src="screenshots/search.png" width="245" alt="Search results showing names and companies"> | <img src="screenshots/contact.png" width="245" alt="Contact details with call, message, email and share controls"> | <img src="screenshots/birthdays.png" width="245" alt="Upcoming birthdays with the age each person will turn"> |

- **Search** by name, job title, company, phone number, email, Telegram username or notes. The list shows job title and company below each name when available.
- **Groups** let you organise contacts with labels. In the editor, tap **Add group…** to pick an existing group or type a new name and tap **Create**. Enter, comma or saving the contact also adds the name. Tap **×** to remove a label from that contact.
- Creating a contact inside a group selects that group automatically. Group names are lowercase: `Work` and `WORK` both become `work`.
- **Call or message** using the most recently edited number, or tap a specific number. Add a Telegram username with or without `@`. **Share** sends one contact as a vCard.
- **Paste formatted numbers** with a `+` country code. Cue displays `+7 (909) 232-23-23` and copies `+79092322323`. A pink number starts with `8` without a country code. Cue leaves it unchanged for you to review.
- **Birthdays** puts the next month first. The number beside a name is the age the person will turn. Enter `YYYY-MM-DD` or just `MM-DD` if you don’t know the year.
- **Move to Trash** asks for confirmation. Open **Trash** to restore a contact. When sync is enabled, deletions and restores travel to your other devices too.
- In **Trash**, choose **Delete permanently** for one contact or **Empty Trash** for all contacts, including those hidden by search. Confirm to remove them and any unshared photos. Cue keeps encrypted deletion markers in Dropbox so offline edits cannot bring contacts back. Existing backups and Dropbox version history are independent.

## Install

Open [Cue](https://yangit.github.io/cue/) online once. Install it **before importing** if you plan to use the standalone app: browsers and installed apps can have separate storage.

| Device | How to install |
| --- | --- |
| iPhone | Safari → **Share → Add to Home Screen** |
| Android | Chrome → **⋮ → Install app** or **Add to Home screen** |
| Mac | Safari → **File → Add to Dock**, or use Chrome’s install icon |

Launch the installed app online, then try opening it offline. You can browse and edit locally. Dropbox changes sync when you’re back online with the vault unlocked.

## Import contacts

In **Settings → Import contacts**, choose a `.vcf` or `.csv` file, or paste text. Select **Parse**, review the results and select **Save to Contacts**. Exact matches are skipped. Selecting a possible duplicate keeps both records.

<details>
<summary><strong>Try a vCard</strong> · paste one or several blocks</summary>

```vcf
BEGIN:VCARD
VERSION:3.0
FN:Alex Morgan
N:Morgan;Alex;;;
ORG:Example Company
TEL;TYPE=CELL:+14155550123
TEL;TYPE=WORK:+14155550124
EMAIL;TYPE=HOME:alex@example.com
BDAY:1990-04-12
END:VCARD
```

Repeat `TEL`, `EMAIL` or `ADR` for multiple values. Cue uses `X-TELEGRAM` for a Telegram username. Photos must be embedded; Cue does not fetch remote images.

</details>

<details>
<summary><strong>Try CSV</strong> · include the header row</summary>

```csv
name,phone,email,org,birthday,groups
Alex Morgan,+14155550123,alex@example.com,Example Company,1990-04-12,"Friends,Work"
Sam Lee,+14155550125,sam@example.com,,09-03,Friends
```

Use `name` for the full name and `org` for the company. Optional columns include `title`, `telegram`, `groups` and `notes`. Quote fields that contain commas.

</details>

## Dropbox sync

Dropbox is optional. Cue encrypts contacts and photos on your device before uploading them. No Dropbox credentials are needed for local use.

### First device

1. Open **Settings → Connect Dropbox** in the vault you want to share across your devices.
2. Select **Continue to Dropbox**, sign in to your own account and approve access. Cue already includes the public app key. **Stay connected** stores an encrypted refresh token on this device. Otherwise, reconnect after locking or reloading.
3. Leave Cue open and unlocked. In **Settings**, wait for **0 pending**, check for conflicts and confirm **Last synced** shows a time.

### Other devices

On the welcome screen choose **Connect Dropbox**, sign in to the same Dropbox account and enter your existing vault password. If prompted to create a new vault, check that you’re using the same account and Cue deployment as on your first device.

### Reading the sync bar

| During initial sync or after a save | Meaning |
| --- | --- |
| 🟡 Yellow | Cue is connecting, downloading contacts and photos, or sending saved changes to Dropbox. |
| 🟢 Green glow | Sync succeeded. The bar fades away. |
| 🔴 Red | Select the bar to open Settings and check errors or conflicts. |

**Settings → Sync now** shows live progress. If two devices change the same field differently, open **Conflicts** and compare the original, local and Dropbox versions. Choose a value, edit it manually or keep both where available. **Review later** keeps both versions for a later decision.

## Backups and restore

| What you need | Choose |
| --- | --- |
| A private copy of the full vault | **Settings → Download encrypted backup** |
| A fresh device without Dropbox | **Restore backup** on the welcome screen, then the original password |
| An existing vault | **Settings → Restore encrypted backup**, select the `.vault` file and enter its original password |
| Contacts for another address book | **Settings → Export vCard**, **Copy all VCF** or **Export CSV** |

Preview the counts before restoring. **Merge** adds missing contact IDs and keeps local versions of matching IDs, including Trash. **Replace** applies the backup versions and moves contacts absent from the backup to Trash. These changes sync to Dropbox if connected. The current vault password stays the same.

> [!WARNING]
> vCard, CSV and clipboard exports are **unencrypted**. They exclude Trash. CSV also excludes photos.

Keep independent backups even if you sync. Clearing website data, storage eviction or removing an installation can erase local changes. Test restoring in a separate browser profile before removing your original vault. Backups exclude Dropbox credentials.

## Device unlock and sign-out

Select **Remember me on this device** at the first vault password prompt or on a later unlock. You can also choose **Settings → Security → Remember this device**. Choose **Create passkey**, then **Verify passkey** and approve both prompts. Creating a passkey alone does not enable unlock. Cue reads back the wrapped vault key and checks that it decrypts the vault before confirming setup. Check **Settings → Security → Biometric unlock** for the result.

Cue requests verification when you reopen or refresh the app. If the browser blocks the prompt or the vault locked after 15 minutes of inactivity, tap **Unlock with biometrics**. Your device may offer a PIN or passcode. If the browser or passkey provider lacks WebAuthn PRF support, choose another provider or use your vault password. Enable this separately in each browser profile. Cue does not store your password.

**Brave on macOS:** If you see “This passkey does not support PRF” after using Touch ID, retry **Create passkey** and choose a different provider in the passkey picker. A provider can support Touch ID without supporting the PRF feature Cue needs. Finish with **Verify passkey**.

**Lock vault** keeps device unlock enabled. **Log out and forget device** removes the local unlock key. **Force logout other devices** requires your vault password and Dropbox. It creates an encrypted checkpoint; other Cue 2 devices forget their unlock key and require the password when they next check Dropbox. Use **Stay connected** for automatic checks. Offline, disconnected or older clients and independent backups cannot be locked remotely. This does not revoke Dropbox access or change your vault password.

## How privacy works

- Cue keeps its own address book. It does not read or write your system contacts. Calling, sharing and opening Telegram are actions you initiate.
- Your password protects a random vault key. Cue uses Web Crypto with PBKDF2-SHA-256 and AES-256-GCM. It stores the encrypted vault in IndexedDB and locks after 15 minutes of inactivity.
- Dropbox authorization uses OAuth with PKCE. The app caches static files for offline use and has no analytics. The hosting site serves the app code, so use a deployment you trust.

## Self-hosting

Cue is a static site. No package installation, build step or application server is required.

1. Fork this repository or copy its contents to a dedicated HTTPS site.
2. For GitHub Pages, choose **Settings → Pages → Deploy from a branch → `main` → `/ (root)`**. Keep the site URL’s trailing slash.
3. For Dropbox sync, create a scoped **App folder** app in the [Dropbox App Console](https://www.dropbox.com/developers/apps). Enable `account_info.read`, `files.metadata.read`, `files.content.read` and `files.content.write`. Allow public clients for PKCE and register your exact HTTPS site URL as a redirect URI. Replace `appKey` in `dropbox.js` with your public app key. Never publish secrets, tokens or real contact data.
4. Bump `version.js` when releasing changes. Add any new offline assets to `sw.js`.

## FAQ

<details>
<summary>Why does my address book look empty on another device?</summary>

Local data belongs to the browser profile and site URL where you created it. Check the original browser or installed app. To move it, restore an encrypted backup or connect the same Dropbox vault.

</details>

<details>
<summary>Why does Cue still open when the server is offline?</summary>

The app caches its files. **Settings → Application → Check &amp; reload** contacts the server directly. If it’s unavailable, you can continue using the cached version.

</details>

<details>
<summary>What’s the difference between Last updated and Last synced?</summary>

**Last updated** is when contact data last changed on this device. **Last synced** is the last successful Dropbox sync. Both use local device time. A sync with no changes updates only the second timestamp.

</details>

<details>
<summary>Dropbox says the redirect URI is invalid. What should I check?</summary>

Open the [official site](https://yangit.github.io/cue/) using the trailing slash. If you self-host, check the registered URI against your site URL. The protocol, hostname, port, path and trailing slash must match exactly. `localhost` and `127.0.0.1` are different hosts.

</details>

---

<p align="center"><a href="https://yangit.github.io/cue/"><strong>Open Cue ↗</strong></a> · <a href="lucide-LICENSE.txt">Lucide icons</a> · <a href="phone-LICENSE.txt">libphonenumber-js</a></p>

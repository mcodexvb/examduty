# Setting up the Exam Duty Roster for your college

Each college runs its **own copy** on a free Cloudflare account. It takes about
30 minutes and needs no programming.

## How it is built

- **Pages**: plain static files, built once by `npm run build` (Next.js export → `out/`).
- **API**: one Cloudflare Pages Function (`functions/api/[[route]].ts` → `worker/index.ts`) for sign-in, roles and data.
- **Data**: a Cloudflare **D1** database (SQLite). Tables are created automatically.
  Two people saving at the same moment can't overwrite each other: the later save is
  refused and the app reloads the latest data.
- No server to maintain and no Node.js at run time. Node is only used by Cloudflare's
  build step.

## What you need

- A free **Cloudflare** account.
- A free **Google Cloud** project, for "Sign in with Google".
- A copy of this code in a GitHub repository.

## 1. Create the Google sign-in client

1. Go to <https://console.cloud.google.com/> and create a project (e.g. "Exam Duty Roster").
2. **APIs & Services → OAuth consent screen**: choose *External*, set an app name and
   support email, and publish it (*In production*). Only people you register in the
   app get in.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: **Web application**
   - Authorised JavaScript origins: your site address, e.g.
     `https://examduty.pages.dev` (add `http://localhost:8787` for testing)
   - No redirect URIs are needed.
4. Copy the **Client ID** (ends in `.apps.googleusercontent.com`). No client secret is needed.

## 2. Create the database

Cloudflare dashboard → **Storage & Databases → D1 → Create database**. Name it e.g.
`examduty`, and choose a location near you. Copy its **Database ID** into `wrangler.jsonc`:

```jsonc
"d1_databases": [
  { "binding": "DB", "database_name": "examduty", "database_id": "<your id>" }
]
```

Also set `"name"` at the top of `wrangler.jsonc` to your Pages project name (e.g. `examduty`).

## 3. Deploy on Cloudflare Pages from GitHub

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → choose your repo.
2. Build settings:
   - Framework preset: **None**
   - Build command: `npm run build`
   - Build output directory: `out`
   - (Build) environment variables: `NEXT_PUBLIC_START_EMPTY` = `1` for a new college
     (no sample exam committees on the About page); optional `NEXT_PUBLIC_APP_TITLE`.
3. **Save and Deploy.** The site appears at `https://<project-name>.pages.dev`.
   The D1 binding (`DB`) comes from `wrangler.jsonc` automatically.
4. Project → **Settings → Variables and Secrets** → add these as **Secrets**
   (for *Production*):

| Name | Value |
|---|---|
| `AUTH_SECRET` | a long random string (40+ characters) |
| `BACKUP_ENCRYPTION_KEY` | another long random string. **Keep it safe and never change it**: data stored with it can't be read without it |
| `GOOGLE_CLIENT_ID` | the Client ID from step 1 |
| `ADMIN_EMAILS` | your Google email(s), comma-separated. These are always Admin |
| `ADMIN_PASSWORD` | *optional*: emergency admin password for first setup or if Google is down |

   To make a random string: `openssl rand -base64 48`, or any password generator.
5. **Deployments → Retry deployment** (secrets apply from the next deployment), then add
   the site address to the Google client's *Authorised JavaScript origins* (step 1.3).

## 4. First sign-in and settings

1. **Sign in with Google** using an email from `ADMIN_EMAILS`.
2. **Admin** (top menu, visible only to Admins):
   - **College**: full name (printed under signatures) and short name (used in titles).
   - **Rooms**: every exam room with its usual maximum students and floor (0 = ground).
   - **Shifts**: names and default times.
   - **Rules**: female invigilator per room; Morning-section teachers out of Shift 2;
     seniors on lower floors (age cut-offs); invigilators per student.
   - **Remuneration**: currency and hourly rates.
   - **Users & roles**: Google emails of Exam in-charge(s) and Exam Committee Members.
   - **Don't-pair list**: colleagues who should not share an exam room.
   - **Data & backups**: download/restore a full backup, update faculty from a JSON file
     (merged by ID — duty counts and anything not in the file are kept), reset.
3. **Faculty**: add or import teachers. For each one, set type (Associate/Assistant
   Professor, SACT-I, SACT-II…), FID days, gender, section (Morning/Day), approximate
   birth year, date of joining and **Google email**. Special duty arrangements
   ("never on duty", "only in rooms of 4+ invigilators") are set on the teacher's page;
   the reason goes in a private note only Admins see.
4. Give the exam office the **room list template** (Duty Roster → Import rooms → Excel).
   It has three columns: Room No., Number of Students, Invigilators Required (optional).
   In the app you choose the date and shift, paste the columns, and Smart Fill places teachers.

## Roles

| Role | Can do |
|---|---|
| **Admin** | Everything: the Admin area (settings, users, activity log, Don't-pair list, backups), faculty records, and all below |
| **Exam in-charge** | Make and save duty charts, Smart Fill/Reshuffle, room-plan import; sees the Don't-pair list |
| **Exam Committee Member** | See and print all charts, the dashboard and remuneration reports; sees the Don't-pair list; no editing |
| **Teacher** | Only their own duties and remuneration (phone-friendly page) |

- Teachers need no separate account: a Google email on an active faculty record is enough.
- Removing a user or changing a role takes effect immediately.
- To change what a role can do, edit the table in `lib/roles.ts`.

## Privacy

- Everything in the database is encrypted with `BACKUP_ENCRYPTION_KEY`.
- The Don't-pair list goes only to Admin, Exam in-charge and Exam Committee; only Admin can change it.
- Owner accounts (`ADMIN_EMAILS`) are never sent to any browser, so no one can see who they are.
- Birth years and special duty arrangements go only to Admin and Exam in-charge; emails and
  private notes only to Admin.
- **Activity log** (Admin → Activity log): sign-ins (and refused sign-ins), visits, roster saves and
  deletions, restores and resets, faculty/settings/user/Don't-list changes, prints and downloads —
  with time, person, device, approximate place and IP. Who, details, IP and device are encrypted;
  entries older than about 13 months are removed automatically.
- The public page files contain no faculty data. Everything comes from the API after sign-in.

## Moving an existing deployment here

1. On the old site, sign in as Admin and download a backup (Dashboard → Backup).
2. Set up the new site as above, using the **same** `AUTH_SECRET` if you like (not required).
3. Sign in to the new site as Admin and **restore** the backup file.
4. The Don't-pair list moves across the first time an Admin or Exam in-charge opens the
   new site in the browser that held it; otherwise re-enter it in Admin → Don't-pair list.

## Developing or testing on your own computer

```bash
npm install
cp .dev.vars.example .dev.vars      # fill in test values
npm run preview                     # builds the pages and runs everything at http://localhost:8787
```

`npm run preview` uses a local copy of D1 (in `.wrangler/`), so no Cloudflare account is
needed for testing. For live editing of the pages, run `npm run dev:api` in one terminal
and `npm run dev` in another (the pages are then at http://localhost:3000).

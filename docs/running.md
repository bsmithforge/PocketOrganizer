# Running PocketOrganizer

PocketOrganizer is still being built, so there is no published image yet. These steps work today and will stay the same.

## Start

You need Docker. From a copy of this repository:

```sh
docker compose up -d --build
```

Then open http://localhost:3000. If that port is taken, choose another with `PORT=8080 docker compose up -d --build`.

The first screen asks for a **setup code**, so that nobody else can claim your install before you do. It is in the log:

```sh
docker compose logs pocketorganizer
```

Everything you add is kept in a Docker volume called `data`, separate from the app, so replacing the app never touches it.

## Settings

All of them are optional. Put them in a file called `.env` beside `compose.yaml`, one on each line, such as `APP_URL=https://things.example.com`. Then run `docker compose up -d` again.

| Setting | Default | Use |
|---|---|---|
| `APP_URL` | None | The public address, such as `https://things.example.com` |
| `PORT` | `3000` | The port to open in your browser |
| `DATA_DIR` | `/data` in the container, `data` elsewhere | Where the database, uploads and backups live |
| `APP_SECRET` | Made on first start and kept in the data folder | Protects sign-ins and stored keys. At least 32 characters. Changing it signs everyone out |
| `SETUP_CODE` | Made on first start and shown in the log | Claims a new install. At least 8 characters |
| `TRUSTED_PROXIES` | `0` | How many proxies stand in front of PocketOrganizer |
| `MAX_UPLOAD_MB` | `25` | The largest file that can be added, up to 2000 |
| `MAX_IMPORT_MB` | `500` | The most that files, a folder or a zip brought in at once can have, up to 20000. Each file in it is still limited by `MAX_UPLOAD_MB` |

If a setting is wrong, PocketOrganizer doesn't start, and the log lists every problem.

## Put it on the internet

Passwords need HTTPS anywhere but your own computer. Container hosts provide it. On your own server, put a proxy such as Caddy in front of PocketOrganizer. Then set:

- `APP_URL` to the public address, starting with `https://`. Links use it, and sign-ins are then only ever sent over HTTPS.
- `TRUSTED_PROXIES` to `1`, or to the number of proxies if there are more. PocketOrganizer limits how often each visitor can get a password wrong. Without this setting, everyone behind the proxy shares one limit. Don't set it if there is no proxy, because visitors could then avoid the limit.

Many proxies refuse large uploads by themselves. nginx stops at 1 MB, until you raise its `client_max_body_size` to at least `MAX_UPLOAD_MB`, or `MAX_IMPORT_MB` for bringing in files.

What someone brings in waits in `uploads` in the data folder while they look at what it would do, for an hour at most. Each person can have three waiting, so that folder can briefly need three times `MAX_IMPORT_MB` for each person bringing something in. It is emptied whenever PocketOrganizer starts.

## When someone can't sign in

Anyone who manages people can open that person's page and make a link for a new password. If nobody is left who can, run this on the server:

```sh
docker compose exec pocketorganizer pocketorganizer reset-password sam@example.com
```

It prints a link that works once, for 7 days.

## Back up

This works while PocketOrganizer is running:

```sh
docker compose exec pocketorganizer pocketorganizer backup
```

It says where it saved the backup, such as `Backup saved in /data/backups/2026-12-15-193012`. The last part is its name. The backup is a folder with the database, the uploads, the themes and the app secret. It is still on the same disk as everything else, so copy it somewhere safe, starting with your own home folder:

```sh
docker compose cp pocketorganizer:/data/backups/2026-12-15-193012 ~/
```

Keep it as safe as a password, because it holds everyone's details and the secret. If you set `APP_SECRET` yourself, keep a copy of that too.

## Restore

Stop PocketOrganizer, restore by name, and start it again:

```sh
docker compose stop
docker compose run --rm pocketorganizer restore 2026-12-15-193012
docker compose up -d
```

What was there before is set aside, not deleted. The command prints where.

**On another computer, or after losing the volume,** use this as the second step instead. It hands your copy to the container:

```sh
docker compose run --rm -v ~/2026-12-15-193012:/backup:ro pocketorganizer restore /backup
```

## Themes

A theme changes how everything looks, for those who choose it. Put its folder in `themes` in the data folder, and it appears in the menu with light and dark, without a restart:

```sh
docker compose cp ~/my-theme pocketorganizer:/data/themes/
```

Only add themes you trust. [themes.md](themes.md) says why, and how to make one.

## Update

```sh
git pull
docker compose up -d --build
```

If the new version changes the database, PocketOrganizer first saves a copy of it in `/data/backups`, and keeps the newest three. If the update fails, nothing is changed.

To go back to an older version, use the copy made before the update. An older PocketOrganizer refuses a database that a newer one has changed:

```sh
docker compose stop
docker compose run --rm pocketorganizer restore before-update-2026-12-15-193012.db
```

## When it won't start

PocketOrganizer stops with an explanation instead of risking your data. The log says what to do when:

- the database is damaged
- the database is missing, but other parts of an install are still there
- the database was made by a newer version
- another copy of PocketOrganizer is using the same data folder

It also warns you if no volume is attached, because everything would then be lost with the container.

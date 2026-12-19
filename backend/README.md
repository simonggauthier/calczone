# calczone sync backend

Keeps calczone's session on a server, so it's backed up and follows you to another machine. The
app stays local first: it works from its own `session.json`, pushes each save here in the
background, and takes the server's copy at launch when it's newer (journal #71).

Plain PHP 8.1+ with `pdo_sqlite` and `openssl`, no framework and no Composer, so it runs on any PHP
host. Data is one SQLite file.

## Run it locally

```sh
php -S localhost:8080 backend/public/index.php     # index.php is the router script
php backend/bin/admin.php user:add simon            # prints a pairing code for the first device
```

In calczone, `pair("<code>")` in a sheet, after setting `syncServer` in `src/shared/defaults.json`
to `http://localhost:8080` (it pairs only with that server). The app refuses plain `http` for
anything but localhost.

Settings (`config.php`), from environment variables:

- `CALCZONE_DB`: the SQLite file (default `backend/data/calczone.sqlite`, gitignored), created
  with its folder.
- `CALCZONE_MAX_BODY`: the largest request, in bytes (default 16 MiB). PHP's own
  `post_max_size` doesn't apply to the JSON bodies, which are read raw.
- `CALCZONE_CODE_LIFETIME`: how long a pairing code lasts, in seconds (default 15 minutes).
- `CALCZONE_ADMIN_TOKEN_HASH`: the SHA-256 (hex) of the admin token, which turns on the admin API
  (below). Off by default.

`config.local.php`, next to `config.php` and not in git, overrides both: it returns an array of
the settings it changes (`db`, `adminTokenHash`...). The deploy workflow writes it.

## Deploy

Anywhere: serve `backend/public/` over HTTPS, as the document root or a subfolder (routes match
from `/v1/`, so the app's server URL is the folder's, like `https://example.com/calczone`). On
Apache, `public/.htaccess` sends every request to `index.php`; elsewhere, route everything to it.
The database must be writable by PHP, with its folder (SQLite writes a journal next to it), and
outside what's served. The app refuses plain `http` for anything but localhost.

### A shared host, by SFTP, from GitHub

`.github/workflows/deploy-backend.yml` uploads `backend/` by SFTP (with `lftp`) on each push to
`main` that changes it (and from Actions > Deploy the backend > Run workflow). `data/`, `tests/`
and this README are never sent, and nothing is deleted on the server: the database is never
touched, and a file removed from the repo stays there, unused (delete it by hand if you like).
The server's key isn't checked (`sftp:auto-confirm`), as in the city project's deploy. It's for
an Apache (or LiteSpeed) host that serves `.htaccess` files, with PHP 8.1+, `pdo_sqlite` and `openssl`:

- The whole `backend/` folder lands in `calczone/` in the account's home folder (or the folder in
  `FTP_SERVER_DIR`), which the site serves as `/calczone`, and
  `backend/.htaccess` sends every request to `public/index.php`: `src/`, `bin/`, `data/` and the
  settings can't be downloaded. The server URL is `https://example.com/calczone`.
- Without a shell (an SFTP-only account), the admin CLI can't run there: the admin API below
  does what it does, with an admin token. The workflow uploads only the token's SHA-256, in
  `config.local.php`.
- The database is `data/calczone.sqlite` in that folder, unreachable through `.htaccess`. If your
  account reaches above the site's folder, put it there instead: set `CALCZONE_DB` to an
  absolute path (your host's control panel shows the home folder's, like
  `/home/<account>/calczone-data/calczone.sqlite`).

Setup, once:

1. Make an admin token: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
   Keep it in your password manager.
2. In the GitHub repository, Settings > Secrets and variables > Actions:
   - Secrets: `FTP_SERVER` (the SFTP host, like `ssh.example.com`: no `sftp://`, no port),
     `FTP_USERNAME`, `FTP_PASSWORD`, `CALCZONE_ADMIN_TOKEN` (the token).
   - Variables, optional: `FTP_SERVER_DIR`, the folder to deploy to from the account's home,
     ending in `/` (`calczone/` by default; `public_html/calczone/` if the site's folder is
     below it), `FTP_PORT` (22), `CALCZONE_DB`.
3. Run the workflow (push a change to `backend/`, or Run workflow), then check the API answers:
   `curl https://example.com/calczone/v1/` gives `{"error":"not found"}` as JSON. A `500` is
   usually PHP missing `pdo_sqlite`, or a database folder PHP can't write: the host's PHP error
   log says which. An HTML page instead: `.htaccess` isn't applied (not Apache, or
   `AllowOverride None`).
4. Check the code can't be read: `curl https://example.com/calczone/config.php` and
   `.../src/Api.php` must give that same JSON `404`, not PHP source.
5. In calczone, `pair("<admin token>")` in a sheet gets a code from the admin API and connects.

Changing the token: change the secret and run the workflow again.

## Admin API

The admin CLI's commands over HTTPS, for a host without a shell. Each request carries the admin
token in `X-Calczone-Admin-Token`; the server compares its SHA-256 with `adminTokenHash` (in
`config.local.php`, or `CALCZONE_ADMIN_TOKEN_HASH`). Without one set, these routes are `404`.

| Request | Answer |
| --- | --- |
| `POST /v1/admin/users/<name>/pairing-codes` | `201 {code, expiresAt, newUser}`: a pairing code, creating the user first if needed (`newUser: true`) |
| `GET /v1/admin/users/<name>/devices` | `200 {devices: [{id, name, createdAt, lastSeenAt, revokedAt}]}`; `404` no such user |
| `DELETE /v1/admin/devices/<id>` | `204`: the device is revoked; `404` no such active device |

A wrong or missing token is a `401`. In calczone, `pair("<admin token>")` in a sheet gets a code
this way and connects with it (`docs/language.md`, "The app"). By hand:

```sh
curl -X POST -H "X-Calczone-Admin-Token: $TOKEN" https://example.com/calczone/v1/admin/users/simon/pairing-codes
```

## Admin CLI

```
php backend/bin/admin.php user:add <name>       creates a user and prints a pairing code
php backend/bin/admin.php code <name>           prints a new pairing code for the user
php backend/bin/admin.php devices <name>        lists the user's devices
php backend/bin/admin.php device:revoke <id>    revokes a device
```

## Devices and signatures

Each device has its own ECDSA P-256 key pair, made by the app. The private key never leaves the
device (stored encrypted with Electron's safeStorage); the server keeps only public keys. A device
joins with a one-time pairing code, from the admin CLI or API, or from one of the user's devices
(`POST /v1/pairing-codes`, which the app no longer asks for), valid 15
minutes and stored only as a hash.

Every request but registering a device is signed, with these headers:

- `X-Calczone-Device`: the device's id
- `X-Calczone-Time`: Unix time in ms; refused if more than 5 minutes from the server's
- `X-Calczone-Nonce`: 16 to 64 of `[A-Za-z0-9_-]`, used only once
- `X-Calczone-Signature`: base64 of the DER ECDSA SHA-256 signature of
  `METHOD\nPATH\nTIME\nNONCE\nSHA256(BODY) in hex` (PATH as requested, without the query)

Anything wrong is a `401`.

## API

JSON in and out; errors are `{"error": "..."}`.

| Request | Signed | Answer |
| --- | --- | --- |
| `POST /v1/devices {code, publicKey, name}` | no | `201 {deviceId}`; `403` wrong, used or expired code; `400` a key that isn't P-256 PEM |
| `POST /v1/pairing-codes` | yes | `201 {code, expiresAt}`: a code for another device of the same user |
| `DELETE /v1/devices/self` | yes | `204`: this device is revoked |
| `GET /v1/sessions/default` | yes | `200 {revision, language, updatedAt, updatedBy, session}`; `404` none yet |
| `PUT /v1/sessions/default {baseRevision, language, session}` | yes | `200 {revision}`; `409 {reason, revision, language}` |

`session` is the app's session JSON, as a string. `language` is the calczone language version it
was written in (`LANGUAGE_VERSION`). A `PUT` names the revision it replaces (`null`: none yet):

- `409` with `reason: "conflict"` if that isn't the current revision: another device saved since.
- `409` with `reason: "newer-language"` if the stored session is from a newer language version: an
  older calczone can't read it, so it mustn't replace it.

Each user has one session, `default`; the route takes other names (`[a-z0-9-]`, for File > Open /
Save As, journal #7), which the app doesn't use yet.

## Tests

`npm run test:backend` (from the repository root) starts `php -S` on a temporary database and
drives the API with the app's own client (`src/main/sync/api-client.ts`): `backend/tests/`.

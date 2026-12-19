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

In calczone: File > Sync…, server `http://localhost:8080`, and the code. The app refuses plain
`http` for anything but localhost.

Settings (`config.php`), from environment variables:

- `CALCZONE_DB`: the SQLite file (default `backend/data/calczone.sqlite`, gitignored), created
  with its folder.
- `CALCZONE_MAX_BODY`: the largest request, in bytes (default 16 MiB). PHP's own
  `post_max_size` doesn't apply to the JSON bodies, which are read raw.
- `CALCZONE_CODE_LIFETIME`: how long a pairing code lasts, in seconds (default 15 minutes).

## Deploy

Serve `backend/public/` as the document root (or a subfolder: routes match from `/v1/`), over
HTTPS. On Apache, `public/.htaccess` sends every request to `index.php`; elsewhere, route
everything to it. Keep the database outside the document root (`CALCZONE_DB`), writable by PHP,
with its folder (SQLite writes a journal next to it).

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
joins with a one-time pairing code, from the CLI or from one of the user's devices, valid 15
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

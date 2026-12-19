<?php
// The backend's settings. Environment variables override the defaults, so tests and deployments
// don't edit this file.

declare(strict_types=1);

return [
    // The SQLite database file, created with its folder on first use.
    'db' => getenv('CALCZONE_DB') ?: __DIR__ . '/data/calczone.sqlite',
    // The largest session accepted, in bytes of request body.
    'maxBodyBytes' => (int) (getenv('CALCZONE_MAX_BODY') ?: 16 * 1024 * 1024),
    // How far a signed request's time may be from the server's, in ms.
    'clockSkewMs' => 5 * 60 * 1000,
    // How long a pairing code can be used, in seconds.
    'codeLifetimeSeconds' => (int) (getenv('CALCZONE_CODE_LIFETIME') ?: 15 * 60),
];

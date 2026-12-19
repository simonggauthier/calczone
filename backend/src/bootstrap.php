<?php
// Loads the backend's classes and settings, for the front controller and the admin CLI. No
// Composer: a handful of files.

declare(strict_types=1);

require_once __DIR__ . '/HttpError.php';
require_once __DIR__ . '/Database.php';
require_once __DIR__ . '/Signature.php';
require_once __DIR__ . '/Devices.php';
require_once __DIR__ . '/Sessions.php';
require_once __DIR__ . '/Api.php';

/** @return array{db: string, maxBodyBytes: int, clockSkewMs: int, codeLifetimeSeconds: int, adminTokenHash: ?string} */
function calczone_config(): array
{
    return require __DIR__ . '/../config.php';
}

function calczone_now_ms(): int
{
    return (int) floor(microtime(true) * 1000);
}

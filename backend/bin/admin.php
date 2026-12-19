<?php
// Admin CLI, run on the server: php backend/bin/admin.php <command>. Uses the same database as
// the API (CALCZONE_DB or config.php).
//
//   user:add <name>          creates a user and prints a pairing code for its first device
//   code <name>              prints a new pairing code for the user
//   devices <name>           lists the user's devices
//   device:revoke <id>       revokes a device: its requests are refused from now on

declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use Calczone\Database;
use Calczone\Devices;
use Calczone\HttpError;

function fail(string $message): never
{
    fwrite(STDERR, $message . PHP_EOL);
    exit(1);
}

function print_code(PDO $db, int $userId, array $config): void
{
    $code = Devices::createCode($db, $userId, calczone_now_ms(), $config['codeLifetimeSeconds']);
    echo 'Pairing code: ' . $code['code'] . ' (expires ' . date('Y-m-d H:i T', intdiv($code['expiresAt'], 1000)) . ')' . PHP_EOL;
}

$config = calczone_config();
$db = Database::open($config['db']);
[$command, $argument] = [$argv[1] ?? '', $argv[2] ?? ''];

try {
    switch ($command) {
        case 'user:add':
            if (Devices::userId($db, $argument) !== null) {
                fail("User $argument already exists: use `code $argument` for a pairing code.");
            }
            print_code($db, Devices::addUser($db, $argument, calczone_now_ms()), $config);
            break;
        case 'code':
            $userId = Devices::userId($db, $argument) ?? fail("No user $argument.");
            print_code($db, $userId, $config);
            break;
        case 'devices':
            $userId = Devices::userId($db, $argument) ?? fail("No user $argument.");
            foreach (Devices::list($db, $userId) as $device) {
                $seen = $device['last_seen_at'] === null ? 'never seen' : 'last seen ' . date('Y-m-d H:i', intdiv((int) $device['last_seen_at'], 1000));
                $revoked = $device['revoked_at'] === null ? '' : ', revoked';
                echo "{$device['id']}  {$device['name']} ($seen$revoked)" . PHP_EOL;
            }
            break;
        case 'device:revoke':
            echo Devices::revoke($db, $argument, calczone_now_ms()) ? "Revoked $argument." . PHP_EOL : fail("No active device $argument.");
            break;
        default:
            fail("Usage: php admin.php user:add <name> | code <name> | devices <name> | device:revoke <id>");
    }
} catch (HttpError $error) {
    fail($error->getMessage());
}

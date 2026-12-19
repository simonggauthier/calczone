<?php
// The SQLite database, opened through PDO, with its schema brought up to date on open.

declare(strict_types=1);

namespace Calczone;

use PDO;

final class Database
{
    // MIGRATIONS[v - 1] turns a version v - 1 database into a version v one (PRAGMA user_version).
    // Append only: an existing migration never changes.
    private const MIGRATIONS = [
        <<<'SQL'
        CREATE TABLE users (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE devices (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id),
            name TEXT NOT NULL,
            public_key TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            last_seen_at INTEGER,
            revoked_at INTEGER
        );
        CREATE TABLE pairing_codes (
            code_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id),
            expires_at INTEGER NOT NULL,
            used_at INTEGER
        );
        CREATE TABLE sessions (
            user_id INTEGER NOT NULL REFERENCES users(id),
            name TEXT NOT NULL,
            revision INTEGER NOT NULL,
            language INTEGER NOT NULL,
            data TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            updated_by TEXT NOT NULL REFERENCES devices(id),
            PRIMARY KEY (user_id, name)
        );
        CREATE TABLE nonces (
            device_id TEXT NOT NULL,
            nonce TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            PRIMARY KEY (device_id, nonce)
        );
        SQL,
    ];

    public static function open(string $path): PDO
    {
        $folder = dirname($path);
        if (!is_dir($folder)) {
            mkdir($folder, 0700, true);
        }
        $db = new PDO('sqlite:' . $path, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $db->exec('PRAGMA foreign_keys = ON');
        $db->exec('PRAGMA busy_timeout = 5000');
        $db->exec('PRAGMA journal_mode = WAL');
        self::migrate($db);
        return $db;
    }

    private static function migrate(PDO $db): void
    {
        $version = (int) $db->query('PRAGMA user_version')->fetchColumn();
        for ($v = $version + 1; $v <= count(self::MIGRATIONS); $v++) {
            $db->exec('BEGIN IMMEDIATE');
            try {
                $db->exec(self::MIGRATIONS[$v - 1]);
                $db->exec("PRAGMA user_version = $v");
                $db->exec('COMMIT');
            } catch (\Throwable $error) {
                $db->exec('ROLLBACK');
                throw $error;
            }
        }
    }
}

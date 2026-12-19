<?php
// Users' devices and the one-time pairing codes that add them. A code comes from the admin CLI or
// API (a user's first device) or from one of the user's devices (the next ones).

declare(strict_types=1);

namespace Calczone;

use PDO;

final class Devices
{
    // No 0/O, 1/I/L: codes are read off one screen and typed on another.
    private const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

    public static function addUser(PDO $db, string $name, int $nowMs): int
    {
        if (!preg_match('/^[A-Za-z0-9_.-]{1,64}$/', $name)) {
            throw new HttpError(400, 'a user name is 1 to 64 of A-Z a-z 0-9 _ . -');
        }
        $db->prepare('INSERT INTO users (name, created_at) VALUES (?, ?)')->execute([$name, $nowMs]);
        return (int) $db->lastInsertId();
    }

    public static function userId(PDO $db, string $name): ?int
    {
        $select = $db->prepare('SELECT id FROM users WHERE name = ?');
        $select->execute([$name]);
        $id = $select->fetchColumn();
        return $id === false ? null : (int) $id;
    }

    /**
     * A new pairing code for the user, shown as XXXXX-XXXXX; only its hash is stored.
     *
     * @return array{code: string, expiresAt: int}
     */
    public static function createCode(PDO $db, int $userId, int $nowMs, int $lifetimeSeconds): array
    {
        $chars = '';
        for ($i = 0; $i < 10; $i++) {
            $chars .= self::CODE_ALPHABET[random_int(0, strlen(self::CODE_ALPHABET) - 1)];
        }
        $expiresAt = $nowMs + $lifetimeSeconds * 1000;
        $db->prepare('INSERT INTO pairing_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)')
            ->execute([self::hashCode($chars), $userId, $expiresAt]);
        return ['code' => substr($chars, 0, 5) . '-' . substr($chars, 5), 'expiresAt' => $expiresAt];
    }

    // Registers a device's public key with a pairing code, which is then used up. Returns its id.
    public static function register(PDO $db, string $code, string $publicKey, string $name, int $nowMs): string
    {
        $name = trim($name);
        if ($name === '' || mb_strlen($name) > 100) {
            throw new HttpError(400, 'a device name is 1 to 100 characters');
        }
        self::checkPublicKey($publicKey);
        $db->exec('BEGIN IMMEDIATE');
        try {
            $select = $db->prepare('SELECT user_id FROM pairing_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?');
            $select->execute([self::hashCode($code), $nowMs]);
            $userId = $select->fetchColumn();
            if ($userId === false) {
                throw new HttpError(403, 'the pairing code is wrong, used or expired');
            }
            $db->prepare('UPDATE pairing_codes SET used_at = ? WHERE code_hash = ?')->execute([$nowMs, self::hashCode($code)]);
            $id = self::uuid();
            $db->prepare('INSERT INTO devices (id, user_id, name, public_key, created_at) VALUES (?, ?, ?, ?, ?)')
                ->execute([$id, $userId, $name, $publicKey, $nowMs]);
            $db->exec('COMMIT');
            return $id;
        } catch (\Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
    }

    // Revokes a device: its requests are refused from now on. False if it wasn't active.
    public static function revoke(PDO $db, string $deviceId, int $nowMs): bool
    {
        $update = $db->prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL');
        $update->execute([$nowMs, $deviceId]);
        return $update->rowCount() > 0;
    }

    /** @return list<array<string, mixed>> */
    public static function list(PDO $db, int $userId): array
    {
        $select = $db->prepare('SELECT id, name, created_at, last_seen_at, revoked_at FROM devices WHERE user_id = ? ORDER BY created_at');
        $select->execute([$userId]);
        return $select->fetchAll();
    }

    // Case and separators don't matter when typing a code.
    private static function hashCode(string $code): string
    {
        return hash('sha256', preg_replace('/[^A-Z0-9]/', '', strtoupper($code)));
    }

    // Only ECDSA P-256 public keys, in PEM, are accepted.
    private static function checkPublicKey(string $pem): void
    {
        $key = openssl_pkey_get_public($pem);
        $details = $key === false ? false : openssl_pkey_get_details($key);
        if (!$details || $details['type'] !== OPENSSL_KEYTYPE_EC || ($details['ec']['curve_name'] ?? '') !== 'prime256v1') {
            throw new HttpError(400, 'the public key must be an ECDSA P-256 key in PEM');
        }
    }

    private static function uuid(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }
}

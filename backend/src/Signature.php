<?php
// Checks a signed request: every request but registering a device is signed by the device's
// private key, which never leaves the app. The server holds only public keys.
//
// Headers: X-Calczone-Device (its id), X-Calczone-Time (Unix time in ms), X-Calczone-Nonce (16 to
// 64 of [A-Za-z0-9_-], used once), X-Calczone-Signature (base64 of the DER ECDSA P-256 SHA-256
// signature). The signed text is "METHOD\nPATH\nTIME\nNONCE\nSHA256(BODY) in hex".

declare(strict_types=1);

namespace Calczone;

use PDO;

final class Signature
{
    // The text a request's signature covers.
    public static function signedText(string $method, string $path, string $time, string $nonce, string $body): string
    {
        return implode("\n", [strtoupper($method), $path, $time, $nonce, hash('sha256', $body)]);
    }

    /**
     * The device that signed the request: ['id', 'user_id', 'name']. Throws a 401 for anything
     * wrong, without saying what, except a clock too far off (so its owner can fix it).
     *
     * @param array<string, string> $headers lowercase names
     * @return array{id: string, user_id: int, name: string}
     */
    public static function verify(PDO $db, string $method, string $path, string $body, array $headers, int $nowMs, int $skewMs): array
    {
        $deviceId = $headers['x-calczone-device'] ?? '';
        $time = $headers['x-calczone-time'] ?? '';
        $nonce = $headers['x-calczone-nonce'] ?? '';
        $signature = base64_decode($headers['x-calczone-signature'] ?? '', true);
        if ($deviceId === '' || !preg_match('/^\d{1,16}$/', $time) || !preg_match('/^[A-Za-z0-9_-]{16,64}$/', $nonce) || !$signature) {
            throw new HttpError(401, 'unsigned request');
        }
        if (abs($nowMs - (int) $time) > $skewMs) {
            throw new HttpError(401, 'request time is too far from the server\'s: check the clock');
        }
        $select = $db->prepare('SELECT id, user_id, name, public_key FROM devices WHERE id = ? AND revoked_at IS NULL');
        $select->execute([$deviceId]);
        $device = $select->fetch();
        if (!$device) {
            throw new HttpError(401, 'unknown device');
        }
        $text = self::signedText($method, $path, $time, $nonce, $body);
        if (openssl_verify($text, $signature, $device['public_key'], OPENSSL_ALGO_SHA256) !== 1) {
            throw new HttpError(401, 'bad signature');
        }
        // A nonce is kept until its request's time is out of the window, so a replay is refused
        // either way.
        $db->prepare('DELETE FROM nonces WHERE expires_at < ?')->execute([$nowMs]);
        $insert = $db->prepare('INSERT OR IGNORE INTO nonces (device_id, nonce, expires_at) VALUES (?, ?, ?)');
        $insert->execute([$deviceId, $nonce, (int) $time + $skewMs]);
        if ($insert->rowCount() === 0) {
            throw new HttpError(401, 'replayed request');
        }
        $db->prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?')->execute([$nowMs, $deviceId]);
        return ['id' => $device['id'], 'user_id' => (int) $device['user_id'], 'name' => $device['name']];
    }
}

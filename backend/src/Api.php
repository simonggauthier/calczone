<?php
// The API's routes: a request in, a status and a JSON body out. See README.md for the API.

declare(strict_types=1);

namespace Calczone;

use PDO;

final class Api
{
    /** @param array{maxBodyBytes: int, clockSkewMs: int, codeLifetimeSeconds: int, adminTokenHash: ?string} $config */
    public function __construct(private readonly PDO $db, private readonly array $config)
    {
    }

    /**
     * @param string $path the request's path, as signed; may have a prefix before /v1/ (a subfolder)
     * @param array<string, string> $headers lowercase names
     * @return array{0: int, 1: array<string, mixed>|null} status and body
     */
    public function handle(string $method, string $path, string $body, array $headers, int $nowMs): array
    {
        try {
            if (strlen($body) > $this->config['maxBodyBytes']) {
                throw new HttpError(413, 'the request is too large');
            }
            return $this->route(strtoupper($method), $path, $body, $headers, $nowMs);
        } catch (HttpError $error) {
            return [$error->status, ['error' => $error->getMessage()] + $error->fields];
        }
    }

    /**
     * @param array<string, string> $headers
     * @return array{0: int, 1: array<string, mixed>|null}
     */
    private function route(string $method, string $path, string $body, array $headers, int $nowMs): array
    {
        if (!preg_match('#/v1/([A-Za-z0-9/_.-]*)$#', $path, $match)) {
            throw new HttpError(404, 'not found');
        }
        $route = $match[1];
        if (str_starts_with($route, 'admin/')) {
            return $this->admin($method, substr($route, strlen('admin/')), $headers, $nowMs);
        }
        $signed = fn () => Signature::verify($this->db, $method, $path, $body, $headers, $nowMs, $this->config['clockSkewMs']);

        if ($route === 'devices') {
            $this->allow($method, 'POST');
            $input = $this->json($body);
            $id = Devices::register(
                $this->db,
                $this->string($input, 'code'),
                $this->string($input, 'publicKey'),
                $this->string($input, 'name'),
                $nowMs,
            );
            return [201, ['deviceId' => $id]];
        }
        if ($route === 'devices/self') {
            $this->allow($method, 'DELETE');
            Devices::revoke($this->db, $signed()['id'], $nowMs);
            return [204, null];
        }
        if ($route === 'pairing-codes') {
            $this->allow($method, 'POST');
            $device = $signed();
            return [201, Devices::createCode($this->db, $device['user_id'], $nowMs, $this->config['codeLifetimeSeconds'])];
        }
        if (preg_match('#^sessions/([a-z0-9-]{1,64})$#', $route, $session)) {
            $this->allow($method, 'GET', 'PUT');
            $device = $signed();
            if ($method === 'GET') {
                $saved = Sessions::get($this->db, $device['user_id'], $session[1]);
                if ($saved === null) {
                    throw new HttpError(404, 'no session saved yet');
                }
                return [200, $saved];
            }
            $input = $this->json($body);
            $base = $input['baseRevision'] ?? null;
            $language = $input['language'] ?? null;
            if (($base !== null && !is_int($base)) || !is_int($language) || $language < 1) {
                throw new HttpError(400, 'baseRevision must be an integer or null, language a positive integer');
            }
            $revision = Sessions::put($this->db, $device['user_id'], $session[1], $base, $language, $this->string($input, 'session'), $device['id'], $nowMs);
            return [200, ['revision' => $revision]];
        }
        throw new HttpError(404, 'not found');
    }

    /**
     * The admin CLI's commands over HTTP, for hosts without a shell. Authorized by the admin token
     * (X-Calczone-Admin-Token), whose hash is in the settings; not found when there's none.
     *
     * @param array<string, string> $headers
     * @return array{0: int, 1: array<string, mixed>|null}
     */
    private function admin(string $method, string $route, array $headers, int $nowMs): array
    {
        $tokenHash = $this->config['adminTokenHash'];
        if ($tokenHash === null) {
            throw new HttpError(404, 'not found');
        }
        if (!hash_equals($tokenHash, hash('sha256', $headers['x-calczone-admin-token'] ?? ''))) {
            throw new HttpError(401, 'a wrong or missing admin token');
        }

        if (preg_match('#^users/([^/]+)/pairing-codes$#', $route, $user)) {
            $this->allow($method, 'POST');
            $userId = Devices::userId($this->db, $user[1]);
            $newUser = $userId === null;
            $userId ??= Devices::addUser($this->db, $user[1], $nowMs);
            $code = Devices::createCode($this->db, $userId, $nowMs, $this->config['codeLifetimeSeconds']);
            return [201, $code + ['newUser' => $newUser]];
        }
        if (preg_match('#^users/([^/]+)/devices$#', $route, $user)) {
            $this->allow($method, 'GET');
            $userId = Devices::userId($this->db, $user[1]) ?? throw new HttpError(404, 'no such user');
            $devices = array_map(fn (array $device) => [
                'id' => $device['id'],
                'name' => $device['name'],
                'createdAt' => (int) $device['created_at'],
                'lastSeenAt' => $device['last_seen_at'] === null ? null : (int) $device['last_seen_at'],
                'revokedAt' => $device['revoked_at'] === null ? null : (int) $device['revoked_at'],
            ], Devices::list($this->db, $userId));
            return [200, ['devices' => $devices]];
        }
        if (preg_match('#^devices/([^/]+)$#', $route, $device)) {
            $this->allow($method, 'DELETE');
            if (!Devices::revoke($this->db, $device[1], $nowMs)) {
                throw new HttpError(404, 'no such active device');
            }
            return [204, null];
        }
        throw new HttpError(404, 'not found');
    }

    private function allow(string $method, string ...$allowed): void
    {
        if (!in_array($method, $allowed, true)) {
            throw new HttpError(405, 'method not allowed', ['allow' => $allowed]);
        }
    }

    /** @return array<string, mixed> */
    private function json(string $body): array
    {
        $data = json_decode($body, true);
        if (!is_array($data) || array_is_list($data) && $data !== []) {
            throw new HttpError(400, 'the body must be a JSON object');
        }
        return $data;
    }

    /** @param array<string, mixed> $input */
    private function string(array $input, string $field): string
    {
        $value = $input[$field] ?? null;
        if (!is_string($value)) {
            throw new HttpError(400, "$field must be a string");
        }
        return $value;
    }
}

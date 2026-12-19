<?php
// A user's saved sessions, by name ("default" for now). The session itself is the app's JSON,
// stored as the text it sent. Each save gets the next revision; a save must name the revision it
// replaces, so two devices can't silently overwrite each other.

declare(strict_types=1);

namespace Calczone;

use PDO;

final class Sessions
{
    /** @return array{revision: int, language: int, updatedAt: int, updatedBy: string, session: string}|null */
    public static function get(PDO $db, int $userId, string $name): ?array
    {
        $select = $db->prepare(
            'SELECT s.revision, s.language, s.updated_at, s.data, d.name AS device
             FROM sessions s JOIN devices d ON d.id = s.updated_by
             WHERE s.user_id = ? AND s.name = ?'
        );
        $select->execute([$userId, $name]);
        $row = $select->fetch();
        if (!$row) {
            return null;
        }
        return [
            'revision' => (int) $row['revision'],
            'language' => (int) $row['language'],
            'updatedAt' => (int) $row['updated_at'],
            'updatedBy' => $row['device'],
            'session' => $row['data'],
        ];
    }

    // Saves the session over revision `baseRevision` (null: there was none yet) and returns the
    // new revision. A 409 if that isn't the current revision ('conflict'), or if the stored session
    // is from a newer language version than this one ('newer-language'), which an older app
    // must not overwrite.
    public static function put(PDO $db, int $userId, string $name, ?int $baseRevision, int $language, string $data, string $deviceId, int $nowMs): int
    {
        $db->exec('BEGIN IMMEDIATE');
        try {
            $select = $db->prepare('SELECT revision, language FROM sessions WHERE user_id = ? AND name = ?');
            $select->execute([$userId, $name]);
            $current = $select->fetch() ?: null;
            $currentRevision = $current === null ? null : (int) $current['revision'];
            $fields = ['revision' => $currentRevision, 'language' => $current === null ? null : (int) $current['language']];
            if ($current !== null && (int) $current['language'] > $language) {
                throw new HttpError(409, 'the server has a session from a newer language version', ['reason' => 'newer-language'] + $fields);
            }
            if ($currentRevision !== $baseRevision) {
                throw new HttpError(409, 'the session changed on the server', ['reason' => 'conflict'] + $fields);
            }
            $revision = ($currentRevision ?? 0) + 1;
            $db->prepare(
                'INSERT INTO sessions (user_id, name, revision, language, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (user_id, name) DO UPDATE SET revision = excluded.revision, language = excluded.language,
                 data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by'
            )->execute([$userId, $name, $revision, $language, $data, $nowMs, $deviceId]);
            $db->exec('COMMIT');
            return $revision;
        } catch (\Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
    }
}

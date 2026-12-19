<?php
// An error the API answers with: its HTTP status, a message, and extra fields for the body.

declare(strict_types=1);

namespace Calczone;

final class HttpError extends \RuntimeException
{
    /** @param array<string, mixed> $fields */
    public function __construct(public readonly int $status, string $message, public readonly array $fields = [])
    {
        parent::__construct($message);
    }
}

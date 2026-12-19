<?php
// Front controller: every request comes here (php -S's router script, or .htaccess on Apache).

declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use Calczone\Api;
use Calczone\Database;

$headers = [];
foreach ($_SERVER as $key => $value) {
    if (str_starts_with($key, 'HTTP_')) {
        $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = (string) $value;
    }
}

$config = calczone_config();
header('Content-Type: application/json');
header('Cache-Control: no-store');

// Refused before reading a body that's too large.
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $config['maxBodyBytes']) {
    http_response_code(413);
    echo json_encode(['error' => 'the request is too large']);
    return;
}

try {
    $api = new Api(Database::open($config['db']), $config);
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    [$status, $body] = $api->handle($_SERVER['REQUEST_METHOD'] ?? 'GET', $path, (string) file_get_contents('php://input'), $headers, calczone_now_ms());
} catch (Throwable $error) {
    error_log('calczone: ' . $error);
    [$status, $body] = [500, ['error' => 'internal error']];
}

http_response_code($status);
if ($body !== null) {
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
}

<?php
date_default_timezone_set('Asia/Kolkata');
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
  http_response_code(405);
  echo json_encode(['message' => 'Method not allowed']);
  exit;
}

function parse_env_line(string $line): ?array {
  $trim = trim($line);
  if ($trim === '' || str_starts_with($trim, '#')) return null;
  $eq = strpos($trim, '=');
  if ($eq === false) return null;
  $key = trim(substr($trim, 0, $eq));
  $value = trim(substr($trim, $eq + 1));
  if ($key === '') return null;
  if ((str_starts_with($value, '"') && str_ends_with($value, '"')) || (str_starts_with($value, "'") && str_ends_with($value, "'"))) {
    $value = substr($value, 1, -1);
  }
  return [$key, $value];
}

function load_env_file_values(string $path): array {
  if (!is_file($path) || !is_readable($path)) return [];
  $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
  if (!is_array($lines)) return [];
  $out = [];
  foreach ($lines as $line) {
    $parsed = parse_env_line((string)$line);
    if (!$parsed) continue;
    [$k, $v] = $parsed;
    $out[$k] = $v;
  }
  return $out;
}

function resolve_config_value(string $key, ?string $default = null): ?string {
  $candidates = [];
  $fromGetEnv = getenv($key);
  if ($fromGetEnv !== false && $fromGetEnv !== null && trim((string)$fromGetEnv) !== '') $candidates[] = (string)$fromGetEnv;
  if (isset($_SERVER[$key]) && trim((string)$_SERVER[$key]) !== '') $candidates[] = (string)$_SERVER[$key];
  if (isset($_ENV[$key]) && trim((string)$_ENV[$key]) !== '') $candidates[] = (string)$_ENV[$key];

  static $envCache = null;
  if (!is_array($envCache)) {
    $envCache = [];
    $paths = [
      __DIR__ . '/.env',
      dirname(__DIR__) . '/.env',
      dirname(__DIR__) . '/server/.env',
      dirname(dirname(__DIR__)) . '/.env',
    ];
    foreach ($paths as $p) {
      $envCache = array_merge($envCache, load_env_file_values($p));
    }
  }
  if (isset($envCache[$key]) && trim((string)$envCache[$key]) !== '') $candidates[] = (string)$envCache[$key];

  foreach ($candidates as $v) {
    $clean = trim((string)$v);
    if ($clean !== '') return $clean;
  }
  return $default;
}

function normalize_gemini_model(string $model): string {
  $raw = trim($model);
  if ($raw === '') return 'gemini-2.5-flash';
  $m = strtolower($raw);
  $map = [
    'gemini 2.5 flash' => 'gemini-2.5-flash',
    'gemini2.5flash' => 'gemini-2.5-flash',
    'gemini-2.5 flash' => 'gemini-2.5-flash',
    'gemini 1.5 flash' => 'gemini-1.5-flash',
    'gemini1.5flash' => 'gemini-1.5-flash',
  ];
  if (isset($map[$m])) return $map[$m];
  return $raw;
}

$assistantMode = strtolower((string)(resolve_config_value('CHAT_ASSISTANT_MODE', 'rag') ?? 'rag'));
$geminiModelRaw = resolve_config_value('GEMINI_MODEL', 'gemini-2.5-flash') ?: 'gemini-2.5-flash';
$geminiModel = normalize_gemini_model($geminiModelRaw);
$geminiKey = resolve_config_value('GEMINI_API_KEY')
  ?: resolve_config_value('GOOGLE_API_KEY')
  ?: resolve_config_value('GOOGLE_GENAI_API_KEY');
$openaiKey = resolve_config_value('OPENAI_API_KEY');

echo json_encode([
  'ok' => true,
  'assistant_mode' => $assistantMode,
  'gemini_model_raw' => $geminiModelRaw,
  'gemini_model' => $geminiModel,
  'has_gemini_key' => trim((string)$geminiKey) !== '',
  'has_openai_key' => trim((string)$openaiKey) !== '',
  'server_time_ist' => date('Y-m-d H:i:s'),
  'timezone' => date_default_timezone_get(),
]);

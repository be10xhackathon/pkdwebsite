<?php
date_default_timezone_set('Asia/Kolkata');
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
  http_response_code(405);
  echo json_encode(['message' => 'Method not allowed']);
  exit;
}

function rag_logs_path_eval(): string {
  return __DIR__ . '/logs/rag_eval.jsonl';
}

function rag_read_recent_logs_eval(int $max = 500): array {
  $path = rag_logs_path_eval();
  if (!is_file($path) || !is_readable($path)) return [];
  $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
  if (!is_array($lines) || count($lines) === 0) return [];
  $slice = array_slice($lines, -$max);
  $rows = [];
  foreach ($slice as $line) {
    $decoded = json_decode((string)$line, true);
    if (is_array($decoded)) $rows[] = $decoded;
  }
  return $rows;
}

function safe_int($v): int {
  return (int)(is_numeric($v) ? $v : 0);
}

$logs = rag_read_recent_logs_eval(500);
$total = count($logs);
$fallbacks = 0;
$latencySum = 0;
$latencyCount = 0;
$intentCounts = [];
$modeCounts = [];
$topKValues = [];

foreach ($logs as $row) {
  if (!empty($row['fallback'])) $fallbacks++;
  $lat = safe_int($row['latency_ms'] ?? 0);
  if ($lat > 0) {
    $latencySum += $lat;
    $latencyCount++;
  }
  $intent = trim((string)($row['intent'] ?? 'unknown'));
  if ($intent === '') $intent = 'unknown';
  $intentCounts[$intent] = ($intentCounts[$intent] ?? 0) + 1;

  $mode = trim((string)($row['mode'] ?? 'unknown'));
  if ($mode === '') $mode = 'unknown';
  $modeCounts[$mode] = ($modeCounts[$mode] ?? 0) + 1;

  $k = safe_int($row['top_k'] ?? 0);
  if ($k > 0) $topKValues[] = $k;
}

arsort($intentCounts);
arsort($modeCounts);
$avgLatency = $latencyCount > 0 ? round($latencySum / $latencyCount, 2) : 0;
$fallbackRate = $total > 0 ? round(($fallbacks / $total) * 100, 2) : 0;
$effectiveTopK = count($topKValues) > 0 ? end($topKValues) : null;

echo json_encode([
  'summary' => [
    'total_queries' => $total,
    'fallback_count' => $fallbacks,
    'fallback_rate_percent' => $fallbackRate,
    'avg_latency_ms' => $avgLatency,
    'effective_top_k' => $effectiveTopK,
  ],
  'intent_distribution' => $intentCounts,
  'mode_distribution' => $modeCounts,
  'recent_queries' => array_slice(array_reverse($logs), 0, 20),
]);


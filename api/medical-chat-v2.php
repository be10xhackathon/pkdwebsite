<?php
date_default_timezone_set('Asia/Kolkata');
header('Content-Type: application/json');

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$diagQuery = (string)($_GET['diag'] ?? '');
if ($method !== 'POST' && $diagQuery !== 'status') {
  http_response_code(405);
  echo json_encode(['message' => 'Method not allowed']);
  exit;
}

function read_json_body(): array {
  $raw = file_get_contents('php://input');
  $postData = (isset($_POST) && is_array($_POST)) ? $_POST : [];
  if (!$raw) {
    if (count($postData) > 0) {
      $out = $postData;
      if (isset($out['messages_json']) && is_string($out['messages_json'])) {
        $decodedMessages = json_decode((string)$out['messages_json'], true);
        if (is_array($decodedMessages)) {
          $out['messages'] = $decodedMessages;
        }
      }
      return $out;
    }
    return [];
  }
  $decoded = json_decode($raw, true);
  if (is_array($decoded)) {
    if (count($postData) > 0) $decoded = array_merge($decoded, $postData);
    return $decoded;
  }

  $rawNoSlashes = stripslashes($raw);
  if ($rawNoSlashes !== $raw) {
    $decoded2 = json_decode($rawNoSlashes, true);
    if (is_array($decoded2)) {
      if (count($postData) > 0) $decoded2 = array_merge($decoded2, $postData);
      return $decoded2;
    }
  }

  $urlDecoded = urldecode($raw);
  if ($urlDecoded !== $raw) {
    $decoded3 = json_decode($urlDecoded, true);
    if (is_array($decoded3)) {
      if (count($postData) > 0) $decoded3 = array_merge($decoded3, $postData);
      return $decoded3;
    }
  }

  $fallback = ['_raw' => $raw];
  if (count($postData) > 0) $fallback = array_merge($fallback, $postData);
  return $fallback;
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
  $redirectKey = 'REDIRECT_' . $key;
  if (isset($_SERVER[$redirectKey]) && trim((string)$_SERVER[$redirectKey]) !== '') $candidates[] = (string)$_SERVER[$redirectKey];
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
    $docRoot = trim((string)($_SERVER['DOCUMENT_ROOT'] ?? ''));
    if ($docRoot !== '') {
      $paths[] = rtrim($docRoot, '/\\') . '/.env';
      $paths[] = dirname(rtrim($docRoot, '/\\')) . '/.env';
    }
    $scriptPath = trim((string)($_SERVER['SCRIPT_FILENAME'] ?? ''));
    if ($scriptPath !== '') {
      $scriptDir = dirname($scriptPath);
      $paths[] = $scriptDir . '/.env';
      $paths[] = dirname($scriptDir) . '/.env';
      $paths[] = dirname(dirname($scriptDir)) . '/.env';
    }
    $home = trim((string)(getenv('HOME') ?: getenv('USERPROFILE') ?: ''));
    if ($home !== '') {
      $paths[] = rtrim($home, '/\\') . '/.env';
      $paths[] = rtrim($home, '/\\') . '/domains/pkdnursinghome.com/.env';
      $paths[] = rtrim($home, '/\\') . '/domains/pkdnursinghome.com/public_html/.env';
    }
    // Common shared-hosting locations (Hostinger/cPanel style)
    $paths[] = '/home/u866320482/.env';
    $paths[] = '/home/u866320482/domains/pkdnursinghome.com/.env';
    $paths[] = '/home/u866320482/domains/pkdnursinghome.com/public_html/.env';
    $paths = array_values(array_unique(array_filter($paths, fn($p) => is_string($p) && trim($p) !== '')));
    foreach ($paths as $p) {
      $envCache = array_merge($envCache, load_env_file_values($p));
    }
  }
  if (isset($envCache[$key]) && trim((string)$envCache[$key]) !== '') $candidates[] = (string)$envCache[$key];

  foreach ($candidates as $v) {
    $clean = trim($v);
    if ($clean !== '') return $clean;
  }
  return $default;
}

function resolve_first_config_value(array $keys, ?string $default = null): ?string {
  foreach ($keys as $k) {
    $v = resolve_config_value((string)$k);
    if ($v !== null && trim($v) !== '') return $v;
  }
  // Fallback: discover any env key that looks like Gemini/GenAI API key.
  foreach ($_SERVER as $k => $v) {
    $kk = (string)$k;
    if (!preg_match('/(gemini|genai|google).*(api)?.*key/i', $kk)) continue;
    $vv = trim((string)$v);
    if ($vv !== '') return $vv;
  }
  foreach ($_ENV as $k => $v) {
    $kk = (string)$k;
    if (!preg_match('/(gemini|genai|google).*(api)?.*key/i', $kk)) continue;
    $vv = trim((string)$v);
    if ($vv !== '') return $vv;
  }
  if (function_exists('getenv')) {
    foreach ([
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'GOOGLE_GENAI_API_KEY',
      'GENAI_API_KEY',
      'GOOGLE_GEMINI_API_KEY',
      'GEMINI_KEY',
      'API_KEY',
    ] as $name) {
      $val = getenv($name);
      if ($val !== false && trim((string)$val) !== '') return trim((string)$val);
    }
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

function clean_text(string $value): string {
  $text = preg_replace('/<script[\s\S]*?<\/script>/i', ' ', $value);
  $text = preg_replace('/<style[\s\S]*?<\/style>/i', ' ', (string)$text);
  $text = strip_tags((string)$text);
  $text = html_entity_decode((string)$text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
  $text = preg_replace('/\s+/', ' ', (string)$text);
  return trim((string)$text);
}

function website_knowledge_snapshot(): string {
  $urls = [
    'https://www.pkdnursinghome.com/',
    'https://pkdnursinghome.com/',
    'https://pkdnursinghome.com/pkdnursing/',
  ];

  foreach ($urls as $url) {
    $ctx = stream_context_create([
      'http' => [
        'method' => 'GET',
        'timeout' => 6,
        'ignore_errors' => true,
        'header' => "User-Agent: PKD-Chatbot/1.0\r\n",
      ],
      'ssl' => [
        'verify_peer' => false,
        'verify_peer_name' => false,
      ],
    ]);
    $html = @file_get_contents($url, false, $ctx);
    if (is_string($html) && trim($html) !== '') {
      $clean = mb_substr(clean_text($html), 0, 5000, 'UTF-8');
      $lc = strtolower($clean);
      if (
        trim($clean) !== '' &&
        !str_contains($lc, '404 page not found') &&
        !str_contains($lc, 'website builder 404') &&
        !str_contains($lc, 'this could be because the page url is incorrect')
      ) {
        return $clean;
      }
    }

    if (function_exists('curl_init')) {
      $ch = curl_init($url);
      curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 6,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_SSL_VERIFYHOST => 0,
        CURLOPT_HTTPHEADER => ['User-Agent: PKD-Chatbot/1.0'],
      ]);
      $raw = curl_exec($ch);
      $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
      curl_close($ch);
      if (is_string($raw) && $status >= 200 && $status < 400) {
        $clean = mb_substr(clean_text($raw), 0, 5000, 'UTF-8');
        $lc = strtolower($clean);
        if (
          trim($clean) !== '' &&
          !str_contains($lc, '404 page not found') &&
          !str_contains($lc, 'website builder 404') &&
          !str_contains($lc, 'this could be because the page url is incorrect')
        ) {
          return $clean;
        }
      }
    }
  }

  return '';
}

function open_db_optional(): ?PDO {
  $port = (int)(resolve_config_value('MYSQL_PORT', '3306') ?: 3306);
  $dbName = resolve_config_value('MYSQL_DB', 'u866320482_pkd') ?: 'u866320482_pkd';
  $user = resolve_config_value('MYSQL_USER', 'u866320482_pkd') ?: 'u866320482_pkd';
  $password = resolve_config_value('MYSQL_PASSWORD', 'Nithila@2014') ?: 'Nithila@2014';
  $hosts = [
    resolve_config_value('MYSQL_HOST', 'srv1137.hstgr.io') ?: 'srv1137.hstgr.io',
    'localhost',
    '127.0.0.1',
  ];

  foreach ($hosts as $host) {
    $host = trim((string)$host);
    if ($host === '') continue;
    $dsn = "mysql:host={$host};port={$port};dbname={$dbName};charset=utf8mb4";
    try {
      return new PDO($dsn, $user, $password, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => 5,
      ]);
    } catch (Throwable $e) {
      // Try next host.
    }
  }
  return null;
}

function query_scalar(PDO $pdo, string $sql): int {
  try {
    $stmt = $pdo->query($sql);
    $row = $stmt ? $stmt->fetch(PDO::FETCH_NUM) : null;
    return (int)($row[0] ?? 0);
  } catch (Throwable $e) {
    return 0;
  }
}

function query_string_list(PDO $pdo, string $sql, string $column, int $limit = 8): array {
  try {
    $stmt = $pdo->query($sql);
    $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
    $out = [];
    foreach ($rows as $r) {
      $v = trim((string)($r[$column] ?? ''));
      if ($v === '') continue;
      $out[] = $v;
      if (count($out) >= $limit) break;
    }
    return $out;
  } catch (Throwable $e) {
    return [];
  }
}

function realtime_hospital_data(): array {
  $pdo = open_db_optional();
  if (!$pdo) return [];

  $today = (new DateTime('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d');
  $monthStart = (new DateTime('first day of this month', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d');

  $patientsTotal = query_scalar($pdo, "SELECT COUNT(*) FROM patients");
  $appointmentsToday = query_scalar($pdo, "SELECT COUNT(*) FROM appointments WHERE DATE(appointment_date) = CURDATE()");
  $opdToday = query_scalar($pdo, "SELECT COUNT(*) FROM opd_visits WHERE DATE(visit_date) = CURDATE()");
  $ipdAdmittedToday = query_scalar($pdo, "SELECT COUNT(*) FROM ipd_admissions WHERE DATE(admission_date) = CURDATE()");
  $ipdDischargedToday = query_scalar(
    $pdo,
    "SELECT COUNT(*) FROM ipd_admissions WHERE DATE(COALESCE(dischaged_date, discharged_date, expected_discharge)) = CURDATE()"
  );
  $ipdCurrent = query_scalar($pdo, "SELECT COUNT(*) FROM ipd_admissions WHERE LOWER(COALESCE(status, '')) = 'admitted'");
  $billsToday = query_scalar($pdo, "SELECT COUNT(*) FROM bills_master WHERE DATE(bill_date) = CURDATE()");
  $billAmountToday = query_scalar($pdo, "SELECT COALESCE(SUM(total_amount),0) FROM bills_master WHERE DATE(bill_date) = CURDATE()");

  $doctorNames = query_string_list(
    $pdo,
    "SELECT name FROM doctors ORDER BY CAST(id AS UNSIGNED), id",
    'name',
    10
  );
  $serviceNames = query_string_list(
    $pdo,
    "SELECT service_name FROM services ORDER BY service_id",
    'service_name',
    8
  );

  $lines = [
    "Realtime hospital snapshot (IST):",
    "Date: {$today}",
    "Month start: {$monthStart}",
    "Total patients: {$patientsTotal}",
    "Appointments today: {$appointmentsToday}",
    "OPD visits today: {$opdToday}",
    "IPD admitted today: {$ipdAdmittedToday}",
    "IPD discharged today: {$ipdDischargedToday}",
    "Current IPD admitted: {$ipdCurrent}",
    "Bills today: {$billsToday}",
    "Billed amount today: {$billAmountToday}",
  ];
  if (count($doctorNames) > 0) {
    $lines[] = "Doctors: " . implode(', ', $doctorNames);
  }
  if (count($serviceNames) > 0) {
    $lines[] = "Services: " . implode(', ', $serviceNames);
  }

  return [
    'today' => $today,
    'month_start' => $monthStart,
    'patients_total' => $patientsTotal,
    'appointments_today' => $appointmentsToday,
    'opd_today' => $opdToday,
    'ipd_admitted_today' => $ipdAdmittedToday,
    'ipd_discharged_today' => $ipdDischargedToday,
    'ipd_current' => $ipdCurrent,
    'bills_today' => $billsToday,
    'billed_amount_today' => $billAmountToday,
    'doctors' => $doctorNames,
    'services' => $serviceNames,
    'snapshot_text' => implode("\n", $lines),
  ];
}

function realtime_hospital_snapshot(): string {
  $data = realtime_hospital_data();
  return (string)($data['snapshot_text'] ?? '');
}

function last_user_message(array $messages): string {
  for ($i = count($messages) - 1; $i >= 0; $i--) {
    $row = $messages[$i] ?? null;
    if (!is_array($row)) continue;
    if (($row['role'] ?? '') !== 'user') continue;
    $content = trim((string)($row['content'] ?? ''));
    if ($content !== '') return $content;
  }
  return '';
}

function offline_fallback_response(array $messages, string $websiteKb): string {
  $question = last_user_message($messages);
  $response = "Clinical AI is temporarily offline. Here is basic guidance:\n\n";
  if ($question !== '') {
    $response .= "- Your question: " . $question . "\n";
  }
  $response .= "- For urgent symptoms (chest pain, breathing difficulty, stroke signs, heavy bleeding), go to emergency care immediately.\n";
  $response .= "- For non-urgent issues, consult a doctor at PKD Nursing Home for diagnosis and treatment.\n";
  if ($websiteKb !== '') {
    $response .= "- You can also refer hospital details at https://www.pkdnursinghome.com/.\n";
  }
  $response .= "- This fallback response does not provide diagnosis or prescriptions.";
  return $response;
}

function website_summary_text(string $websiteKb): string {
  $clean = trim($websiteKb);
  if ($clean === '') {
    return "PKD Nursing Home and Laparoscopic Centre, 77 Mahatma Gandhi Mandapam Street, Pollachi-642001. "
      . "Phone: 04259-226848, Mobile: 72005-16848. Website: https://www.pkdnursinghome.com/";
  }
  $snippet = mb_substr($clean, 0, 420, 'UTF-8');
  return $snippet . (mb_strlen($clean, 'UTF-8') > 420 ? "..." : "");
}

function website_hospital_name(string $websiteKb): string {
  $kb = strtolower(trim($websiteKb));
  if ($kb === '') return "PKD Nursing Home";
  if (str_contains($kb, 'pkd nursing home and laparoscopic centre')) {
    return "PKD Nursing Home and Laparoscopic Centre";
  }
  if (str_contains($kb, 'pkd nursing home')) {
    return "PKD Nursing Home";
  }
  return "PKD Nursing Home";
}

function website_hospital_location_text(): string {
  return "PKD Nursing Home and Laparoscopic Centre is located at 77, Mahatma Gandhi Mandapam Street, Pollachi-642001.";
}

function current_ist_datetime_text(): string {
  $dt = new DateTime('now', new DateTimeZone('Asia/Kolkata'));
  return $dt->format('Y-m-d h:i:s A');
}

function tokenize_for_rag(string $text): array {
  $text = strtolower(clean_text($text));
  $parts = preg_split('/[^a-z0-9]+/i', $text) ?: [];
  $tokens = [];
  foreach ($parts as $p) {
    $t = trim((string)$p);
    if ($t === '' || strlen($t) < 2) continue;
    $tokens[$t] = true;
  }
  return array_keys($tokens);
}

function rag_base_chunks(string $websiteKb, array $rt, string $realtimeSnapshot): array {
  $chunks = [];

  $medicalBasics = [
    "For chest pain, severe breathlessness, stroke signs, seizures, heavy bleeding, or unconsciousness, seek emergency care immediately.",
    "For fever, hydration, rest, and medical evaluation are advised if high fever persists more than 48 hours or if red-flag symptoms develop.",
    "For minor burns, cool under running water for 20 minutes, avoid ice and toothpaste, keep clean, and consult a doctor if severe or large.",
    "For dehydration symptoms (dry mouth, dizziness, reduced urine), increase fluids and seek care for persistent vomiting, confusion, or lethargy.",
    "Medication and diagnosis decisions require licensed physician review; chatbot responses are informational support only.",
  ];
  foreach ($medicalBasics as $line) {
    $chunks[] = ["source" => "medical_basics", "text" => $line];
  }

  if (trim($realtimeSnapshot) !== '') {
    foreach (explode("\n", $realtimeSnapshot) as $line) {
      $line = trim((string)$line);
      if ($line !== '') $chunks[] = ["source" => "realtime_db", "text" => $line];
    }
  }

  $doctorList = is_array($rt['doctors'] ?? null) ? $rt['doctors'] : [];
  if (count($doctorList) > 0) {
    $chunks[] = ["source" => "realtime_db", "text" => "Doctors available: " . implode(", ", $doctorList)];
  }
  $serviceList = is_array($rt['services'] ?? null) ? $rt['services'] : [];
  if (count($serviceList) > 0) {
    $chunks[] = ["source" => "realtime_db", "text" => "Services offered: " . implode(", ", $serviceList)];
  }

  $cleanWebsite = trim(clean_text($websiteKb));
  if ($cleanWebsite !== '') {
    $maxChunkLen = 420;
    $sentences = preg_split('/(?<=[\.\!\?])\s+/', $cleanWebsite) ?: [];
    $current = '';
    foreach ($sentences as $s) {
      $s = trim((string)$s);
      if ($s === '') continue;
      if ($current === '') {
        $current = $s;
      } elseif (strlen($current . ' ' . $s) <= $maxChunkLen) {
        $current .= ' ' . $s;
      } else {
        $chunks[] = ["source" => "website", "text" => $current];
        $current = $s;
      }
    }
    if ($current !== '') $chunks[] = ["source" => "website", "text" => $current];
  }

  return $chunks;
}

function retrieve_rag_context(string $question, array $chunks, int $topK = 8): array {
  $q = trim($question);
  if ($q === '' || count($chunks) === 0) return [];
  $qTokens = tokenize_for_rag($q);
  $qTokenMap = array_fill_keys($qTokens, true);

  $scored = [];
  foreach ($chunks as $idx => $chunk) {
    $text = (string)($chunk['text'] ?? '');
    if (trim($text) === '') continue;
    $tokens = tokenize_for_rag($text);
    $overlap = 0;
    foreach ($tokens as $t) {
      if (isset($qTokenMap[$t])) $overlap++;
    }
    $phraseBoost = str_contains(strtolower($text), strtolower($q)) ? 5 : 0;
    $score = $overlap + $phraseBoost;
    if ($score <= 0) continue;
    $scored[] = ['idx' => $idx, 'score' => $score];
  }

  usort($scored, static fn($a, $b) => $b['score'] <=> $a['score']);
  $top = array_slice($scored, 0, $topK);
  $out = [];
  foreach ($top as $s) {
    $out[] = $chunks[$s['idx']];
  }
  return $out;
}

function rag_context_text(array $ctxChunks): string {
  if (count($ctxChunks) === 0) return "No relevant retrieval context found.";
  $lines = ["Retrieved context (RAG):"];
  foreach ($ctxChunks as $c) {
    $source = strtoupper((string)($c['source'] ?? 'kb'));
    $text = trim((string)($c['text'] ?? ''));
    if ($text === '') continue;
    $lines[] = "[{$source}] {$text}";
  }
  return implode("\n", $lines);
}

function rag_logs_path(): string {
  return __DIR__ . '/logs/rag_eval.jsonl';
}

function rag_log_event(array $event): void {
  $path = rag_logs_path();
  $dir = dirname($path);
  if (!is_dir($dir)) {
    @mkdir($dir, 0775, true);
  }
  $event['logged_at'] = (new DateTime('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m-d H:i:s');
  @file_put_contents($path, json_encode($event, JSON_UNESCAPED_UNICODE) . PHP_EOL, FILE_APPEND | LOCK_EX);
}

function rag_read_recent_logs(int $max = 300): array {
  $path = rag_logs_path();
  if (!is_file($path) || !is_readable($path)) return [];
  $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
  if (!is_array($lines) || count($lines) === 0) return [];
  $slice = array_slice($lines, -$max);
  $out = [];
  foreach ($slice as $line) {
    $row = json_decode((string)$line, true);
    if (is_array($row)) $out[] = $row;
  }
  return $out;
}

function rag_autotune_top_k(int $defaultTopK = 8): int {
  $logs = rag_read_recent_logs(200);
  if (count($logs) < 20) return $defaultTopK;
  $fallbacks = 0;
  foreach ($logs as $l) {
    if (!empty($l['fallback'])) $fallbacks++;
  }
  $rate = $fallbacks / max(1, count($logs));
  if ($rate >= 0.30) return min(12, $defaultTopK + 2);
  if ($rate >= 0.15) return min(10, $defaultTopK + 1);
  if ($rate <= 0.05) return max(5, $defaultTopK - 1);
  return $defaultTopK;
}

function classify_intent(string $question): string {
  $q = strtolower(trim($question));
  if ($q === '') return 'general';
  $operationalTokens = ['opd', 'ipd', 'appointment', 'billing', 'bill', 'count', 'today', 'doctor list', 'service list', 'admission', 'discharge', 'revenue'];
  $medicalTokens = [
    'fever','pain','cough','cold','flu','sore throat','throat','headache','migraine','giddiness','dizziness',
    'vomit','nausea','diarrhea','loose motion','constipation','acidity','gastric','stomach','abdominal',
    'dehydration','chest pain','breath','breathing','asthma','wheezing','bp','blood pressure','hypertension',
    'sugar','diabetes','urine','uti','burn','wound','injury','sprain','fracture','allergy','rash','itching',
    'pregnancy','antenatal','child','baby','pediatric','infection','first aid','symptom','treatment','medicine',
    'report','prescription','lab report','blood test','scan','xray','x-ray','mri','ct','investigation','cbc','lft','rft','ecg'
  ];
  $websiteTokens = ['website', 'site', 'about', 'contact', 'address', 'timing', 'hours', 'hospital', 'hospital name', 'name of hospital', 'where', 'located', 'location'];

  $hasOperational = false;
  foreach ($operationalTokens as $t) {
    if (str_contains($q, $t)) { $hasOperational = true; break; }
  }
  $hasMedical = false;
  foreach ($medicalTokens as $t) {
    if (str_contains($q, $t)) { $hasMedical = true; break; }
  }
  $hasWebsite = false;
  foreach ($websiteTokens as $t) {
    if (str_contains($q, $t)) { $hasWebsite = true; break; }
  }

  $kinds = ($hasOperational ? 1 : 0) + ($hasMedical ? 1 : 0) + ($hasWebsite ? 1 : 0);
  if ($kinds > 1) return 'mixed';
  if ($hasOperational) return 'operational';
  if ($hasMedical) return 'medical';
  if ($hasWebsite) return 'website';
  return 'general';
}

function website_kb_answer_with_section(string $question, string $websiteKb): ?array {
  $q = strtolower(trim($question));
  if ($q === '') return null;

  $kb = trim($websiteKb);
  $kbLc = strtolower($kb);

  $defaultName = "PKD Nursing Home and Laparoscopic Centre";
  $defaultAddress = "77, Mahatma Gandhi Mandapam Street, Pollachi-642001";
  $defaultPhone = "04259-226848";
  $defaultMobile = "72005-16848";
  $defaultHours = "Mon-Sun, 9:30 AM - 9:30 PM";

  if (str_contains($q, 'hospital name') || str_contains($q, 'name of hospital') || $q === 'hospital name') {
    return ['text' => "Hospital name: " . website_hospital_name($websiteKb) . ".", 'section' => 'Home'];
  }

  if (str_contains($q, 'where') || str_contains($q, 'location') || str_contains($q, 'address') || str_contains($q, 'located')) {
    if ($kb !== '' && preg_match('/77[^\\n\\r]{0,120}pollachi[^\\n\\r]{0,40}642001/i', $kb, $m)) {
      return ['text' => "Address: " . trim((string)$m[0]) . ".", 'section' => 'Contact'];
    }
    return ['text' => "{$defaultName} is located at {$defaultAddress}.", 'section' => 'Contact'];
  }

  if (str_contains($q, 'phone') || str_contains($q, 'mobile') || str_contains($q, 'contact') || str_contains($q, 'call')) {
    $phone = $defaultPhone;
    $mobile = $defaultMobile;
    if ($kb !== '') {
      if (preg_match('/(?:phone|reception)[:\s\-]*([0-9\-\s]{8,20})/i', $kb, $p)) {
        $phone = trim((string)$p[1]);
      }
      if (preg_match('/(?:mobile)[:\s\-]*([0-9\-\s]{8,20})/i', $kb, $m)) {
        $mobile = trim((string)$m[1]);
      }
    }
    return ['text' => "Contact details: Phone {$phone}, Mobile {$mobile}.", 'section' => 'Contact'];
  }

  if (str_contains($q, 'timing') || str_contains($q, 'hours') || str_contains($q, 'opd time') || str_contains($q, 'open')) {
    if ($kbLc !== '' && preg_match('/opd[^\\n\\r]{0,80}(?:am|pm)/i', $kb, $m)) {
      return ['text' => "OPD timings: " . trim((string)$m[0]) . ".", 'section' => 'Contact'];
    }
    return ['text' => "OPD timings: {$defaultHours}.", 'section' => 'Contact'];
  }

  if (str_contains($q, 'emergency') || str_contains($q, '24/7')) {
    if ($kbLc !== '' && (str_contains($kbLc, '24/7') || str_contains($kbLc, '24x7'))) {
      return ['text' => "Emergency support is available 24/7 at {$defaultName}.", 'section' => 'Contact'];
    }
    return ['text' => "For emergency care, please contact {$defaultName} immediately at {$defaultPhone}.", 'section' => 'Contact'];
  }

  if (str_contains($q, 'service') || str_contains($q, 'special') || str_contains($q, 'department')) {
    if ($kbLc !== '') {
      $known = ['gynaec', 'ent', 'plastic', 'surgery', 'medicine', 'pediatrics', 'laparoscopic', 'urology', 'ortho', 'derma'];
      $found = [];
      foreach ($known as $kword) {
        if (str_contains($kbLc, $kword)) $found[] = ucfirst($kword);
      }
      if (count($found) > 0) {
        return ['text' => "Services/specialties include: " . implode(', ', array_unique($found)) . ".", 'section' => 'Services'];
      }
    }
    return ['text' => "Please check services at https://pkdnursinghome.com/ for the latest specialty list.", 'section' => 'Services'];
  }

  if (str_contains($q, 'doctor') || str_contains($q, 'consultant')) {
    if ($kbLc !== '' && preg_match('/dr\.?\s+[a-z\.\s]{3,40}/i', $kb, $m)) {
      return ['text' => "Doctor information is available on the website. Example: " . trim((string)$m[0]) . ".", 'section' => 'Doctors'];
    }
    return ['text' => "Please check Find a Doctor section at https://pkdnursinghome.com/ for latest doctor details.", 'section' => 'Doctors'];
  }

  if (str_contains($q, 'website') || str_contains($q, 'about') || str_contains($q, 'hospital info') || str_contains($q, 'pkd nursing')) {
    return ['text' => website_summary_text($websiteKb), 'section' => 'Home'];
  }

  return null;
}

function website_kb_answer(string $question, string $websiteKb): ?string {
  $x = website_kb_answer_with_section($question, $websiteKb);
  if (!is_array($x)) return null;
  return (string)($x['text'] ?? '');
}

function is_document_analysis_query(string $question): bool {
  $q = strtolower(trim($question));
  if ($q === '') return false;
  $tokens = [
    'analyze attached', 'analyse attached', 'analyze report', 'analyse report',
    'analyze prescription', 'analyse prescription', 'medical report', 'prescription',
    'lab report', 'blood report', 'read this report', 'read this prescription'
  ];
  foreach ($tokens as $t) {
    if (str_contains($q, $t)) return true;
  }
  return false;
}

function sql_grounded_answer(string $question, array $rt): ?array {
  $q = strtolower(trim($question));
  $today = (string)($rt['today'] ?? date('Y-m-d'));
  $citations = [];

  $normalizeName = function (string $v): string {
    $v = strtolower(trim($v));
    $v = preg_replace('/\bdr\.?\b/i', ' ', $v);
    $v = preg_replace('/[^a-z0-9\s]/', ' ', (string)$v);
    $v = preg_replace('/\s+/', ' ', (string)$v);
    return trim((string)$v);
  };

  $extractDoctorToken = function (string $qText) use ($normalizeName): string {
    if (preg_match('/\bdr\.?\s+([a-z][a-z\.\s]{1,40})/i', $qText, $m)) {
      $tok = $normalizeName((string)$m[1]);
      if ($tok !== '') return $tok;
    }
    if (preg_match('/\bfor\s+([a-z][a-z\.\s]{2,40})$/i', $qText, $m2)) {
      $tok = $normalizeName((string)$m2[1]);
      if ($tok !== '') return $tok;
    }
    return '';
  };

  $matchDoctorName = function (string $qText, array $doctorList) use ($normalizeName, $extractDoctorToken): ?string {
    $qNorm = $normalizeName($qText);
    $token = $extractDoctorToken($qText);
    $best = null;
    $bestScore = 0;
    foreach ($doctorList as $doc) {
      $docRaw = trim((string)$doc);
      if ($docRaw === '') continue;
      $docNorm = $normalizeName($docRaw);
      if ($docNorm === '') continue;
      $score = 0;
      if ($token !== '' && str_contains($docNorm, $token)) $score += 4;
      $parts = array_values(array_filter(explode(' ', $docNorm), fn($t) => strlen($t) >= 3));
      foreach ($parts as $p) {
        if (str_contains($qNorm, $p)) $score++;
      }
      if ($score > $bestScore) {
        $bestScore = $score;
        $best = $docRaw;
      }
    }
    return $bestScore > 0 ? $best : null;
  };

  if (str_contains($q, 'opd')) {
    $isThisMonth = str_contains($q, 'this month') || str_contains($q, 'monthly') || str_contains($q, 'monthwise') || str_contains($q, 'for month');
    if ($isThisMonth) {
      $pdo = open_db_optional();
      if ($pdo) {
        try {
          $stmt = $pdo->query(
            "SELECT COUNT(*) AS c
             FROM opd_visits
             WHERE YEAR(visit_date) = YEAR(CURDATE())
               AND MONTH(visit_date) = MONTH(CURDATE())"
          );
          $row = $stmt ? $stmt->fetch(PDO::FETCH_ASSOC) : [];
          $count = (int)($row['c'] ?? 0);
          $monthLabel = (new DateTime('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m');
          $text = "OPD visits this month ({$monthLabel}): {$count}.";
          $citations[] = ['source' => 'opd_visits', 'note' => 'COUNT(*) where visit_date in current month'];
          return ['text' => $text, 'citations' => $citations];
        } catch (Throwable $e) {
          // fallback to day logic below
        }
      }
    }
    $doctorAsked = str_contains($q, 'dr') || str_contains($q, 'doctor') || preg_match('/\bfor\s+[a-z]/', $q);
    if ($doctorAsked) {
      $doctors = is_array($rt['doctors'] ?? null) ? $rt['doctors'] : [];
      $matchedDoctor = $matchDoctorName($question, $doctors);
      if ($matchedDoctor !== null) {
        $pdo = open_db_optional();
        if ($pdo) {
          try {
            $stmt = $pdo->prepare(
              "SELECT COUNT(*) AS c
               FROM opd_visits
               WHERE DATE(visit_date) = CURDATE()
                 AND LOWER(doctor_name) LIKE LOWER(?)"
            );
            $stmt->execute(['%' . trim((string)$matchedDoctor) . '%']);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            $count = (int)($row['c'] ?? 0);
            $text = "OPD visits today for {$matchedDoctor} ({$today}): {$count}.";
            $citations[] = ['source' => 'opd_visits', 'note' => 'COUNT(*) where visit_date=today and doctor_name filter'];
            return ['text' => $text, 'citations' => $citations];
          } catch (Throwable $e) {
            // fallback to generic count below
          }
        }
      }
    }
    $text = "OPD visits today ({$today}): " . (string)($rt['opd_today'] ?? 0) . ".";
    $citations[] = ['source' => 'opd_visits', 'note' => 'COUNT(*) where visit_date=today'];
    return ['text' => $text, 'citations' => $citations];
  }
  if (str_contains($q, 'ipd')) {
    $text = "IPD today ({$today}) - Admitted: " . (string)($rt['ipd_admitted_today'] ?? 0)
      . ", Discharged: " . (string)($rt['ipd_discharged_today'] ?? 0)
      . ", Current Admitted: " . (string)($rt['ipd_current'] ?? 0) . ".";
    $citations[] = ['source' => 'ipd_admissions', 'note' => 'admission/status/discharge counts for today'];
    return ['text' => $text, 'citations' => $citations];
  }
  if (str_contains($q, 'appointment')) {
    $text = "Appointments today ({$today}): " . (string)($rt['appointments_today'] ?? 0) . ".";
    $citations[] = ['source' => 'appointments', 'note' => 'COUNT(*) where appointment_date=today'];
    return ['text' => $text, 'citations' => $citations];
  }
  if (str_contains($q, 'bill') || str_contains($q, 'billing') || str_contains($q, 'revenue') || str_contains($q, 'collection')) {
    $isThisMonth = str_contains($q, 'this month') || str_contains($q, 'monthly') || str_contains($q, 'monthwise') || str_contains($q, 'for month');
    if ($isThisMonth) {
      $pdo = open_db_optional();
      if ($pdo) {
        try {
          $stmt = $pdo->query(
            "SELECT COUNT(*) AS bills, COALESCE(SUM(total_amount),0) AS amount
             FROM bills_master
             WHERE YEAR(bill_date) = YEAR(CURDATE())
               AND MONTH(bill_date) = MONTH(CURDATE())"
          );
          $row = $stmt ? $stmt->fetch(PDO::FETCH_ASSOC) : [];
          $bills = (int)($row['bills'] ?? 0);
          $amount = (float)($row['amount'] ?? 0);
          $monthLabel = (new DateTime('now', new DateTimeZone('Asia/Kolkata')))->format('Y-m');
          $text = "Billing this month ({$monthLabel}) - Bills: {$bills}, Amount: " . rtrim(rtrim(number_format($amount, 2, '.', ''), '0'), '.') . ".";
          $citations[] = ['source' => 'bills_master', 'note' => 'COUNT(*), SUM(total_amount) where bill_date in current month'];
          return ['text' => $text, 'citations' => $citations];
        } catch (Throwable $e) {
          // fallback to today summary below
        }
      }
    }
    $text = "Billing today ({$today}) - Bills: " . (string)($rt['bills_today'] ?? 0)
      . ", Amount: " . (string)($rt['billed_amount_today'] ?? 0) . ".";
    $citations[] = ['source' => 'bills_master', 'note' => 'bill count and sum(total_amount) for today'];
    return ['text' => $text, 'citations' => $citations];
  }
  if (str_contains($q, 'doctor')) {
    $doctors = is_array($rt['doctors'] ?? null) ? $rt['doctors'] : [];
    if (count($doctors) === 0) return ['text' => "Doctor list is not available right now.", 'citations' => []];
    $text = "Doctors: " . implode(", ", $doctors) . ".";
    $citations[] = ['source' => 'doctors', 'note' => 'ordered by doctor id'];
    return ['text' => $text, 'citations' => $citations];
  }
  if (str_contains($q, 'service')) {
    $services = is_array($rt['services'] ?? null) ? $rt['services'] : [];
    if (count($services) === 0) return ['text' => "Service list is not available right now.", 'citations' => []];
    $text = "Services: " . implode(", ", $services) . ".";
    $citations[] = ['source' => 'services', 'note' => 'service catalog'];
    return ['text' => $text, 'citations' => $citations];
  }

  return null;
}

function medical_template_response(string $question): ?string {
  $q = strtolower(trim($question));
  if ($q === '') return null;

  $templates = [
    [['chest pain'], "Go to emergency immediately if chest pain is severe, pressure-like, lasts more than a few minutes, or is associated with breathlessness, sweating, nausea, fainting, or pain spreading to arm/jaw."],
    [['shortness of breath','breathless','breathing difficulty'], "Breathing difficulty can be serious. Seek urgent care immediately, especially if sudden onset, chest tightness, wheeze, bluish lips, or inability to speak full sentences is present."],
    [['fever'], "For fever: hydrate well, rest, and monitor temperature. Consult a doctor if fever persists beyond 48 hours, is high, or if warning signs like confusion, persistent vomiting, or breathlessness appear."],
    [['cough'], "For cough: take warm fluids, avoid irritants, and monitor symptoms. If cough lasts more than 2 weeks, has blood, high fever, wheeze, or breathlessness, seek clinical evaluation."],
    [['cold','runny nose'], "For common cold: fluids, rest, steam inhalation, and symptomatic care are usually enough. Seek care if high fever, ear pain, breathing difficulty, or prolonged symptoms occur."],
    [['sore throat','throat pain'], "For sore throat: warm fluids, salt-water gargles, and hydration help. See a doctor if severe pain, high fever, trouble swallowing, or symptoms beyond 3-5 days."],
    [['headache','migraine'], "For headache: hydrate, rest in a quiet room, and monitor triggers. Seek urgent care for sudden severe headache, weakness, vision changes, confusion, or persistent vomiting."],
    [['dizziness','giddiness','vertigo'], "Dizziness can occur due to dehydration, low BP, ear issues, or other causes. Sit/lie down safely and hydrate. Seek evaluation if recurrent, severe, or associated with fainting, chest pain, or neurologic symptoms."],
    [['vomit','vomiting','nausea'], "For vomiting/nausea: take small frequent fluids to prevent dehydration. Seek care if persistent vomiting, blood, severe abdominal pain, reduced urine output, or lethargy occurs."],
    [['diarrhea','loose motion'], "For diarrhea: oral rehydration is key. Seek medical care if blood in stool, fever, persistent symptoms, severe weakness, or signs of dehydration occur."],
    [['constipation'], "Increase fluids, fiber, and activity for constipation. Seek medical advice if persistent constipation, severe pain, vomiting, blood in stool, or weight loss occurs."],
    [['abdominal pain','stomach pain','gastric','acidity'], "Abdominal symptoms can have many causes. Avoid heavy/spicy food and hydrate. Seek urgent care for severe persistent pain, vomiting, fever, blood in stool/vomit, or abdominal swelling."],
    [['dehydration'], "Common dehydration signs include dry mouth, dizziness, fatigue, thirst, and reduced/dark urine. Seek urgent care for confusion, persistent vomiting, lethargy, or inability to take fluids."],
    [['bp','blood pressure','hypertension'], "Monitor BP regularly and continue prescribed medicines. Seek urgent care for very high readings with headache, chest pain, breathlessness, weakness, or vision changes."],
    [['diabetes','sugar'], "Check blood glucose as advised, follow meal/medication plan, and stay hydrated. Seek urgent care for very high sugars with vomiting, drowsiness, breathlessness, or very low sugars with sweating/confusion."],
    [['uti','urine infection','burning urine'], "For urinary symptoms: increase fluids and get urine evaluation. Seek care early for fever, back pain, vomiting, pregnancy, or recurrent urinary infections."],
    [['allergy','rash','itching'], "For mild allergy/rash: avoid triggers and monitor progression. Seek urgent care if facial swelling, breathing difficulty, widespread rash, or dizziness occurs."],
    [['burn'], "For minor burns: cool under running water for 20 minutes, avoid ice/toothpaste, keep clean, and cover loosely. Seek care for large/deep/facial/genital burns or infection signs."],
    [['wound','cut','injury'], "Clean minor wounds with clean water, apply pressure for bleeding, and keep covered. Seek care for deep wounds, uncontrolled bleeding, contamination, or delayed healing."],
    [['sprain','twist'], "For sprain: rest, ice, compression, and elevation in first 24-48 hours. Seek evaluation if severe pain, inability to bear weight, deformity, or persistent swelling."],
    [['fracture','broken bone'], "Suspected fracture needs immobilization and urgent medical evaluation. Avoid moving the injured part and seek immediate care."],
    [['first aid'], "For first aid, focus on safety, airway/breathing/circulation, bleeding control, and early medical help when red flags exist. If you share the exact scenario, I can provide stepwise guidance."],
    [['pregnancy','antenatal'], "During pregnancy, avoid self-medication and follow obstetric advice. Seek urgent care for bleeding, severe abdominal pain, reduced fetal movement, severe headache, swelling, or breathlessness."],
    [['child fever','baby fever','pediatric fever'], "In children with fever, ensure hydration and monitor activity/feeding. Seek urgent care for persistent high fever, breathing difficulty, seizures, poor feeding, or lethargy."],
    [['asthma','wheezing'], "For wheeze/asthma symptoms, use prescribed reliever inhaler as directed and monitor breathing. Seek urgent care if poor response, severe breathlessness, or inability to speak full sentences."],
    [['ear pain','ear discharge'], "Ear pain/discharge needs clinical ear examination, especially with fever or hearing changes. Avoid inserting objects or self-cleaning deeply."],
    [['eye redness','eye pain','eye irritation'], "For eye symptoms, avoid rubbing and avoid self-use of steroid drops. Seek urgent eye evaluation for pain, light sensitivity, trauma, or vision reduction."],
    [['tooth pain','dental pain'], "For dental pain, maintain oral hygiene and seek dental evaluation. Urgent care is needed if swelling, fever, difficulty opening mouth, or swallowing issues occur."],
    [['sleep problem','insomnia'], "For sleep difficulty, keep a fixed sleep schedule, reduce late caffeine/screens, and practice relaxation. Seek evaluation if persistent or affecting daytime function significantly."],
    [['stress','anxiety'], "Stress/anxiety can cause physical symptoms. Breathing exercises, sleep, and support help. Seek professional care if panic, persistent distress, or self-harm thoughts occur."],
    [['depression','low mood'], "Persistent low mood needs timely professional support. Seek urgent help if there are thoughts of self-harm, severe hopelessness, or inability to function."],
    [['weight loss','weight gain'], "Weight changes should be evaluated with diet, activity, thyroid/metabolic review, and medical history. Consult a doctor for persistent unexplained change."],
    [['thyroid'], "Thyroid-related symptoms require blood tests and doctor-guided treatment adjustment. Avoid changing thyroid medication dose without medical review."],
    [['back pain','neck pain','joint pain','knee pain'], "For musculoskeletal pain, posture correction, gentle activity, and short-term supportive care may help. Seek evaluation if severe pain, weakness, numbness, fever, or trauma history exists."],
    [['stroke','slurred speech','one side weakness'], "Possible stroke is an emergency. If facial droop, arm weakness, speech difficulty, or sudden confusion occurs, go to emergency immediately."],
  ];

  foreach ($templates as $rule) {
    $tokens = $rule[0];
    $text = $rule[1];
    foreach ($tokens as $token) {
      if (str_contains($q, strtolower((string)$token))) return $text;
    }
  }
  return null;
}

function format_citations(array $citations): string {
  if (count($citations) === 0) return '';
  $out = ["", "Sources:"];
  $i = 1;
  foreach (array_slice($citations, 0, 4) as $c) {
    $source = trim((string)($c['source'] ?? 'kb'));
    $note = trim((string)($c['note'] ?? $c['text'] ?? ''));
    if ($source === '' && $note === '') continue;
    $out[] = "- [S{$i}] {$source}" . ($note !== '' ? " - {$note}" : "");
    $i++;
  }
  return implode("\n", $out);
}

function rag_chunk_citations(array $ctxChunks): array {
  $out = [];
  foreach (array_slice($ctxChunks, 0, 4) as $c) {
    $out[] = [
      'source' => (string)($c['source'] ?? 'kb'),
      'note' => mb_substr(trim((string)($c['text'] ?? '')), 0, 140, 'UTF-8'),
    ];
  }
  return $out;
}

function local_rag_fallback_answer(string $intent, string $question, string $websiteKb, array $rt, array $ragMatches, bool $hasAttachment = false): array {
  $q = strtolower(trim($question));
  $websiteSpecific = website_kb_answer_with_section($question, $websiteKb);
  if (is_array($websiteSpecific)) {
    $section = trim((string)($websiteSpecific['section'] ?? 'Home'));
    return [
      'text' => (string)($websiteSpecific['text'] ?? ''),
      'citations' => [['source' => 'website', 'note' => "pkdnursinghome.com section: {$section}"]],
    ];
  }

  if (is_document_analysis_query($q)) {
    if ($hasAttachment) {
      return [
        'text' => "I received your attachment. I could not complete full report analysis right now. Please retry once; if it still fails, upload a clear image/PDF/text and I will summarize findings, abnormal values, medicines, cautions, and next steps.",
        'citations' => [['source' => 'attachment', 'note' => 'document analysis request detected']],
      ];
    }
    return [
      'text' => "Please attach the medical report or prescription file, then ask again. I will summarize key findings, abnormal values, medicine details, cautions, and next steps.",
      'citations' => [['source' => 'attachment', 'note' => 'no file attached']],
    ];
  }

  if ((str_contains($q, 'time') && (str_contains($q, 'now') || str_contains($q, 'current') || str_contains($q, 'what is')))
    || str_contains($q, 'time now')
    || str_contains($q, 'current time')) {
    return [
      'text' => "Current time (IST): " . current_ist_datetime_text() . ".",
      'citations' => [['source' => 'system_time', 'note' => 'Asia/Kolkata timezone']],
    ];
  }

  if (str_contains($q, 'date today') || (str_contains($q, 'today') && str_contains($q, 'date'))) {
    $dt = new DateTime('now', new DateTimeZone('Asia/Kolkata'));
    return [
      'text' => "Today's date (IST): " . $dt->format('Y-m-d') . ".",
      'citations' => [['source' => 'system_time', 'note' => 'Asia/Kolkata timezone']],
    ];
  }

  if ((str_contains($q, 'where') && (str_contains($q, 'hospital') || str_contains($q, 'nursing') || str_contains($q, 'nuring')))
    || str_contains($q, 'located')
    || str_contains($q, 'location')
    || str_contains($q, 'address')) {
    return [
      'text' => website_hospital_location_text(),
      'citations' => [['source' => 'website', 'note' => 'hospital contact/address details']],
    ];
  }

  if (str_contains($q, 'hospital name') || $q === 'hospital name' || $q === 'name' || str_contains($q, 'name of hospital')) {
    $name = website_hospital_name($websiteKb);
    return [
      'text' => "Hospital name: {$name}.",
      'citations' => [['source' => 'website', 'note' => 'pkdnursinghome.com']],
    ];
  }

  if ($intent === 'website') {
    return [
      'text' => website_summary_text($websiteKb),
      'citations' => [['source' => 'website', 'note' => 'pkdnursinghome.com snapshot']],
    ];
  }

  if ($intent === 'medical') {
    $templated = medical_template_response($q);
    if ($templated !== null) {
      return [
        'text' => $templated . " This guidance is general information and not a diagnosis.",
        'citations' => [['source' => 'medical_templates', 'note' => 'generic safety guidance']],
      ];
    }

    $medicalHints = [];
    foreach ($ragMatches as $chunk) {
      if (strtolower((string)($chunk['source'] ?? '')) !== 'medical_basics') continue;
      $txt = trim((string)($chunk['text'] ?? ''));
      if ($txt !== '') $medicalHints[] = $txt;
      if (count($medicalHints) >= 2) break;
    }

    if (str_contains($q, 'fever')) {
      $text = "For fever for 2 days: keep hydrated, take rest, and monitor temperature. "
        . "Please consult a doctor if fever persists beyond 48 hours, rises high, or if red-flag symptoms appear.";
      return [
        'text' => $text,
        'citations' => [['source' => 'medical_basics', 'note' => 'fever triage guidance']],
      ];
    }

    $base = "For symptom-related medical questions, I can provide basic safety guidance, but diagnosis and treatment need physician review.";
    if (count($medicalHints) > 0) {
      $base .= " " . $medicalHints[0];
    } else {
      $base .= " Please seek emergency care for severe symptoms (chest pain, breathing difficulty, stroke signs, heavy bleeding).";
    }
    return [
      'text' => $base,
      'citations' => [['source' => 'medical_basics', 'note' => 'safety triage guidance']],
    ];
  }

  $sql = sql_grounded_answer($question, $rt);
  if ($sql !== null) {
    return [
      'text' => (string)($sql['text'] ?? ''),
      'citations' => is_array($sql['citations'] ?? null) ? $sql['citations'] : [],
    ];
  }

  if (count($ragMatches) > 0) {
    $top = trim((string)($ragMatches[0]['text'] ?? ''));
    if ($top !== '') {
      return [
        'text' => $top,
        'citations' => rag_chunk_citations($ragMatches),
      ];
    }
  }

  return [
    'text' => "Please ask one specific question. I can help with medical basics, OPD/IPD counts, appointments, billing, doctors, services, or website details.",
    'citations' => [],
  ];
}

function generic_free_assistant_response(array $messages, string $websiteKb, array $rt, bool $hasAttachment = false): string {
  $q = strtolower(trim(last_user_message($messages)));
  $today = (string)($rt['today'] ?? date('Y-m-d'));
  $opdToday = (string)($rt['opd_today'] ?? 0);
  $appointmentsToday = (string)($rt['appointments_today'] ?? 0);
  $ipdAdmittedToday = (string)($rt['ipd_admitted_today'] ?? 0);
  $ipdDischargedToday = (string)($rt['ipd_discharged_today'] ?? 0);
  $ipdCurrent = (string)($rt['ipd_current'] ?? 0);
  $billsToday = (string)($rt['bills_today'] ?? 0);
  $billedAmount = (string)($rt['billed_amount_today'] ?? 0);
  $doctors = is_array($rt['doctors'] ?? null) ? $rt['doctors'] : [];
  $services = is_array($rt['services'] ?? null) ? $rt['services'] : [];

  if ($q === '') {
    return "Ask one specific query, for example: 'How many OPD today?', 'Appointments today?', 'List doctors', or 'Website info'.";
  }

  $websiteSpecific = website_kb_answer_with_section($q, $websiteKb);
  if (is_array($websiteSpecific)) {
    $txt = trim((string)($websiteSpecific['text'] ?? ''));
    $section = trim((string)($websiteSpecific['section'] ?? 'Home'));
    return $txt . "\nSection: " . $section;
  }

  if (is_document_analysis_query($q)) {
    if ($hasAttachment) {
      return "Document analysis request received. I can summarize key findings, abnormal values, medicines, cautions, and next steps from the attached file.";
    }
    return "Please attach the medical report/prescription file and ask again to analyze it.";
  }

  $templatedMedical = medical_template_response($q);
  if ($templatedMedical !== null) {
    return $templatedMedical . " This guidance is general information and not a diagnosis.";
  }

  if ((str_contains($q, 'time') && (str_contains($q, 'now') || str_contains($q, 'current') || str_contains($q, 'what is')))
    || str_contains($q, 'time now')
    || str_contains($q, 'current time')) {
    return "Current time (IST): " . current_ist_datetime_text() . ".";
  }

  if (str_contains($q, 'date today') || (str_contains($q, 'today') && str_contains($q, 'date'))) {
    $dt = new DateTime('now', new DateTimeZone('Asia/Kolkata'));
    return "Today's date (IST): " . $dt->format('Y-m-d') . ".";
  }

  if ((str_contains($q, 'where') && (str_contains($q, 'hospital') || str_contains($q, 'nursing') || str_contains($q, 'nuring')))
    || str_contains($q, 'located')
    || str_contains($q, 'location')
    || str_contains($q, 'address')) {
    return website_hospital_location_text();
  }

  if (str_contains($q, 'hospital name') || $q === 'hospital name' || str_contains($q, 'name of hospital')) {
    return "Hospital name: " . website_hospital_name($websiteKb) . ".";
  }

  if (str_contains($q, 'chest pain') || (str_contains($q, 'chest') && str_contains($q, 'pain'))) {
    return "Go to emergency immediately if chest pain is severe, pressure-like, lasts more than a few minutes, "
      . "or is associated with breathlessness, sweating, nausea, fainting, or pain spreading to arm/jaw. "
      . "Do not delay - seek urgent medical evaluation.";
  }

  if (str_contains($q, 'fever')) {
    return "For fever: hydrate well, rest, and monitor temperature. "
      . "If fever persists beyond 48 hours, becomes high, or is associated with warning signs, consult a doctor promptly.";
  }

  if (str_contains($q, 'burn')) {
    return "For minor burns: cool under running water for 20 minutes, avoid ice/toothpaste, and keep the area clean. "
      . "Seek medical care for large, deep, facial, genital, or infected burns.";
  }

  if (str_contains($q, 'dehydrat')) {
    return "Common dehydration signs include dry mouth, dizziness, fatigue, dark/reduced urine, and thirst. "
      . "Seek urgent care if persistent vomiting, confusion, lethargy, or inability to drink fluids occurs.";
  }

  if (str_contains($q, 'opd')) {
    return "OPD visits today ({$today}): {$opdToday}.";
  }

  if (str_contains($q, 'ipd')) {
    return "IPD today ({$today}) - Admitted: {$ipdAdmittedToday}, Discharged: {$ipdDischargedToday}, Current Admitted: {$ipdCurrent}.";
  }

  if (str_contains($q, 'appointment')) {
    return "Appointments today ({$today}): {$appointmentsToday}.";
  }

  if (str_contains($q, 'bill') || str_contains($q, 'billing') || str_contains($q, 'collection') || str_contains($q, 'revenue')) {
    return "Billing today ({$today}) - Bills: {$billsToday}, Amount: {$billedAmount}.";
  }

  if (str_contains($q, 'doctor')) {
    if (count($doctors) === 0) return "Doctor list is not available right now.";
    return "Doctors: " . implode(", ", $doctors) . ".";
  }

  if (str_contains($q, 'service')) {
    if (count($services) === 0) return "Service list is not available right now.";
    return "Services: " . implode(", ", $services) . ".";
  }

  if (str_contains($q, 'website') || str_contains($q, 'site') || str_contains($q, 'about') || str_contains($q, 'hospital info') || str_contains($q, 'hospital')) {
    return website_summary_text($websiteKb);
  }

  return "Please ask one specific question. I can help with basic medical guidance, OPD/IPD counts, appointments, billing, doctors, services, or website info.";
}

function prompt_catalogue_text(): string {
  return implode("\n", [
    "",
    "Suggested prompts:",
    "- Hospital info: What services are available at PKD Nursing Home?",
    "- Hospital timing: What are OPD timings and emergency availability?",
    "- Doctors list: Show all doctors and specialties.",
    "- Doctor lookup: Which doctor is available for gynecology/pediatrics/general medicine?",
    "- Appointments today: How many appointments are there today?",
    "- Appointment status: Show pending, confirmed, and completed appointments today.",
    "- OPD today: How many OPD visits today?",
    "- OPD doctor-wise: Show OPD counts by doctor for today.",
    "- OPD queue: What is today's OPD token status?",
    "- IPD today: How many IPD admissions and discharges today?",
    "- IPD active: How many currently admitted IPD patients?",
    "- Admission summary: Show last 7 days admission and discharge trend.",
    "- Billing today: How many bills generated today and total amount?",
    "- Patient flow: Compare appointments vs OPD vs IPD today.",
    "- Website details: Summarize key information from www.pkdnursinghome.com.",
  ]);
}

function with_prompt_catalogue(string $content): string {
  // Keep responses focused: do not append long prompt lists to every reply.
  return rtrim($content);
}

function build_conversation_text(array $messages): string {
  $lines = [];
  foreach ($messages as $m) {
    if (!is_array($m)) continue;
    $role = strtolower(trim((string)($m['role'] ?? 'user')));
    $content = trim((string)($m['content'] ?? ''));
    if ($content === '') continue;
    if (!in_array($role, ['user', 'assistant', 'system'], true)) $role = 'user';
    $lines[] = strtoupper($role) . ': ' . $content;
  }
  return implode("\n", $lines);
}

function normalize_attachment($raw): ?array {
  if (!is_array($raw)) return null;
  $name = trim((string)($raw['name'] ?? ''));
  $mime = trim((string)($raw['mime'] ?? 'application/octet-stream'));
  $text = trim((string)($raw['text'] ?? ''));
  $base64 = trim((string)($raw['base64'] ?? ''));
  if ($name === '' && $text === '' && $base64 === '') return null;
  if ($base64 !== '') {
    $base64 = preg_replace('/\s+/', '', $base64);
    if (strlen((string)$base64) > 8 * 1024 * 1024) {
      $base64 = '';
    }
  }
  if (strlen($text) > 20000) $text = substr($text, 0, 20000);
  return [
    'name' => $name !== '' ? $name : 'attachment',
    'mime' => $mime !== '' ? $mime : 'application/octet-stream',
    'text' => $text,
    'base64' => $base64,
  ];
}

function call_gemini_response(
  array $messages,
  string $websiteKb,
  string $realtimeSnapshot,
  string $geminiKey,
  string $geminiModel,
  ?array $attachment = null
): ?string {
  $systemInstruction = "You are a professional clinical assistant for PKD Nursing Home. "
    . "Answer concisely and specifically to the user's question. "
    . "Do not provide unrelated metrics or full summaries unless explicitly requested. "
    . "Keep response to a maximum of 3 short bullet points or 2 short sentences. "
    . "Use website and realtime DB context when relevant. "
    . "If a medical report/prescription is attached, analyze it in this order: key findings, abnormal values, medicine summary, cautions, next steps. "
    . "For diagnosis/treatment decisions, advise physician consultation.";
  $conversation = build_conversation_text($messages);
  $contextParts = [];
  if (trim($websiteKb) !== '') {
    $contextParts[] = "Website knowledge:\n" . $websiteKb;
  }
  if (trim($realtimeSnapshot) !== '') {
    $contextParts[] = "Realtime hospital data:\n" . $realtimeSnapshot;
  }
  $contextBlock = implode("\n\n", $contextParts);

  $parts = [
    ["text" => "SYSTEM INSTRUCTION:\n" . $systemInstruction],
    ["text" => $contextBlock !== '' ? $contextBlock : "No external context available."],
  ];
  if (is_array($attachment)) {
    $attText = trim((string)($attachment['text'] ?? ''));
    $attName = trim((string)($attachment['name'] ?? 'attachment'));
    $attMime = trim((string)($attachment['mime'] ?? 'application/octet-stream'));
    if ($attText !== '') {
      $parts[] = ["text" => "Attached file text ({$attName}):\n" . $attText];
    }
    $attBase64 = trim((string)($attachment['base64'] ?? ''));
    if ($attBase64 !== '') {
      $parts[] = [
        "inline_data" => [
          "mime_type" => $attMime,
          "data" => $attBase64,
        ],
      ];
      $parts[] = ["text" => "Attached file: {$attName}. Please analyze this report/prescription carefully."];
    }
  }
  $parts[] = ["text" => "Conversation:\n" . $conversation];
  $parts[] = ["text" => "Now answer only the latest user question. Do not include unrelated data."];

  $payload = [
    "contents" => [[
      "role" => "user",
      "parts" => $parts,
    ]],
    "generationConfig" => [
      "temperature" => 0.3,
      "maxOutputTokens" => 1000,
    ],
  ];

  $url = "https://generativelanguage.googleapis.com/v1beta/models/"
    . rawurlencode($geminiModel)
    . ":generateContent?key="
    . rawurlencode($geminiKey);

  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_POSTFIELDS => json_encode($payload),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 30,
  ]);
  $raw = curl_exec($ch);
  $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  curl_close($ch);
  if ($raw === false || $status < 200 || $status >= 300) return null;

  $resp = json_decode($raw, true);
  if (!is_array($resp)) return null;
  $parts = $resp['candidates'][0]['content']['parts'] ?? null;
  if (!is_array($parts)) return null;
  $texts = [];
  foreach ($parts as $p) {
    $t = trim((string)($p['text'] ?? ''));
    if ($t !== '') $texts[] = $t;
  }
  $out = trim(implode("\n", $texts));
  return $out !== '' ? $out : null;
}

function call_gemini_document_response(
  string $latestQuestion,
  string $geminiKey,
  string $geminiModel,
  ?array $attachment = null
): ?string {
  $parts = [[
    "text" => "You are a clinical assistant. Analyze the attached report/prescription. "
      . "Return only: Key findings, Abnormal values, Medicine/Test summary, Cautions, Next steps. "
      . "Keep it concise and safe. If uncertain, say so."
  ]];

  $q = trim($latestQuestion);
  if ($q !== '') {
    $parts[] = ["text" => "User question: " . $q];
  }

  if (is_array($attachment)) {
    $attText = trim((string)($attachment['text'] ?? ''));
    if ($attText !== '') {
      $parts[] = ["text" => "Extracted document text:\n" . $attText];
    }
    $attBase64 = trim((string)($attachment['base64'] ?? ''));
    $attMime = trim((string)($attachment['mime'] ?? 'application/octet-stream'));
    if ($attBase64 !== '') {
      $parts[] = [
        "inline_data" => [
          "mime_type" => $attMime,
          "data" => $attBase64,
        ],
      ];
    }
  }

  $payload = [
    "contents" => [[
      "role" => "user",
      "parts" => $parts,
    ]],
    "generationConfig" => [
      "temperature" => 0.2,
      "maxOutputTokens" => 1200,
    ],
  ];

  $url = "https://generativelanguage.googleapis.com/v1beta/models/"
    . rawurlencode($geminiModel)
    . ":generateContent?key="
    . rawurlencode($geminiKey);

  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_POSTFIELDS => json_encode($payload),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 45,
  ]);
  $raw = curl_exec($ch);
  $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  curl_close($ch);
  if ($raw === false || $status < 200 || $status >= 300) {
    $errResp = is_string($raw) ? json_decode($raw, true) : null;
    $errMsg = trim((string)($errResp['error']['message'] ?? ''));
    if ($errMsg !== '') {
      return "Attachment analysis API error: " . $errMsg;
    }
    return null;
  }

  $resp = json_decode($raw, true);
  if (!is_array($resp)) return null;
  $parts = $resp['candidates'][0]['content']['parts'] ?? null;
  if (!is_array($parts)) {
    $blockReason = trim((string)($resp['promptFeedback']['blockReason'] ?? ''));
    if ($blockReason !== '') {
      return "Attachment analysis was blocked by model safety filter: " . $blockReason;
    }
    $modelMsg = trim((string)($resp['candidates'][0]['finishMessage'] ?? $resp['candidates'][0]['finishReason'] ?? ''));
    if ($modelMsg !== '') {
      return "Attachment analysis could not produce text output: " . $modelMsg;
    }
    return null;
  }
  $texts = [];
  foreach ($parts as $p) {
    $t = trim((string)($p['text'] ?? ''));
    if ($t !== '') $texts[] = $t;
  }
  $out = trim(implode("\n", $texts));
  return $out !== '' ? $out : null;
}

function call_openai_document_fallback(string $openaiKey, ?array $attachment = null): ?string {
  if (!is_array($attachment)) return null;
  $attText = trim((string)($attachment['text'] ?? ''));
  $attBase64 = trim((string)($attachment['base64'] ?? ''));
  $attMime = trim((string)($attachment['mime'] ?? 'application/octet-stream'));
  $model = resolve_config_value('OPENAI_MODEL');
  if (!$model) $model = 'gpt-4o-mini';

  $userContent = [];
  $userContent[] = [
    'type' => 'text',
    'text' => "Analyze this medical report/prescription and return:\n"
      . "1) Key findings\n2) Abnormal values\n3) Medicines/tests\n4) Cautions\n5) Next steps.\n"
      . "Keep it concise and clinically safe.",
  ];
  if ($attText !== '') {
    $userContent[] = ['type' => 'text', 'text' => "Extracted report text:\n" . $attText];
  }
  if ($attBase64 !== '' && str_starts_with($attMime, 'image/')) {
    $userContent[] = [
      'type' => 'image_url',
      'image_url' => ['url' => 'data:' . $attMime . ';base64,' . $attBase64],
    ];
  }
  if (count($userContent) <= 1) return null;

  $payload = json_encode([
    'model' => $model,
    'messages' => [
      ['role' => 'system', 'content' => 'You are a clinical assistant. Do not diagnose. Summarize clearly and safely.'],
      ['role' => 'user', 'content' => $userContent],
    ],
    'temperature' => 0.2,
  ]);
  $ch = curl_init('https://api.openai.com/v1/chat/completions');
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => [
      'Content-Type: application/json',
      'Authorization: Bearer ' . $openaiKey,
    ],
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 40,
  ]);
  $raw = curl_exec($ch);
  $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  curl_close($ch);
  $resp = $raw ? json_decode($raw, true) : null;
  if ($raw === false) return "OPENAI_ERROR: request_failed";
  if ($status < 200 || $status >= 300 || !is_array($resp)) {
    $err = trim((string)($resp['error']['message'] ?? ''));
    return "OPENAI_ERROR: " . ($err !== '' ? $err : ("status_" . $status));
  }
  $content = trim((string)($resp['choices'][0]['message']['content'] ?? ''));
  if ($content === '') return "OPENAI_ERROR: empty_response";
  return $content;
}

function analyze_document_text_fallback(string $text): ?string {
  $clean = trim(preg_replace('/\s+/', ' ', $text));
  if ($clean === '') return null;
  $lower = strtolower($clean);

  $sentences = preg_split('/(?<=[\.\!\?])\s+/', $clean) ?: [];
  $keyFindings = [];
  foreach ($sentences as $s) {
    $s = trim($s);
    if ($s === '') continue;
    if (preg_match('/\b(hb|hemoglobin|wbc|rbc|platelet|creatinine|urea|glucose|sugar|bp|spo2|pulse|temperature|fever|diagnosis|impression|finding)\b/i', $s)) {
      $keyFindings[] = $s;
    }
    if (count($keyFindings) >= 3) break;
  }
  if (count($keyFindings) === 0) {
    $preview = array_slice($sentences, 0, 2);
    $keyFindings = array_values(array_filter(array_map('trim', $preview)));
  }

  $abnormal = [];
  if (preg_match_all('/\b([A-Za-z][A-Za-z\s\/%-]{1,30})[:\-\s]+([<>]?\s?\d+(?:\.\d+)?)\s*([A-Za-z%\/]+)?\b/', $text, $m, PREG_SET_ORDER)) {
    foreach ($m as $row) {
      $label = trim((string)$row[1]);
      $value = trim((string)$row[2]);
      $unit = trim((string)($row[3] ?? ''));
      if ($label === '' || $value === '') continue;
      $abnormal[] = $label . ': ' . $value . ($unit !== '' ? (' ' . $unit) : '');
      if (count($abnormal) >= 5) break;
    }
  }

  $meds = [];
  if (preg_match_all('/\b(tab|tablet|cap|capsule|syrup|inj|injection|ointment|drops|od|bd|tid|qhs)\b[^\n\.]{0,80}/i', $text, $mm)) {
    foreach ($mm[0] as $hit) {
      $v = trim(preg_replace('/\s+/', ' ', (string)$hit));
      if ($v !== '') $meds[] = $v;
      if (count($meds) >= 4) break;
    }
  }

  $out = [];
  $out[] = "Key findings:";
  foreach ($keyFindings as $k) $out[] = "- " . $k;
  $out[] = "";
  $out[] = "Abnormal values (extracted):";
  if (count($abnormal) > 0) {
    foreach ($abnormal as $a) $out[] = "- " . $a;
  } else {
    $out[] = "- Could not reliably detect numeric abnormalities from text.";
  }
  $out[] = "";
  $out[] = "Medicines/tests mentioned:";
  if (count($meds) > 0) {
    foreach ($meds as $m1) $out[] = "- " . $m1;
  } else {
    $out[] = "- Not clearly identified from extracted text.";
  }
  $out[] = "";
  $out[] = "Cautions:";
  $out[] = "- This is an automated summary from extracted text and may miss context.";
  $out[] = "- Please confirm with treating doctor before treatment decisions.";
  $out[] = "";
  $out[] = "Next steps:";
  $out[] = "- Share this report with your doctor for clinical interpretation.";
  $out[] = "- If severe symptoms are present, seek emergency care immediately.";
  if (str_contains($lower, 'fever')) {
    $out[] = "- For persistent/high fever (>48 hours), arrange in-person review.";
  }

  return implode("\n", $out);
}

function extract_text_from_pdf_base64(string $base64): string {
  $base64 = preg_replace('/\s+/', '', $base64);
  if (!is_string($base64) || $base64 === '') return '';
  $raw = base64_decode($base64, true);
  if (!is_string($raw) || $raw === '' || !str_starts_with($raw, '%PDF')) return '';

  $texts = [];

  if (preg_match_all('/\(([^\\)]{2,500})\)\s*Tj/s', $raw, $m1)) {
    foreach (($m1[1] ?? []) as $chunk) {
      $t = trim((string)$chunk);
      if ($t !== '') $texts[] = $t;
      if (count($texts) > 400) break;
    }
  }

  if (preg_match_all('/\[(.*?)\]\s*TJ/s', $raw, $m2)) {
    foreach (($m2[1] ?? []) as $block) {
      if (preg_match_all('/\(([^\\)]{1,300})\)/s', (string)$block, $in)) {
        foreach (($in[1] ?? []) as $chunk) {
          $t = trim((string)$chunk);
          if ($t !== '') $texts[] = $t;
          if (count($texts) > 700) break 2;
        }
      }
    }
  }

  // If page content is image-only/scanned, extracting from raw ASCII creates noisy PDF metadata.
  // Do not use raw binary fallback; instead return empty and let caller request clearer/OCR text.
  if (count($texts) === 0) return '';

  $joined = implode("\n", $texts);
  $collapsed = trim((string)preg_replace('/\s+/', ' ', $joined));
  if ($collapsed === '') return '';

  $noiseTokens = [
    '/XObject', '/Subtype', '/Filter', '/DCTDecode', '/DeviceRGB',
    '/BitsPerComponent', 'Interpolate', '%PDF', 'obj', 'endobj', 'stream', 'endstream'
  ];
  $noiseHits = 0;
  foreach ($noiseTokens as $tok) {
    if (stripos($collapsed, $tok) !== false) $noiseHits++;
  }

  $alphaCount = preg_match_all('/[A-Za-z]/', $collapsed);
  $spaceCount = substr_count($collapsed, ' ');
  $looksReadable = $alphaCount !== false && $alphaCount > 120 && $spaceCount > 20;

  if ($noiseHits >= 3 || !$looksReadable) return '';
  return substr($collapsed, 0, 20000);
}

$body = read_json_body();
$messages = $body['messages'] ?? [];
if (!is_array($messages)) $messages = [];
$fallbackQuestion = trim((string)($body['question'] ?? $body['message'] ?? $body['input'] ?? ''));
if (count($messages) === 0 && $fallbackQuestion !== '') {
  $messages = [['role' => 'user', 'content' => $fallbackQuestion]];
}
if (count($messages) === 0 && isset($body['_raw'])) {
  $rawText = (string)$body['_raw'];
  if (preg_match('/\"content\"\\s*:\\s*\"([^\"]+)\"/i', $rawText, $m)) {
    $rawQuestion = trim(str_replace(['\\n', '\\r', '\\"'], ["\n", "\r", '"'], $m[1]));
    if ($rawQuestion !== '') {
      $messages = [['role' => 'user', 'content' => $rawQuestion]];
    }
  }
}
$assistantMode = strtolower((string)(resolve_config_value('CHAT_ASSISTANT_MODE', 'rag') ?? 'rag'));
$openaiKey = resolve_config_value('OPENAI_API_KEY');
$geminiKey = resolve_first_config_value([
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_GENAI_API_KEY',
  'GEMINI_KEY',
  'GOOGLE_GEMINI_API_KEY',
  'GENAI_API_KEY',
]);
$geminiModelRaw = resolve_config_value('GEMINI_MODEL', 'gemini-2.5-flash') ?: 'gemini-2.5-flash';
$geminiModel = normalize_gemini_model($geminiModelRaw);
$geminiFallbackModelRaw = resolve_config_value('GEMINI_FALLBACK_MODEL', 'gemini-1.5-flash') ?: 'gemini-1.5-flash';
$geminiFallbackModel = normalize_gemini_model($geminiFallbackModelRaw);
$diagFlag = (string)($body['diag'] ?? ($_GET['diag'] ?? ''));
if ($diagFlag === 'status') {
  echo json_encode([
    'diag' => true,
    'mode' => $assistantMode,
    'gemini_model' => $geminiModel,
    'gemini_key_detected' => ($geminiKey !== null && trim((string)$geminiKey) !== ''),
    'openai_key_detected' => ($openaiKey !== null && trim((string)$openaiKey) !== ''),
  ]);
  exit;
}
if ($diagFlag === '1') {
  echo json_encode([
    'diag' => true,
    'post_keys' => array_keys($_POST ?? []),
    'has_raw' => isset($body['_raw']),
    'raw_len' => isset($body['_raw']) ? strlen((string)$body['_raw']) : 0,
    'fallback_question' => $fallbackQuestion,
    'messages_count' => is_array($messages) ? count($messages) : 0,
    'last_user_message' => last_user_message(is_array($messages) ? $messages : []),
    'assistant_mode' => $assistantMode,
    'gemini_model' => $geminiModel,
    'gemini_key_detected' => ($geminiKey !== null && trim((string)$geminiKey) !== ''),
    'openai_key_detected' => ($openaiKey !== null && trim((string)$openaiKey) !== ''),
  ]);
  exit;
}

$requestStartedAt = microtime(true);
$attachment = normalize_attachment($body['attachment'] ?? null);
$hasAttachment = is_array($attachment) && (
  trim((string)($attachment['text'] ?? '')) !== '' || trim((string)($attachment['base64'] ?? '')) !== ''
);

$websiteKb = website_knowledge_snapshot();
$rt = realtime_hospital_data();
$realtimeSnapshot = (string)($rt['snapshot_text'] ?? '');
$latestQuestion = last_user_message($messages);
$intent = classify_intent($latestQuestion);
$docAnalysisRequested = is_document_analysis_query($latestQuestion);
$baseTopK = (int)(resolve_config_value('RAG_TOP_K', '8') ?? '8');
$effectiveTopK = rag_autotune_top_k(max(4, $baseTopK));
$ragChunks = rag_base_chunks($websiteKb, $rt, $realtimeSnapshot);
$ragMatches = retrieve_rag_context($latestQuestion, $ragChunks, $effectiveTopK);
$ragContext = rag_context_text($ragMatches);

// Force document-analysis requests through model path first so they don't fall into generic fallback text.
if ($docAnalysisRequested) {
  $attachmentText = is_array($attachment) ? trim((string)($attachment['text'] ?? '')) : '';
  $attachmentMime = is_array($attachment) ? strtolower(trim((string)($attachment['mime'] ?? ''))) : '';
  $attachmentBase64 = is_array($attachment) ? trim((string)($attachment['base64'] ?? '')) : '';
  if ($attachmentText === '' && $attachmentBase64 !== '' && ($attachmentMime === 'application/pdf' || str_contains((string)($attachment['name'] ?? ''), '.pdf'))) {
    $pdfExtract = extract_text_from_pdf_base64($attachmentBase64);
    if ($pdfExtract !== '' && is_array($attachment)) {
      $attachment['text'] = $pdfExtract;
      $attachmentText = $pdfExtract;
    }
  }

  $geminiDocError = '';
  if ($geminiKey) {
    $geminiDoc = call_gemini_document_response($latestQuestion, $geminiKey, $geminiModel, $attachment);
    if ($geminiDoc !== null) {
      $isGeminiApiError = str_starts_with($geminiDoc, 'Attachment analysis API error:');
      $isQuotaOrRateLimit = $isGeminiApiError && (
        stripos($geminiDoc, 'quota exceeded') !== false ||
        stripos($geminiDoc, 'rate limit') !== false ||
        stripos($geminiDoc, '429') !== false
      );
      if ($isQuotaOrRateLimit) {
        // Automatic fallback to secondary Gemini model when primary hits quota.
        if ($geminiFallbackModel !== '' && strcasecmp($geminiFallbackModel, $geminiModel) !== 0) {
          $geminiDocAlt = call_gemini_document_response($latestQuestion, $geminiKey, $geminiFallbackModel, $attachment);
          if ($geminiDocAlt !== null && !str_starts_with($geminiDocAlt, 'Attachment analysis API error:')) {
            echo json_encode([
              'content' => with_prompt_catalogue($geminiDocAlt) . "\n\n[Note: Primary Gemini model quota was exceeded. Used fallback model: {$geminiFallbackModel}.]",
              'mode' => 'doc-analysis-gemini-fallback-model',
              'model' => $geminiFallbackModel,
              'intent' => 'medical',
            ]);
            exit;
          }
        }
        $geminiDocError = $geminiDoc;
      } else {
      echo json_encode([
        'content' => with_prompt_catalogue($geminiDoc),
        'mode' => 'doc-analysis-gemini',
        'model' => $geminiModel,
        'intent' => 'medical',
      ]);
      exit;
      }
    }
  }
  if (is_array($attachment) && $attachmentText !== '') {
    $localDoc = analyze_document_text_fallback($attachmentText);
    if ($localDoc !== null) {
      echo json_encode([
        'content' => with_prompt_catalogue($localDoc),
        'mode' => 'doc-analysis-local-fallback',
        'intent' => 'medical',
      ]);
      exit;
    }
  }
  if ($openaiKey && is_array($attachment) && trim((string)($attachment['text'] ?? '')) !== '') {
    $requestMessages = [
      ['role' => 'system', 'content' => 'You are a clinical assistant. Analyze provided report/prescription text safely and concisely.'],
      ['role' => 'user', 'content' => "Attached report/prescription text:\n" . trim((string)$attachment['text'])],
      ['role' => 'user', 'content' => "Summarize key findings, abnormal values, medicines/tests, cautions, and next steps."],
    ];
    $model = resolve_config_value('OPENAI_MODEL');
    if (!$model) $model = 'gpt-4o-mini';
    $payload = json_encode([
      'model' => $model,
      'messages' => $requestMessages,
      'temperature' => 0.2,
    ]);
    $ch = curl_init('https://api.openai.com/v1/chat/completions');
    curl_setopt_array($ch, [
      CURLOPT_POST => true,
      CURLOPT_HTTPHEADER => [
        'Content-Type: application/json',
        'Authorization: Bearer ' . $openaiKey,
      ],
      CURLOPT_POSTFIELDS => $payload,
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => 30,
    ]);
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $resp = $raw ? json_decode($raw, true) : null;
    if ($raw !== false && $status >= 200 && $status < 300 && is_array($resp)) {
      $content = trim((string)($resp['choices'][0]['message']['content'] ?? ''));
      if ($content !== '') {
        if ($geminiDocError !== '') {
          $content = $content . "\n\n[Note: Gemini quota was temporarily exceeded, so this response used fallback model processing.]";
        }
        echo json_encode([
          'content' => with_prompt_catalogue($content),
          'mode' => 'doc-analysis-openai-text-fallback',
          'intent' => 'medical',
        ]);
        exit;
      }
    }
  }
  if ($openaiKey && is_array($attachment)) {
    $openaiVisionDoc = call_openai_document_fallback($openaiKey, $attachment);
    if ($openaiVisionDoc !== null && !str_starts_with($openaiVisionDoc, 'OPENAI_ERROR:')) {
      if ($geminiDocError !== '') {
        $openaiVisionDoc .= "\n\n[Note: Gemini quota was temporarily exceeded, so this response used fallback model processing.]";
      }
      echo json_encode([
        'content' => with_prompt_catalogue($openaiVisionDoc),
        'mode' => 'doc-analysis-openai-vision-fallback',
        'intent' => 'medical',
      ]);
      exit;
    }
    if (is_string($openaiVisionDoc) && str_starts_with($openaiVisionDoc, 'OPENAI_ERROR:') && $geminiDocError !== '') {
      echo json_encode([
        'content' => $geminiDocError . "\n\nOpenAI fallback failed: " . substr($openaiVisionDoc, strlen('OPENAI_ERROR: ')),
        'mode' => 'doc-analysis-fallback-error',
        'intent' => 'medical',
      ]);
      exit;
    }
  }
  if ($geminiDocError !== '') {
    echo json_encode([
      'content' => $geminiDocError,
      'mode' => 'doc-analysis-gemini-error',
      'intent' => 'medical',
    ]);
    exit;
  }
  if ($hasAttachment) {
    if (!$geminiKey && !$openaiKey) {
      echo json_encode([
        'content' => "I received the file, but AI analysis key is not available on the server runtime. "
          . "Please configure GEMINI_API_KEY for this API path and retry.",
        'mode' => 'doc-analysis-missing-key',
        'intent' => 'medical',
      ]);
      exit;
    }
    echo json_encode([
      'content' => "I received the file, but readable medical text could not be extracted. "
        . "This looks like a scanned/image PDF. Please upload a clearer text-based PDF or image with readable text.",
      'mode' => 'doc-analysis-unreadable',
      'intent' => 'medical',
    ]);
    exit;
  }
  $fallbackDoc = $hasAttachment
    ? "I received the attachment, but analysis could not be completed. Please retry with a clear image/PDF or text file."
    : "Please attach the medical report/prescription file, then ask me to analyze it.";
  echo json_encode([
    'content' => $fallbackDoc,
    'mode' => 'doc-analysis-fallback',
    'intent' => 'medical',
  ]);
  exit;
}

if ($assistantMode === 'rag') {
  $sqlAnswer = sql_grounded_answer($latestQuestion, $rt);
  if ($intent === 'operational' && $sqlAnswer !== null) {
    $text = $sqlAnswer['text'] . format_citations($sqlAnswer['citations'] ?? []);
    rag_log_event([
      'mode' => 'rag-sql-route',
      'intent' => $intent,
      'question' => $latestQuestion,
      'latency_ms' => (int)round((microtime(true) - $requestStartedAt) * 1000),
      'top_k' => $effectiveTopK,
      'ctx_count' => count($ragMatches),
      'fallback' => false,
    ]);
    echo json_encode([
      'content' => $text,
      'mode' => 'rag-sql-route',
      'citations' => $sqlAnswer['citations'] ?? [],
      'intent' => $intent,
      'top_k' => $effectiveTopK,
    ]);
    exit;
  }

  if ($geminiKey) {
    $geminiText = call_gemini_response($messages, $ragContext, $realtimeSnapshot, $geminiKey, $geminiModel, $attachment);
    if ($geminiText !== null) {
      $citations = rag_chunk_citations($ragMatches);
      $final = with_prompt_catalogue($geminiText) . format_citations($citations);
      rag_log_event([
        'mode' => 'rag-gemini',
        'intent' => $intent,
        'question' => $latestQuestion,
        'latency_ms' => (int)round((microtime(true) - $requestStartedAt) * 1000),
        'top_k' => $effectiveTopK,
        'ctx_count' => count($ragMatches),
        'fallback' => false,
      ]);
      echo json_encode([
        'content' => $final,
        'mode' => 'rag-gemini',
        'model' => $geminiModel,
        'citations' => $citations,
        'intent' => $intent,
        'top_k' => $effectiveTopK,
      ]);
      exit;
    }
  }

  if ($openaiKey) {
    $ragPrompt = "You are a clinical assistant for PKD Nursing Home. "
      . "Answer ONLY the latest user question, concisely. "
      . "Do not dump all available information. "
      . "Include only directly relevant facts. "
      . "Limit to 2 short sentences or up to 3 bullets. "
      . "Use retrieved context first. If uncertain, say so and advise physician consultation.";

    $requestMessages = [
      ['role' => 'system', 'content' => $ragPrompt],
      ['role' => 'system', 'content' => $ragContext],
    ];
    if ($hasAttachment) {
      $attName = trim((string)($attachment['name'] ?? 'attachment'));
      $attText = trim((string)($attachment['text'] ?? ''));
      if ($attText !== '') {
        $requestMessages[] = ['role' => 'system', 'content' => "Attached document ({$attName}) extracted text:\n" . $attText];
      } else {
        $requestMessages[] = ['role' => 'system', 'content' => "User attached a medical file ({$attName}). If document text is unavailable, ask user to upload clearer text/image/PDF and provide best-effort guidance."];
      }
    }
    foreach ($messages as $m) {
      if (!is_array($m)) continue;
      $role = (string)($m['role'] ?? '');
      $content = (string)($m['content'] ?? '');
      if (!in_array($role, ['user', 'assistant', 'system'], true)) continue;
      if (trim($content) === '') continue;
      $requestMessages[] = ['role' => $role, 'content' => $content];
    }

    $model = resolve_config_value('OPENAI_MODEL');
    if (!$model) $model = 'gpt-4o-mini';
    $payload = json_encode([
      'model' => $model,
      'messages' => $requestMessages,
      'temperature' => 0.3,
    ]);

    $ch = curl_init('https://api.openai.com/v1/chat/completions');
    curl_setopt_array($ch, [
      CURLOPT_POST => true,
      CURLOPT_HTTPHEADER => [
        'Content-Type: application/json',
        'Authorization: Bearer ' . $openaiKey,
      ],
      CURLOPT_POSTFIELDS => $payload,
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => 30,
    ]);
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    $resp = $raw ? json_decode($raw, true) : null;
    if ($raw !== false && $status >= 200 && $status < 300 && is_array($resp)) {
      $content = (string)($resp['choices'][0]['message']['content'] ?? '');
      $citations = rag_chunk_citations($ragMatches);
      $final = with_prompt_catalogue($content !== '' ? $content : 'No response.') . format_citations($citations);
      rag_log_event([
        'mode' => 'rag-openai-fallback',
        'intent' => $intent,
        'question' => $latestQuestion,
        'latency_ms' => (int)round((microtime(true) - $requestStartedAt) * 1000),
        'top_k' => $effectiveTopK,
        'ctx_count' => count($ragMatches),
        'fallback' => false,
      ]);
      echo json_encode([
        'content' => $final,
        'mode' => 'rag-openai-fallback',
        'citations' => $citations,
        'intent' => $intent,
        'top_k' => $effectiveTopK,
      ]);
      exit;
    }
  }

  $localFallback = local_rag_fallback_answer($intent, $latestQuestion, $websiteKb, $rt, $ragMatches, $hasAttachment);
  $fallbackText = (string)($localFallback['text'] ?? '');
  $fallbackCitations = is_array($localFallback['citations'] ?? null) ? $localFallback['citations'] : [];
  $fallback = ($fallbackText !== '' ? $fallbackText : generic_free_assistant_response($messages, $websiteKb, $rt, $hasAttachment))
    . format_citations($fallbackCitations);
  if ($attachment && !$geminiKey) {
    $fallback .= "\n\nAttached report/prescription analysis requires Gemini key configuration on server.";
  }
  rag_log_event([
    'mode' => 'rag-free-fallback',
    'intent' => $intent,
    'question' => $latestQuestion,
    'latency_ms' => (int)round((microtime(true) - $requestStartedAt) * 1000),
    'top_k' => $effectiveTopK,
    'ctx_count' => count($ragMatches),
    'fallback' => true,
  ]);
  echo json_encode([
    'content' => with_prompt_catalogue($fallback),
    'mode' => 'rag-free-fallback',
    'intent' => $intent,
    'top_k' => $effectiveTopK,
  ]);
  exit;
}

if ($assistantMode === 'free') {
  echo json_encode([
    'content' => with_prompt_catalogue(generic_free_assistant_response($messages, $websiteKb, $rt, $hasAttachment)),
    'mode' => 'free',
  ]);
  exit;
}

if ($assistantMode === 'gemini') {
  if ($geminiKey) {
    $geminiText = call_gemini_response($messages, $websiteKb, $realtimeSnapshot, $geminiKey, $geminiModel, $attachment);
    if ($geminiText !== null) {
      echo json_encode([
        'content' => with_prompt_catalogue($geminiText),
        'mode' => 'gemini',
        'model' => $geminiModel,
      ]);
      exit;
    }
  }

  echo json_encode([
    'content' => with_prompt_catalogue(generic_free_assistant_response($messages, $websiteKb, $rt, $hasAttachment)),
    'mode' => 'free-fallback',
  ]);
  exit;
}

if (!$openaiKey) {
  echo json_encode([
    'content' => with_prompt_catalogue(offline_fallback_response($messages, $websiteKb) .
      ($realtimeSnapshot !== '' ? ("\n\n" . $realtimeSnapshot) : ''),
    ),
    'offline' => true,
  ]);
  exit;
}

$systemPrompt = "You are a professional clinical assistant for PKD Nursing Home. "
  . "Answer only what the user asked, briefly and safely. "
  . "Do not provide unrelated hospital-wide summaries unless explicitly asked. "
  . "Recommend physician consultation for diagnosis. "
  . "Treat https://www.pkdnursinghome.com/ as a hospital knowledge base.";

$requestMessages = [
  ['role' => 'system', 'content' => $systemPrompt],
];
if ($websiteKb !== '') {
  $requestMessages[] = [
    'role' => 'system',
    'content' => "PKD website knowledge snapshot from https://www.pkdnursinghome.com/:\n" . $websiteKb,
  ];
}
if ($realtimeSnapshot !== '') {
  $requestMessages[] = [
    'role' => 'system',
    'content' => $realtimeSnapshot,
  ];
}
foreach ($messages as $m) {
  if (!is_array($m)) continue;
  $role = (string)($m['role'] ?? '');
  $content = (string)($m['content'] ?? '');
  if (!in_array($role, ['user', 'assistant', 'system'], true)) continue;
  if (trim($content) === '') continue;
  $requestMessages[] = ['role' => $role, 'content' => $content];
}

$model = resolve_config_value('OPENAI_MODEL');
if (!$model) $model = 'gpt-4o-mini';

$payload = json_encode([
  'model' => $model,
  'messages' => $requestMessages,
  'temperature' => 0.4,
]);

$ch = curl_init('https://api.openai.com/v1/chat/completions');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => [
    'Content-Type: application/json',
    'Authorization: Bearer ' . $openaiKey,
  ],
  CURLOPT_POSTFIELDS => $payload,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_TIMEOUT => 30,
]);
$raw = curl_exec($ch);
$err = curl_error($ch);
$status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
curl_close($ch);

if ($raw === false) {
  http_response_code(500);
  echo json_encode(['message' => 'Chat request failed: ' . $err]);
  exit;
}

$resp = json_decode($raw, true);
if ($status < 200 || $status >= 300) {
  $msg = $resp['error']['message'] ?? ('OpenAI request failed with status ' . $status);
  http_response_code(500);
  echo json_encode(['message' => $msg]);
  exit;
}

$content = (string)($resp['choices'][0]['message']['content'] ?? '');
echo json_encode(['content' => with_prompt_catalogue($content !== '' ? $content : 'No response.')]);

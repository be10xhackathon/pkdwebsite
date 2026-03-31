<?php
date_default_timezone_set('Asia/Kolkata');
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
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
    $clean = trim($v);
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
    'pregnancy','antenatal','child','baby','pediatric','infection','first aid','symptom','treatment','medicine'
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

function sql_grounded_answer(string $question, array $rt): ?array {
  $q = strtolower(trim($question));
  $today = (string)($rt['today'] ?? date('Y-m-d'));
  $citations = [];

  if (str_contains($q, 'opd')) {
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

function local_rag_fallback_answer(string $intent, string $question, string $websiteKb, array $rt, array $ragMatches): array {
  $q = strtolower(trim($question));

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

function generic_free_assistant_response(array $messages, string $websiteKb, array $rt): string {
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

function call_gemini_response(
  array $messages,
  string $websiteKb,
  string $realtimeSnapshot,
  string $geminiKey,
  string $geminiModel
): ?string {
  $systemInstruction = "You are a professional clinical assistant for PKD Nursing Home. "
    . "Answer concisely and specifically to the user's question. "
    . "Do not provide unrelated metrics or full summaries unless explicitly requested. "
    . "Keep response to a maximum of 3 short bullet points or 2 short sentences. "
    . "Use website and realtime DB context when relevant. "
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

  $payload = [
    "contents" => [
      [
        "role" => "user",
        "parts" => [
          ["text" => "SYSTEM INSTRUCTION:\n" . $systemInstruction],
          ["text" => $contextBlock !== '' ? $contextBlock : "No external context available."],
          ["text" => "Conversation:\n" . $conversation],
          ["text" => "Now answer only the latest user question. Do not include unrelated data."],
        ],
      ],
    ],
    "generationConfig" => [
      "temperature" => 0.3,
      "maxOutputTokens" => 800,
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
$diagFlag = (string)($body['diag'] ?? ($_GET['diag'] ?? ''));
if ($diagFlag === '1') {
  echo json_encode([
    'diag' => true,
    'post_keys' => array_keys($_POST ?? []),
    'has_raw' => isset($body['_raw']),
    'raw_len' => isset($body['_raw']) ? strlen((string)$body['_raw']) : 0,
    'fallback_question' => $fallbackQuestion,
    'messages_count' => is_array($messages) ? count($messages) : 0,
    'last_user_message' => last_user_message(is_array($messages) ? $messages : []),
  ]);
  exit;
}
$requestStartedAt = microtime(true);

$websiteKb = website_knowledge_snapshot();
$rt = realtime_hospital_data();
$realtimeSnapshot = (string)($rt['snapshot_text'] ?? '');
$assistantMode = strtolower((string)(resolve_config_value('CHAT_ASSISTANT_MODE', 'rag') ?? 'rag'));
$openaiKey = resolve_config_value('OPENAI_API_KEY');
$geminiKey = resolve_config_value('GEMINI_API_KEY')
  ?: resolve_config_value('GOOGLE_API_KEY')
  ?: resolve_config_value('GOOGLE_GENAI_API_KEY');
$geminiModelRaw = resolve_config_value('GEMINI_MODEL', 'gemini-2.5-flash') ?: 'gemini-2.5-flash';
$geminiModel = normalize_gemini_model($geminiModelRaw);
$latestQuestion = last_user_message($messages);
$intent = classify_intent($latestQuestion);
$baseTopK = (int)(resolve_config_value('RAG_TOP_K', '8') ?? '8');
$effectiveTopK = rag_autotune_top_k(max(4, $baseTopK));
$ragChunks = rag_base_chunks($websiteKb, $rt, $realtimeSnapshot);
$ragMatches = retrieve_rag_context($latestQuestion, $ragChunks, $effectiveTopK);
$ragContext = rag_context_text($ragMatches);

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
    $geminiText = call_gemini_response($messages, $ragContext, $realtimeSnapshot, $geminiKey, $geminiModel);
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

  $localFallback = local_rag_fallback_answer($intent, $latestQuestion, $websiteKb, $rt, $ragMatches);
  $fallbackText = (string)($localFallback['text'] ?? '');
  $fallbackCitations = is_array($localFallback['citations'] ?? null) ? $localFallback['citations'] : [];
  $fallback = ($fallbackText !== '' ? $fallbackText : generic_free_assistant_response($messages, $websiteKb, $rt))
    . format_citations($fallbackCitations);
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
    'content' => with_prompt_catalogue(generic_free_assistant_response($messages, $websiteKb, $rt)),
    'mode' => 'free',
  ]);
  exit;
}

if ($assistantMode === 'gemini') {
  if ($geminiKey) {
    $geminiText = call_gemini_response($messages, $websiteKb, $realtimeSnapshot, $geminiKey, $geminiModel);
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
    'content' => with_prompt_catalogue(generic_free_assistant_response($messages, $websiteKb, $rt)),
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

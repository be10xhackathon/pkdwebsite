<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";

const OTP_TARGET_EMAIL = "info@pkdnursinghome.com";
const DEFAULT_ADMIN_USERNAME = "admin";
const DEFAULT_ADMIN_PASSWORD = "pkd@123";
const DEFAULT_LOGIN_TYPE = "Admin";
const OTP_TTL_MINUTES = 10;

function read_json_body(): array {
  $raw = file_get_contents("php://input");
  if (!$raw) return [];
  $decoded = json_decode($raw, true);
  return is_array($decoded) ? $decoded : [];
}

function table_exists(PDO $pdo, string $table): bool {
  $stmt = $pdo->query("SHOW TABLES LIKE " . $pdo->quote($table));
  return $stmt->fetch() !== false;
}

function column_exists(PDO $pdo, string $table, string $column): bool {
  if (!table_exists($pdo, $table)) return false;
  $stmt = $pdo->query("SHOW COLUMNS FROM {$table} LIKE " . $pdo->quote($column));
  return $stmt->fetch() !== false;
}

function auth_key(): string {
  $fromEnv = getenv("PKD_AUTH_KEY");
  if (is_string($fromEnv) && trim($fromEnv) !== "") return $fromEnv;
  return "PKD_AUTH_LOCAL_KEY_2026_CHANGE_THIS";
}

function encrypt_password_text(string $plain): string {
  $key = hash("sha256", auth_key(), true);
  $iv = random_bytes(16);
  $cipher = openssl_encrypt($plain, "AES-256-CBC", $key, OPENSSL_RAW_DATA, $iv);
  if ($cipher === false) {
    throw new RuntimeException("Password encryption failed.");
  }
  return base64_encode($iv) . ":" . base64_encode($cipher);
}

function decrypt_password_text(string $encrypted): ?string {
  $parts = explode(":", $encrypted, 2);
  if (count($parts) !== 2) return null;
  $iv = base64_decode($parts[0], true);
  $cipher = base64_decode($parts[1], true);
  if ($iv === false || $cipher === false || strlen($iv) !== 16) return null;
  $key = hash("sha256", auth_key(), true);
  $plain = openssl_decrypt($cipher, "AES-256-CBC", $key, OPENSSL_RAW_DATA, $iv);
  return $plain === false ? null : $plain;
}

function verify_user_password(string $storedPassword, string $inputPassword): bool {
  // Preferred: AES encrypted "iv:cipher" format.
  $decrypted = decrypt_password_text($storedPassword);
  if ($decrypted !== null) {
    return hash_equals($decrypted, $inputPassword);
  }

  // Backward compatibility: bcrypt hashes.
  if (preg_match('/^\$2[aby]\$/', $storedPassword) === 1) {
    return password_verify($inputPassword, $storedPassword);
  }

  // Backward compatibility: legacy plaintext storage.
  return hash_equals($storedPassword, $inputPassword);
}

function migrate_password_if_legacy(PDO $pdo, int $userId, string $storedPassword, string $inputPassword): void {
  // If it already decrypts with current key, nothing to do.
  if (decrypt_password_text($storedPassword) !== null) return;

  // Migrate plaintext/bcrypt legacy formats to current AES format after successful login.
  $newEncrypted = encrypt_password_text($inputPassword);
  $stmt = $pdo->prepare("UPDATE login_users SET password = :password WHERE id = :id");
  $stmt->execute([
    ":password" => $newEncrypted,
    ":id" => $userId,
  ]);
}

function ensure_auth_schema(PDO $pdo): void {
  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS login_users (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      username VARCHAR(100) NOT NULL,
      password TEXT NOT NULL,
      login_type VARCHAR(50) NOT NULL DEFAULT 'Admin',
      initials VARCHAR(10) NULL,
      email VARCHAR(191) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_login_users_username (username)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  if (!column_exists($pdo, "login_users", "login_type")) {
    $pdo->exec("ALTER TABLE login_users ADD COLUMN login_type VARCHAR(50) NOT NULL DEFAULT 'Admin'");
  }
  if (!column_exists($pdo, "login_users", "email")) {
    $pdo->exec("ALTER TABLE login_users ADD COLUMN email VARCHAR(191) NULL");
  }
  if (!column_exists($pdo, "login_users", "initials")) {
    $pdo->exec("ALTER TABLE login_users ADD COLUMN initials VARCHAR(10) NULL");
  }

  $pdo->exec(
    "CREATE TABLE IF NOT EXISTS login_otps (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id INT UNSIGNED NOT NULL,
      otp_code VARCHAR(10) NOT NULL,
      expires_at DATETIME NOT NULL,
      used TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_login_otps_user_id (user_id),
      KEY idx_login_otps_used (used),
      CONSTRAINT fk_login_otps_user FOREIGN KEY (user_id) REFERENCES login_users(id) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
  );

  $stmt = $pdo->prepare(
    "INSERT INTO login_users (username, password, login_type, initials, email)
     VALUES (:username, :password, :login_type, :initials, :email)
     ON DUPLICATE KEY UPDATE username = username"
  );
  $stmt->execute([
    ":username" => DEFAULT_ADMIN_USERNAME,
    ":password" => encrypt_password_text(DEFAULT_ADMIN_PASSWORD),
    ":login_type" => DEFAULT_LOGIN_TYPE,
    ":initials" => "AD",
    ":email" => OTP_TARGET_EMAIL,
  ]);
  $pdo->prepare(
    "UPDATE login_users
     SET initials = COALESCE(NULLIF(initials, ''), :initials)
     WHERE username = :username"
  )->execute([
    ":initials" => "AD",
    ":username" => DEFAULT_ADMIN_USERNAME,
  ]);
}

function find_user(PDO $pdo, string $username): ?array {
  $stmt = $pdo->prepare(
    "SELECT id, username, password, login_type, initials, email
     FROM login_users
     WHERE username = :username
     LIMIT 1"
  );
  $stmt->execute([":username" => $username]);
  $row = $stmt->fetch(PDO::FETCH_ASSOC);
  return $row ?: null;
}

function send_otp_mail(string $username, string $otp): bool {
  $subject = "PKD Nursing Home - Password Reset OTP";
  $message =
    "Password reset requested for username: {$username}\n" .
    "OTP: {$otp}\n" .
    "This OTP expires in " . OTP_TTL_MINUTES . " minutes.\n" .
    "If you did not request this, ignore this email.\n";
  $headers =
    "From: no-reply@pkdnursinghome.com\r\n" .
    "Content-Type: text/plain; charset=UTF-8\r\n";
  return mail(OTP_TARGET_EMAIL, $subject, $message, $headers);
}

try {
  ensure_auth_schema($pdo);
  if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    http_response_code(405);
    echo json_encode(["message" => "Method not allowed"]);
    exit;
  }

  $body = read_json_body();
  $action = trim((string)($body["action"] ?? "login"));

  if ($action === "login") {
    $username = trim((string)($body["username"] ?? ""));
    $password = (string)($body["password"] ?? "");
    if ($username === "" || $password === "") {
      http_response_code(400);
      echo json_encode(["message" => "Username and password are required."]);
      exit;
    }

    $user = find_user($pdo, $username);
    if (!$user) {
      http_response_code(401);
      echo json_encode(["message" => "Invalid username or password."]);
      exit;
    }

    $storedPassword = (string)($user["password"] ?? "");
    if (!verify_user_password($storedPassword, $password)) {
      http_response_code(401);
      echo json_encode(["message" => "Invalid username or password."]);
      exit;
    }

    migrate_password_if_legacy($pdo, (int)$user["id"], $storedPassword, $password);

    echo json_encode([
      "ok" => true,
      "user" => [
        "id" => (int)$user["id"],
        "username" => (string)$user["username"],
        "login_type" => (string)($user["login_type"] ?? "Admin"),
        "initials" => (string)($user["initials"] ?? ""),
      ],
    ]);
    exit;
  }

  if ($action === "request_otp") {
    $username = trim((string)($body["username"] ?? ""));
    if ($username === "") {
      http_response_code(400);
      echo json_encode(["message" => "Username is required."]);
      exit;
    }

    $user = find_user($pdo, $username);
    if (!$user) {
      http_response_code(404);
      echo json_encode(["message" => "Username not found."]);
      exit;
    }

    $otp = str_pad((string)random_int(0, 999999), 6, "0", STR_PAD_LEFT);
    $expiresAt = date("Y-m-d H:i:s", time() + OTP_TTL_MINUTES * 60);

    $pdo->prepare("UPDATE login_otps SET used = 1 WHERE user_id = :user_id AND used = 0")
      ->execute([":user_id" => (int)$user["id"]]);
    $pdo->prepare(
      "INSERT INTO login_otps (user_id, otp_code, expires_at, used)
       VALUES (:user_id, :otp_code, :expires_at, 0)"
    )->execute([
      ":user_id" => (int)$user["id"],
      ":otp_code" => $otp,
      ":expires_at" => $expiresAt,
    ]);

    if (!send_otp_mail($username, $otp)) {
      http_response_code(500);
      echo json_encode(["message" => "Failed to send OTP email."]);
      exit;
    }

    echo json_encode([
      "ok" => true,
      "message" => "OTP sent to " . OTP_TARGET_EMAIL,
      "expires_in_minutes" => OTP_TTL_MINUTES,
    ]);
    exit;
  }

  if ($action === "reset_password") {
    $username = trim((string)($body["username"] ?? ""));
    $otp = trim((string)($body["otp"] ?? ""));
    $newPassword = (string)($body["new_password"] ?? "");
    if ($username === "" || $otp === "" || $newPassword === "") {
      http_response_code(400);
      echo json_encode(["message" => "Username, OTP and new password are required."]);
      exit;
    }
    if (strlen($newPassword) < 6) {
      http_response_code(400);
      echo json_encode(["message" => "New password must be at least 6 characters."]);
      exit;
    }

    $user = find_user($pdo, $username);
    if (!$user) {
      http_response_code(404);
      echo json_encode(["message" => "Username not found."]);
      exit;
    }

    $otpStmt = $pdo->prepare(
      "SELECT id
       FROM login_otps
       WHERE user_id = :user_id
         AND otp_code = :otp_code
         AND used = 0
         AND expires_at >= NOW()
       ORDER BY id DESC
       LIMIT 1"
    );
    $otpStmt->execute([
      ":user_id" => (int)$user["id"],
      ":otp_code" => $otp,
    ]);
    $otpRow = $otpStmt->fetch(PDO::FETCH_ASSOC);
    if (!$otpRow) {
      http_response_code(400);
      echo json_encode(["message" => "Invalid or expired OTP."]);
      exit;
    }

    $pdo->beginTransaction();
    try {
      $pdo->prepare("UPDATE login_users SET password = :password WHERE id = :id")
        ->execute([
          ":password" => encrypt_password_text($newPassword),
          ":id" => (int)$user["id"],
        ]);
      $pdo->prepare("UPDATE login_otps SET used = 1 WHERE id = :id")
        ->execute([":id" => (int)$otpRow["id"]]);
      $pdo->commit();
    } catch (Throwable $e) {
      if ($pdo->inTransaction()) $pdo->rollBack();
      throw $e;
    }

    echo json_encode(["ok" => true, "message" => "Password has been reset."]);
    exit;
  }

  http_response_code(400);
  echo json_encode(["message" => "Invalid action."]);
} catch (Throwable $e) {
  http_response_code(500);
  echo json_encode(["message" => $e->getMessage()]);
}

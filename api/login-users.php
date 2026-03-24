<?php
date_default_timezone_set('Asia/Kolkata');
header("Content-Type: application/json");
require __DIR__ . "/db.php";

const DEFAULT_ADMIN_USERNAME = "admin";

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
}

$method = $_SERVER["REQUEST_METHOD"];

try {
  ensure_auth_schema($pdo);

  if ($method === "GET") {
    $stmt = $pdo->query(
      "SELECT id, username, login_type, initials, email, created_at, updated_at
       FROM login_users
       ORDER BY id ASC"
    );
    echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
    exit;
  }

  if ($method === "POST") {
    $body = read_json_body();
    $username = trim((string)($body["username"] ?? ""));
    $loginType = trim((string)($body["login_type"] ?? "User"));
    $initials = trim((string)($body["initials"] ?? ""));
    $email = trim((string)($body["email"] ?? ""));
    $password = trim((string)($body["password"] ?? "pkd@123"));

    if ($username === "") {
      http_response_code(400);
      echo json_encode(["message" => "username is required"]);
      exit;
    }
    if ($password === "") {
      http_response_code(400);
      echo json_encode(["message" => "password is required"]);
      exit;
    }

    $stmt = $pdo->prepare(
      "INSERT INTO login_users (username, password, login_type, initials, email)
       VALUES (:username, :password, :login_type, :initials, :email)"
    );
    $stmt->execute([
      ":username" => $username,
      ":password" => encrypt_password_text($password),
      ":login_type" => $loginType === "" ? "User" : $loginType,
      ":initials" => $initials === "" ? null : $initials,
      ":email" => $email === "" ? null : $email,
    ]);
    echo json_encode(["ok" => true, "id" => (int)$pdo->lastInsertId()]);
    exit;
  }

  if ($method === "PUT") {
    $id = isset($_GET["id"]) ? (int)$_GET["id"] : 0;
    if ($id <= 0) {
      http_response_code(400);
      echo json_encode(["message" => "Missing or invalid id"]);
      exit;
    }
    $body = read_json_body();
    $setParts = [];
    $params = [":id" => $id];

    if (array_key_exists("username", $body)) {
      $setParts[] = "username = :username";
      $params[":username"] = trim((string)$body["username"]);
    }
    if (array_key_exists("login_type", $body)) {
      $setParts[] = "login_type = :login_type";
      $params[":login_type"] = trim((string)$body["login_type"]);
    }
    if (array_key_exists("initials", $body)) {
      $setParts[] = "initials = :initials";
      $initials = trim((string)$body["initials"]);
      $params[":initials"] = $initials === "" ? null : $initials;
    }
    if (array_key_exists("email", $body)) {
      $setParts[] = "email = :email";
      $email = trim((string)$body["email"]);
      $params[":email"] = $email === "" ? null : $email;
    }
    if (array_key_exists("password", $body)) {
      $password = trim((string)$body["password"]);
      if ($password !== "") {
        $setParts[] = "password = :password";
        $params[":password"] = encrypt_password_text($password);
      }
    }

    if (count($setParts) === 0) {
      http_response_code(400);
      echo json_encode(["message" => "No updatable fields provided"]);
      exit;
    }

    $stmt = $pdo->prepare(
      "UPDATE login_users
       SET " . implode(", ", $setParts) . "
       WHERE id = :id"
    );
    $stmt->execute($params);
    echo json_encode(["ok" => true, "id" => $id]);
    exit;
  }

  if ($method === "DELETE") {
    $id = isset($_GET["id"]) ? (int)$_GET["id"] : 0;
    if ($id <= 0) {
      http_response_code(400);
      echo json_encode(["message" => "Missing or invalid id"]);
      exit;
    }

    $find = $pdo->prepare("SELECT username FROM login_users WHERE id = :id LIMIT 1");
    $find->execute([":id" => $id]);
    $row = $find->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
      http_response_code(404);
      echo json_encode(["message" => "User not found"]);
      exit;
    }
    if (strcasecmp((string)$row["username"], DEFAULT_ADMIN_USERNAME) === 0) {
      http_response_code(400);
      echo json_encode(["message" => "Default admin user cannot be deleted"]);
      exit;
    }

    $del = $pdo->prepare("DELETE FROM login_users WHERE id = :id");
    $del->execute([":id" => $id]);
    echo json_encode(["ok" => true, "id" => $id]);
    exit;
  }

  http_response_code(405);
  echo json_encode(["message" => "Method not allowed"]);
} catch (Throwable $e) {
  http_response_code(500);
  echo json_encode(["message" => $e->getMessage()]);
}


<?php
declare(strict_types=1);

final class ApiError extends RuntimeException
{
    public int $status;

    public function __construct(string $message, int $status)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

$isHttps = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
session_name('motorly_session');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $isHttps,
    'httponly' => true,
    'samesite' => 'Strict',
]);
session_start();

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function respond(array $body, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}

function fail(string $message, int $status): void
{
    throw new ApiError($message, $status);
}

function database(): PDO
{
    static $connection = null;
    if ($connection instanceof PDO) {
        return $connection;
    }

    $settingsFile = __DIR__ . '/config.php';
    $settings = is_file($settingsFile) ? require $settingsFile : [];
    if (!is_array($settings)) {
        fail('The MySQL configuration is invalid. Check api/config.php and the setup instructions in README.md.', 503);
    }

    $host = $settings['host'] ?? getenv('DB_HOST');
    $name = $settings['name'] ?? getenv('DB_NAME');
    $user = $settings['user'] ?? getenv('DB_USER');
    $password = $settings['password'] ?? getenv('DB_PASSWORD');
    foreach ([$host, $name, $user, $password] as $value) {
        if (!is_string($value) || trim($value) === '') {
            fail('MySQL is not configured. Create api/config.php from api/config.example.php or set the DB_* environment variables, then follow README.md.', 503);
        }
    }

    $dsn = sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $host, $name);
    try {
        $connection = new PDO($dsn, $user, $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $error) {
        error_log('Motorly could not connect to MySQL (SQLSTATE ' . $error->getCode() . ').');
        fail('Motorly cannot connect to MySQL. Start MySQL and check the settings in api/config.php or the DB_* environment variables.', 503);
    }
    return $connection;
}

function jsonBody(): array
{
    $body = json_decode((string) file_get_contents('php://input'), true);
    if (!is_array($body)) {
        fail('Request body must be valid JSON.', 400);
    }
    return $body;
}

function requireCsrf(): void
{
    $expected = $_SESSION['csrf_token'] ?? '';
    $provided = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($expected) || $expected === '' || !is_string($provided) || !hash_equals($expected, $provided)) {
        fail('Your session has expired. Refresh the page and try again.', 403);
    }
}

function requireUserId(): int
{
    $userId = $_SESSION['user_id'] ?? null;
    if (!is_int($userId) && !ctype_digit((string) $userId)) {
        fail('Please sign in to continue.', 401);
    }
    return (int) $userId;
}

function userSummary(PDO $db, int $userId): array
{
    $statement = $db->prepare('SELECT id, name, email, phone, address, gender FROM users WHERE id = ?');
    $statement->execute([$userId]);
    $user = $statement->fetch();
    if (!$user) {
        unset($_SESSION['user_id']);
        fail('Please sign in to continue.', 401);
    }
    return [
        'id' => (int) $user['id'],
        'name' => $user['name'],
        'email' => $user['email'],
        'phone' => $user['phone'],
        'address' => $user['address'],
        'gender' => $user['gender'],
    ];
}

function cleanString(mixed $value, string $field, int $maxLength, bool $required = false): string
{
    if (!is_string($value) && !is_numeric($value)) {
        fail($field . ' must be text.', 422);
    }
    $text = trim((string) $value);
    $length = function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : strlen($text);
    if (($required && $text === '') || $length > $maxLength) {
        fail($field . ' is required and must be no more than ' . $maxLength . ' characters.', 422);
    }
    return $text;
}

function safeId(mixed $value, string $field): string
{
    $id = cleanString($value, $field, 64, true);
    if (!preg_match('/^[A-Za-z0-9_-]+$/D', $id)) {
        fail($field . ' has an invalid format.', 422);
    }
    return $id;
}

function nonNegativeInteger(mixed $value, string $field, int $maximum = 4294967295): int
{
    if ((!is_int($value) && !(is_string($value) && ctype_digit($value))) || (float) $value > $maximum) {
        fail($field . ' must be a non-negative whole number.', 422);
    }
    return (int) $value;
}

function reminderTimeColumnAvailable(PDO $db): bool
{
    try {
        $db->query('SELECT due_time FROM reminders LIMIT 0');
        return true;
    } catch (PDOException $error) {
        if ($error->getCode() === '42S22' && strpos($error->getMessage(), 'due_time') !== false) {
            return false;
        }
        throw $error;
    }
}

function validDate(mixed $value, string $field, bool $nullable = false): ?string
{
    if ($nullable && ($value === null || $value === '')) {
        return null;
    }
    if (!is_string($value)) {
        fail($field . ' must be a valid date.', 422);
    }
    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    $errors = DateTimeImmutable::getLastErrors();
    if (!$date || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0)) || $date->format('Y-m-d') !== $value) {
        fail($field . ' must be a valid date.', 422);
    }
    return $value;
}

function replaceGarage(PDO $db, int $userId, array $body): void
{
    $hasReminderTime = reminderTimeColumnAvailable($db);
    foreach (['vehicles', 'records', 'reminders'] as $key) {
        if (!isset($body[$key]) || !is_array($body[$key]) || !array_is_list($body[$key])) {
            fail('Garage data is incomplete or invalid.', 422);
        }
    }

    $vehicles = [];
    foreach ($body['vehicles'] as $item) {
        if (!is_array($item)) {
            fail('Vehicle data is invalid.', 422);
        }
        $id = safeId($item['id'] ?? null, 'Vehicle ID');
        if (isset($vehicles[$id])) {
            fail('Vehicle IDs must be unique.', 422);
        }
        $year = nonNegativeInteger($item['year'] ?? null, 'Year', 2099);
        if ($year < 1900) {
            fail('Year must be between 1900 and 2099.', 422);
        }
        $vehicles[$id] = [
            'id' => $id,
            'make' => cleanString($item['make'] ?? null, 'Make', 80, true),
            'model' => cleanString($item['model'] ?? null, 'Model', 80, true),
            'year' => $year,
            'plate' => cleanString($item['plate'] ?? null, 'Registration number', 24, true),
            'odometer' => nonNegativeInteger($item['odometer'] ?? null, 'Odometer'),
            'color' => cleanString($item['color'] ?? '', 'Colour', 60),
            'trim' => cleanString($item['trim'] ?? '', 'Trim', 100),
            'engine' => cleanString($item['engine'] ?? '', 'Engine', 100),
            'transmission' => cleanString($item['transmission'] ?? '', 'Transmission', 80),
            'fuelType' => cleanString($item['fuelType'] ?? '', 'Fuel type', 60),
            'drivetrain' => cleanString($item['drivetrain'] ?? '', 'Drivetrain', 60),
        ];
    }

    $records = [];
    foreach ($body['records'] as $item) {
        if (!is_array($item)) {
            fail('Service record data is invalid.', 422);
        }
        $id = safeId($item['id'] ?? null, 'Record ID');
        if (isset($records[$id])) {
            fail('Record IDs must be unique.', 422);
        }
        $vehicleId = safeId($item['vehicleId'] ?? null, 'Vehicle ID');
        if (!isset($vehicles[$vehicleId])) {
            fail('Each service record must belong to one of your vehicles.', 422);
        }
        $type = $item['type'] ?? null;
        if (!in_array($type, ['Maintenance', 'Repair'], true)) {
            fail('Record type is invalid.', 422);
        }
        $cost = $item['cost'] ?? null;
        if (!is_numeric($cost) || !is_finite((float) $cost) || (float) $cost < 0 || (float) $cost > 99999999.99) {
            fail('Cost must be a non-negative amount.', 422);
        }
        $records[$id] = [
            'id' => $id,
            'vehicleId' => $vehicleId,
            'type' => $type,
            'category' => cleanString($item['category'] ?? null, 'Service or repair name', 120, true),
            'date' => validDate($item['date'] ?? null, 'Service date'),
            'odometer' => nonNegativeInteger($item['odometer'] ?? null, 'Odometer'),
            'cost' => number_format((float) $cost, 2, '.', ''),
            'description' => cleanString($item['description'] ?? '', 'Notes', 10000),
            'workshop' => cleanString($item['workshop'] ?? '', 'Workshop', 120),
        ];
    }

    $reminders = [];
    foreach ($body['reminders'] as $item) {
        if (!is_array($item)) {
            fail('Reminder data is invalid.', 422);
        }
        $id = safeId($item['id'] ?? null, 'Reminder ID');
        if (isset($reminders[$id])) {
            fail('Reminder IDs must be unique.', 422);
        }
        $vehicleId = safeId($item['vehicleId'] ?? null, 'Vehicle ID');
        if (!isset($vehicles[$vehicleId])) {
            fail('Each reminder must belong to one of your vehicles.', 422);
        }
        $dueDate = validDate($item['dueDate'] ?? null, 'Due date', true);
        $dueTime = $item['dueTime'] ?? null;
        if ($dueTime === '') {
            $dueTime = null;
        }
        if ($dueTime !== null) {
            if (!is_string($dueTime) || !preg_match('/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/D', $dueTime)) {
                fail('Alert time must be a valid Malaysia time in HH:MM format.', 422);
            }
            if ($dueDate === null) {
                fail('An alert time requires a due date.', 422);
            }
        }
        $targetMileage = ($item['targetMileage'] ?? null) === null || ($item['targetMileage'] ?? '') === ''
            ? null
            : nonNegativeInteger($item['targetMileage'], 'Target mileage');
        if ($dueDate === null && $targetMileage === null) {
            fail('Each reminder needs a due date or a target mileage.', 422);
        }
        $reminders[$id] = [
            'id' => $id,
            'vehicleId' => $vehicleId,
            'title' => cleanString($item['title'] ?? null, 'Reminder name', 120, true),
            'dueDate' => $dueDate,
            'dueTime' => $dueTime,
            'targetMileage' => $targetMileage,
            'note' => cleanString($item['note'] ?? '', 'Reminder note', 500),
        ];
    }

    $db->beginTransaction();
    try {
        $db->prepare('DELETE FROM reminders WHERE user_id = ?')->execute([$userId]);
        $db->prepare('DELETE FROM service_records WHERE user_id = ?')->execute([$userId]);
        $db->prepare('DELETE FROM vehicles WHERE user_id = ?')->execute([$userId]);

        $vehicleInsert = $db->prepare('INSERT INTO vehicles (id, user_id, make, model, vehicle_year, plate, odometer, color, vehicle_trim, engine, transmission, fuel_type, drivetrain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        foreach ($vehicles as $vehicle) {
            $vehicleInsert->execute([$vehicle['id'], $userId, $vehicle['make'], $vehicle['model'], $vehicle['year'], $vehicle['plate'], $vehicle['odometer'], $vehicle['color'], $vehicle['trim'], $vehicle['engine'], $vehicle['transmission'], $vehicle['fuelType'], $vehicle['drivetrain']]);
        }

        $recordInsert = $db->prepare('INSERT INTO service_records (id, user_id, vehicle_id, record_type, category, service_date, odometer, cost, description, workshop) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        foreach ($records as $record) {
            $recordInsert->execute([$record['id'], $userId, $record['vehicleId'], $record['type'], $record['category'], $record['date'], $record['odometer'], $record['cost'], $record['description'], $record['workshop']]);
        }

        $reminderInsert = $db->prepare($hasReminderTime
            ? 'INSERT INTO reminders (id, user_id, vehicle_id, title, due_date, due_time, target_mileage, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            : 'INSERT INTO reminders (id, user_id, vehicle_id, title, due_date, target_mileage, note) VALUES (?, ?, ?, ?, ?, ?, ?)');
        foreach ($reminders as $reminder) {
            $values = [$reminder['id'], $userId, $reminder['vehicleId'], $reminder['title'], $reminder['dueDate']];
            if ($hasReminderTime) {
                $values[] = $reminder['dueTime'] === null ? null : $reminder['dueTime'] . ':00';
            }
            $values[] = $reminder['targetMileage'];
            $values[] = $reminder['note'];
            $reminderInsert->execute($values);
        }
        $db->commit();
    } catch (Throwable $error) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $error;
    }
}

function readGarage(PDO $db, int $userId): array
{
    $vehicles = $db->prepare('SELECT id, make, model, vehicle_year AS year, plate, odometer, color, vehicle_trim AS trim, engine, transmission, fuel_type AS fuelType, drivetrain FROM vehicles WHERE user_id = ? ORDER BY make, model');
    $vehicles->execute([$userId]);
    $records = $db->prepare('SELECT id, vehicle_id AS vehicleId, record_type AS type, category, service_date AS date, odometer, cost, description, workshop FROM service_records WHERE user_id = ? ORDER BY service_date DESC');
    $records->execute([$userId]);
    $hasReminderTime = reminderTimeColumnAvailable($db);
    $reminders = $db->prepare($hasReminderTime
        ? 'SELECT id, vehicle_id AS vehicleId, title, due_date AS dueDate, due_time AS dueTime, target_mileage AS targetMileage, note FROM reminders WHERE user_id = ? ORDER BY due_date, due_time'
        : 'SELECT id, vehicle_id AS vehicleId, title, due_date AS dueDate, NULL AS dueTime, target_mileage AS targetMileage, note FROM reminders WHERE user_id = ? ORDER BY due_date');
    $reminders->execute([$userId]);

    return [
        'vehicles' => array_map(static function (array $row): array {
            $row['year'] = (int) $row['year'];
            $row['odometer'] = (int) $row['odometer'];
            return $row;
        }, $vehicles->fetchAll()),
        'records' => array_map(static function (array $row): array {
            $row['odometer'] = (int) $row['odometer'];
            $row['cost'] = (float) $row['cost'];
            return $row;
        }, $records->fetchAll()),
        'reminders' => array_map(static function (array $row): array {
            $row['dueTime'] = $row['dueTime'] === null ? null : substr((string) $row['dueTime'], 0, 5);
            $row['targetMileage'] = $row['targetMileage'] === null ? null : (int) $row['targetMileage'];
            return $row;
        }, $reminders->fetchAll()),
    ];
}

function readJsonCatalog(string $filename): array
{
    $path = dirname(__DIR__) . DIRECTORY_SEPARATOR . $filename;
    $contents = file_get_contents($path);
    if ($contents === false) {
        fail('The booking catalog is unavailable. Check that ' . $filename . ' is installed.', 503);
    }
    try {
        $catalog = json_decode($contents, true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        fail('The booking catalog is invalid. Check ' . $filename . '.', 503);
    }
    if (!is_array($catalog)) {
        fail('The booking catalog is invalid. Check ' . $filename . '.', 503);
    }
    return $catalog;
}

function bookingPriceClass(string $brand, string $model): string
{
    $make = strtolower($brand);
    $modelName = strtolower($model);
    $premiumMakes = ['acura', 'audi', 'bmw', 'infiniti', 'jaguar', 'land rover', 'lexus', 'mercedes-benz', 'mini', 'porsche', 'volvo'];
    if (in_array($make, $premiumMakes, true)) {
        return 'premium';
    }
    if (preg_match('/\b(suv|mpv|cr-v|hr-v|cx-\d|x\d{1,2}|corolla cross|yaris cross|fortuner|hilux|ranger|alphard|vellfire|innova|sorento|santa fe|tucson|x-trail|terios|avanza|rush|br-v|wr-v|ativa|raize|haval|tank|omoda|tiggo|jaecoo|sealion|atto 3|aruz|alza|exora|outlander|pajero|everest|territory)\b/i', $modelName)) {
        return 'suv';
    }
    if (preg_match('/\b(civic|accord|corolla|camry|altis|inspire|teana|preve|inspira|waja|s70|saga|persona|city|vios|mazda[356]|3 series|5 series|e-class|c-class)\b/i', $modelName)) {
        return 'standard';
    }
    return 'compact';
}

function modelYearBounds(array $vehicleCatalog, string $brand, string $model): array
{
    $range = $vehicleCatalog['modelYearRanges'][$brand][$model] ?? null;
    if (!is_array($range) || count($range) !== 2 || !is_int($range[0])) {
        fail('The vehicle year range is missing or invalid in vehicle-catalog.json.', 503);
    }
    if ($range[1] !== null && !is_int($range[1])) {
        fail('The vehicle year range is missing or invalid in vehicle-catalog.json.', 503);
    }

    $timezone = new DateTimeZone('Asia/Kuala_Lumpur');
    $now = new DateTimeImmutable('now', $timezone);
    $currentYear = (int) $now->format('Y');
    $firstYear = $range[0];
    $lastYear = $range[1] === null ? $currentYear : min($range[1], $currentYear);
    if ($firstYear < 1950 || $firstYear > $lastYear) {
        fail('The vehicle year range is invalid in vehicle-catalog.json.', 503);
    }

    return ['firstYear' => $firstYear, 'lastYear' => $lastYear];
}

function validateBooking(int $userId, array $body): array
{
    $vehicleCatalog = readJsonCatalog('vehicle-catalog.json');
    $serviceCatalog = readJsonCatalog('service-catalog.json');
    $brand = cleanString($body['brand'] ?? null, 'Vehicle brand', 80, true);
    $model = cleanString($body['model'] ?? null, 'Vehicle model', 80, true);
    $brandEntry = null;
    foreach ($vehicleCatalog['brands'] ?? [] as $entry) {
        if (is_array($entry) && ($entry['name'] ?? null) === $brand) {
            $brandEntry = $entry;
            break;
        }
    }
    if (!$brandEntry || !in_array($model, $brandEntry['models'] ?? [], true)) {
        fail('Choose a vehicle brand and model from the Motorly catalog.', 422);
    }
    $yearBounds = modelYearBounds($vehicleCatalog, $brand, $model);
    $plate = cleanString($body['plate'] ?? null, 'Car number plate', 24, true);

    $serviceId = cleanString($body['serviceId'] ?? null, 'Service', 64, true);
    $service = null;
    foreach ($serviceCatalog['services'] ?? [] as $entry) {
        if (is_array($entry) && ($entry['id'] ?? null) === $serviceId) {
            $service = $entry;
            break;
        }
    }
    if (!$service) {
        fail('Choose a service from the Motorly catalog.', 422);
    }

    $priceClass = bookingPriceClass($brand, $model);
    $estimate = $service['prices'][$priceClass] ?? null;
    if (!is_numeric($estimate) || (float) $estimate <= 0) {
        fail('A price estimate is not available for this vehicle and service.', 503);
    }

    $year = nonNegativeInteger($body['year'] ?? null, 'Vehicle year', $yearBounds['lastYear']);
    if ($year < $yearBounds['firstYear'] || $year > $yearBounds['lastYear']) {
        fail('Choose a vehicle year between ' . $yearBounds['firstYear'] . ' and ' . $yearBounds['lastYear'] . ' for this model.', 422);
    }
    $requestedDate = validDate($body['requestedDate'] ?? null, 'Preferred date');
    $timezone = new DateTimeZone('Asia/Kuala_Lumpur');
    $today = new DateTimeImmutable('today', $timezone);
    if (!$requestedDate || new DateTimeImmutable($requestedDate, $timezone) < $today) {
        fail('Choose today or a future date for your service request.', 422);
    }
    $requestedTime = cleanString($body['requestedTime'] ?? null, 'Preferred time', 5, true);
    if (!preg_match('/^(?:(?:0[89]|1[0-8]):(?:00|15|30|45)|19:(?:00|15|30))$/D', $requestedTime)) {
        fail('Choose a preferred time from 8:00 AM to 7:30 PM in 15-minute steps.', 422);
    }
    if ($requestedDate === $today->format('Y-m-d')) {
        $now = new DateTimeImmutable('now', $timezone);
        if ($requestedTime <= $now->format('H:i')) {
            fail('Choose a preferred time later than now in Malaysia time.', 422);
        }
    }
    $customerName = cleanString($body['customerName'] ?? null, 'Name', 100, true);
    $customerPhone = cleanString($body['customerPhone'] ?? null, 'Phone number', 40, true);
    $notes = cleanString($body['notes'] ?? '', 'Notes', 2000);

    return [
        'userId' => $userId,
        'brand' => $brand,
        'model' => $model,
        'plate' => $plate,
        'year' => $year,
        'serviceId' => $serviceId,
        'serviceName' => cleanString($service['name'] ?? null, 'Service name', 120, true),
        'estimateCost' => number_format((float) $estimate, 2, '.', ''),
        'requestedDate' => $requestedDate,
        'requestedTime' => $requestedTime,
        'customerName' => $customerName,
        'customerPhone' => $customerPhone,
        'notes' => $notes,
    ];
}

function bookingFromRow(array $row): array
{
    return [
        'id' => (int) $row['id'],
        'brand' => $row['brand'],
        'model' => $row['model'],
        'plate' => $row['plate'],
        'year' => (int) $row['vehicle_year'],
        'serviceId' => $row['service_id'],
        'serviceName' => $row['service_name'],
        'estimateCost' => (float) $row['estimate_cost'],
        'requestedDate' => $row['requested_date'],
        'requestedTime' => substr((string) $row['requested_time'], 0, 5),
        'customerName' => $row['customer_name'],
        'customerPhone' => $row['customer_phone'],
        'notes' => $row['notes'],
        'status' => $row['status'],
        'createdAt' => $row['created_at'],
    ];
}

function readBookings(PDO $db, int $userId): array
{
    $statement = $db->prepare('SELECT id, brand, model, plate, vehicle_year, service_id, service_name, estimate_cost, requested_date, requested_time, customer_name, customer_phone, notes, status, created_at FROM service_bookings WHERE user_id = ? ORDER BY created_at DESC, id DESC');
    $statement->execute([$userId]);
    return array_map('bookingFromRow', $statement->fetchAll());
}

try {
    $action = $_GET['action'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET' && $action === 'csrf') {
        if (!isset($_SESSION['csrf_token'])) {
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        }
        respond(['csrfToken' => $_SESSION['csrf_token']]);
    }

    if ($method === 'GET' && $action === 'me') {
        if (!isset($_SESSION['user_id'])) {
            respond(['user' => null]);
        }
        $db = database();
        respond(['user' => userSummary($db, (int) $_SESSION['user_id'])]);
    }

    if ($method === 'POST' && in_array($action, ['register', 'login'], true)) {
        requireCsrf();
        $body = jsonBody();
        $email = strtolower(cleanString($body['email'] ?? null, 'Email', 254, true));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            fail('Enter a valid email address.', 422);
        }
        $password = $body['password'] ?? null;
        if (!is_string($password)) {
            fail('Enter your password.', 422);
        }
        $db = database();

        if ($action === 'register') {
            $name = cleanString($body['name'] ?? null, 'Name', 100, true);
            if (strlen($password) < 10 || strlen($password) > 72) {
                fail('Choose a password between 10 and 72 characters.', 422);
            }
            $statement = $db->prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)');
            try {
                $statement->execute([$name, $email, password_hash($password, PASSWORD_DEFAULT)]);
            } catch (PDOException $error) {
                if ($error->getCode() === '23000') {
                    fail('An account with that email already exists. Try signing in instead.', 409);
                }
                throw $error;
            }
            $userId = (int) $db->lastInsertId();
        } else {
            $statement = $db->prepare('SELECT id, password_hash FROM users WHERE email = ?');
            $statement->execute([$email]);
            $account = $statement->fetch();
            if (!$account || !password_verify($password, $account['password_hash'])) {
                fail('Email or password is incorrect.', 401);
            }
            $userId = (int) $account['id'];
        }

        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        respond(['user' => userSummary($db, $userId), 'csrfToken' => $_SESSION['csrf_token']]);
    }

    if ($method === 'POST' && $action === 'logout') {
        requireCsrf();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $parameters = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $parameters['path'],
                'domain' => $parameters['domain'],
                'secure' => $parameters['secure'],
                'httponly' => $parameters['httponly'],
                'samesite' => 'Strict',
            ]);
        }
        session_destroy();
        respond(['ok' => true]);
    }

    if ($method === 'PUT' && $action === 'profile') {
        requireCsrf();
        $db = database();
        $userId = requireUserId();
        $body = jsonBody();
        $name = cleanString($body['name'] ?? null, 'Name', 100, true);
        $phone = cleanString($body['phone'] ?? '', 'Phone number', 40);
        $address = cleanString($body['address'] ?? '', 'Home address', 255);
        $gender = cleanString($body['gender'] ?? '', 'Gender', 16);
        if (!in_array($gender, ['', 'male', 'female'], true)) {
            fail('Choose male or female, or leave gender unspecified.', 422);
        }
        $statement = $db->prepare('UPDATE users SET name = ?, phone = ?, address = ?, gender = ? WHERE id = ?');
        $statement->execute([$name, $phone, $address, $gender, $userId]);
        respond(['user' => userSummary($db, $userId)]);
    }

    if ($method === 'GET' && $action === 'bookings') {
        $db = database();
        $userId = requireUserId();
        respond(['bookings' => readBookings($db, $userId)]);
    }

    if ($method === 'POST' && $action === 'bookings-confirm-elapsed') {
        requireCsrf();
        $db = database();
        $userId = requireUserId();
        $now = new DateTimeImmutable('now', new DateTimeZone('Asia/Kuala_Lumpur'));
        $today = $now->format('Y-m-d');
        $time = $now->format('H:i:s');
        $statement = $db->prepare("UPDATE service_bookings SET status = 'confirmed' WHERE user_id = ? AND status = 'pending' AND (requested_date < ? OR (requested_date = ? AND requested_time <= ?))");
        $statement->execute([$userId, $today, $today, $time]);
        respond(['confirmedCount' => $statement->rowCount()]);
    }

    if ($method === 'POST' && $action === 'bookings') {
        requireCsrf();
        $db = database();
        $userId = requireUserId();
        $booking = validateBooking($userId, jsonBody());
        $statement = $db->prepare('INSERT INTO service_bookings (user_id, brand, model, plate, vehicle_year, service_id, service_name, estimate_cost, requested_date, requested_time, customer_name, customer_phone, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $statement->execute([
            $booking['userId'], $booking['brand'], $booking['model'], $booking['plate'], $booking['year'], $booking['serviceId'],
            $booking['serviceName'], $booking['estimateCost'], $booking['requestedDate'], $booking['requestedTime'],
            $booking['customerName'], $booking['customerPhone'], $booking['notes'],
        ]);
        $bookingId = (int) $db->lastInsertId();
        $saved = $db->prepare('SELECT id, brand, model, plate, vehicle_year, service_id, service_name, estimate_cost, requested_date, requested_time, customer_name, customer_phone, notes, status, created_at FROM service_bookings WHERE user_id = ? AND id = ?');
        $saved->execute([$userId, $bookingId]);
        $row = $saved->fetch();
        if (!$row) {
            fail('The booking request was saved but could not be loaded. Refresh My bookings.', 500);
        }
        respond(['booking' => bookingFromRow($row)], 201);
    }

    if ($method === 'POST' && $action === 'booking-cancel') {
        requireCsrf();
        $db = database();
        $userId = requireUserId();
        $body = jsonBody();
        $bookingId = nonNegativeInteger($body['id'] ?? null, 'Booking ID', PHP_INT_MAX);
        if ($bookingId < 1) {
            fail('Booking ID is invalid.', 422);
        }
        $statement = $db->prepare("UPDATE service_bookings SET status = 'cancelled' WHERE user_id = ? AND id = ? AND status = 'pending'");
        $statement->execute([$userId, $bookingId]);
        if ($statement->rowCount() !== 1) {
            fail('Only your pending booking requests can be cancelled.', 409);
        }
        respond(['ok' => true]);
    }

    if ($method === 'GET' && $action === 'reviews') {
        $db = database();
        $userId = requireUserId();
        $statement = $db->query('SELECT id, rating, review_text, created_at, updated_at FROM reviews ORDER BY updated_at DESC, id DESC');
        $publicReviews = array_map(static function (array $review): array {
            return [
                'id' => (int) $review['id'],
                'rating' => (int) $review['rating'],
                'review_text' => $review['review_text'],
                'created_at' => $review['created_at'],
                'updated_at' => $review['updated_at'],
            ];
        }, $statement->fetchAll());
        $mine = $db->prepare('SELECT id, rating, review_text, created_at, updated_at FROM reviews WHERE user_id = ?');
        $mine->execute([$userId]);
        $myReview = $mine->fetch();
        if ($myReview) {
            $myReview['id'] = (int) $myReview['id'];
            $myReview['rating'] = (int) $myReview['rating'];
        } else {
            $myReview = null;
        }
        respond(['reviews' => $publicReviews, 'myReview' => $myReview]);
    }

    if ($method === 'POST' && $action === 'review') {
        requireCsrf();
        $body = jsonBody();
        $rating = nonNegativeInteger($body['rating'] ?? null, 'Rating', 5);
        if ($rating < 1) {
            fail('Choose a rating from 1 to 5 stars.', 422);
        }
        $reviewText = cleanString($body['reviewText'] ?? null, 'Review', 1000, true);
        $reviewLength = function_exists('mb_strlen') ? mb_strlen($reviewText, 'UTF-8') : strlen($reviewText);
        if ($reviewLength < 10) {
            fail('Write a review with at least 10 characters.', 422);
        }
        $db = database();
        $userId = requireUserId();
        $save = $db->prepare('INSERT INTO reviews (user_id, rating, review_text) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE rating = VALUES(rating), review_text = VALUES(review_text), updated_at = CURRENT_TIMESTAMP');
        $save->execute([$userId, $rating, $reviewText]);
        $statement = $db->prepare('SELECT id, rating, review_text, created_at, updated_at FROM reviews WHERE user_id = ?');
        $statement->execute([$userId]);
        $review = $statement->fetch();
        if (!$review) {
            fail('Your review was saved but could not be loaded. Refresh the Home page.', 500);
        }
        $review['id'] = (int) $review['id'];
        $review['rating'] = (int) $review['rating'];
        respond(['review' => $review], 201);
    }

    if ($method === 'GET' && $action === 'state') {
        $db = database();
        $userId = requireUserId();
        respond(readGarage($db, $userId));
    }

    if ($method === 'PUT' && $action === 'state') {
        requireCsrf();
        $db = database();
        $userId = requireUserId();
        replaceGarage($db, $userId, jsonBody());
        respond(['ok' => true]);
    }

    fail('Not found.', 404);
} catch (ApiError $error) {
    respond(['error' => $error->getMessage()], $error->status);
} catch (PDOException $error) {
    if ($error->getCode() === '42S22' && strpos($error->getMessage(), 'plate') !== false) {
        error_log('Motorly booking plate migration is missing.');
        respond(['error' => 'The booking database needs the car-plate update. Run database.migrate-booking-plate.sql once with a database administrator account, then refresh Motorly.'], 503);
    }
    if ($error->getCode() === '42S02' && strpos($error->getMessage(), 'service_bookings') !== false) {
        error_log('Motorly booking database migration is missing.');
        respond(['error' => 'The booking database is not installed yet. Run database.migrate-bookings.sql once with a database administrator account, then refresh Motorly.'], 503);
    }
    if ($error->getCode() === '42S02' && stripos($error->getMessage(), 'reviews') !== false) {
        error_log('Motorly review database migration is missing.');
        respond(['error' => 'Review storage is not installed yet. Run database.migrate-reviews.sql once with a database administrator account, then refresh Motorly.'], 503);
    }
    if ($error->getCode() === '42S22' && strpos($error->getMessage(), 'due_time') !== false) {
        error_log('Motorly timed-reminder database migration is missing.');
        respond(['error' => 'The database needs the timed-reminder update. In phpMyAdmin, select the motorly database, open SQL, and run: ALTER TABLE reminders ADD COLUMN due_time TIME NULL AFTER due_date;'], 503);
    }
    error_log((string) $error);
    respond(['error' => 'Motorly could not complete that request. Check the server and database settings, then try again.'], 500);
} catch (Throwable $error) {
    error_log((string) $error);
    respond(['error' => 'Motorly could not complete that request. Check the server and database settings, then try again.'], 500);
}

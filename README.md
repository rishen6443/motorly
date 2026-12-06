# Motorly

Motorly is a Malaysia-focused car-service booking request website built with PHP and MySQL. Customers choose a preferred date and 15-minute time slot, select a vehicle brand and model, enter its number plate, choose a service or part, and view a planning estimate in MYR. Requests stay pending until their scheduled time, then Motorly automatically marks them confirmed and moves them to Booking history while the app is open or the next time the customer signs in. This time-based status is not a live workshop confirmation. Passwords are stored as PHP `password_hash()` hashes; the browser never stores them.

## Local setup

Requirements: PHP 8.1+ with PDO MySQL enabled, MySQL 8+ or MariaDB 10.4+, and a modern browser.

The catalog lists popular Malaysian and international makes, with Perodua and Proton first. The vehicle-year selector uses approximate model-year ranges; where Malaysia-specific launch or last-sale records are unavailable, imported models may use broader production dates. Parallel imports and model-year conventions can differ, so confirm the actual year from the vehicle documents. Preferred slots run from 8:00 AM to 7:30 PM Malaysia time, every 15 minutes. Estimates are predefined planning amounts, not live workshop prices or guaranteed quotes. **My bookings** adds together estimates for upcoming bookings; this is not a record of payment. When a requested time arrives, its booking moves to **Booking history** and is marked confirmed based on the scheduled time only. Motorly currently does not have a workshop partner network, live availability, payment processing, or automatic workshop notifications.

1. Start MySQL and import `database.sql` using MySQL Workbench or the MySQL command-line client. The script creates the `motorly` database and tables.
2. Create a dedicated MySQL account with access only to this database. Run this in MySQL Workbench after replacing the example password:

   ```sql
   CREATE USER 'motorly_app'@'127.0.0.1' IDENTIFIED BY 'replace-with-a-strong-password';
   GRANT SELECT, INSERT, UPDATE, DELETE ON motorly.* TO 'motorly_app'@'127.0.0.1';
   ```

3. For local development, set the database connection details for the PHP process. Use the same password as above:

   ```powershell
   $env:DB_HOST = "127.0.0.1"
   $env:DB_NAME = "motorly"
   $env:DB_USER = "motorly_app"
   $env:DB_PASSWORD = "your-local-database-password"
   ```

4. From this project directory, start PHP's development server:

   ```powershell
   php -S 127.0.0.1:8000 -t .
   ```

5. Open `http://127.0.0.1:8000` and create an account or sign in. Do not open `index.html` directly as a file; authentication requires the PHP API.

The PHP development server is for local development only. Deploy behind HTTPS, keep database credentials in server environment variables, and use a production web server for real users. The session cookie is HTTP-only and same-site; state-changing API requests require a CSRF token. Use a strong, unique account password.

### Windows setup with XAMPP

1. Install XAMPP from the [official download page](https://www.apachefriends.org/download.html), using the default `C:\xampp` location.
2. Open the XAMPP Control Panel and start **MySQL** and **Apache**. Apache is needed to open phpMyAdmin.
3. Open `http://localhost/phpmyadmin`, choose **Import**, and import this project's `database.sql` file.
4. In phpMyAdmin's **SQL** tab, create a database user. Replace the example password with a strong, unique local password:

   ```sql
   CREATE USER 'motorly_app'@'127.0.0.1' IDENTIFIED BY 'replace-with-a-strong-password';
   GRANT SELECT, INSERT, UPDATE, DELETE ON motorly.* TO 'motorly_app'@'127.0.0.1';
   ```

5. Create `api/config.php` using the following settings and the same password:

   ```php
   <?php
   return [
       'host' => '127.0.0.1',
       'name' => 'motorly',
       'user' => 'motorly_app',
       'password' => 'your-local-database-password',
   ];
   ```

   Keep this file private; do not share or publish it.
   Alternatively, use the `DB_*` environment variables from step 3 instead of creating this file. This is preferable for projects stored in synced folders because it keeps credentials out of the project files. They must be present in the PHP server process; if you set them at Windows user scope while VS Code is open, restart VS Code before starting PHP. Do not commit credentials.
6. In PowerShell, from the project directory, start PHP's development server:

   ```powershell
   & "C:\xampp\php\php.exe" -S 127.0.0.1:8000 -t .
   ```

7. Open `http://127.0.0.1:8000` and create an account or sign in. Keep the PowerShell window and XAMPP's MySQL service running while using Motorly. Apache can be stopped after database setup. Do not open `index.html` directly.

## Publishing on PHP/MySQL hosting

The app needs a host that runs PHP 8.1+ with PDO MySQL and MySQL or MariaDB; static-only services cannot run its sign-in API. One free option to investigate is [InfinityFree](https://www.infinityfree.com/), whose official site currently advertises PHP, MySQL, free subdomains, and SSL. Check its current terms, limits, and PDO MySQL support before choosing it; free hosting is suitable for a student demo, not a critical production service.

Motorly adapts its booking flow for phones, tablets, and desktop screens. The brand/model list is in `vehicle-catalog.json`; service choices and approximate price bands are in `service-catalog.json`. The displayed estimate is read-only and based on an approximate vehicle class inferred from the selected make and model. Actual parts, vehicle trim, labour, location, and workshop rates can change the final quote.

After sign-in, the **Home** section summarises the account's bookings, explains Motorly's booking-request service, and provides the supplied contact details. Its Kuala Lumpur map is an illustrative city-level view, not a workshop pin: Motorly does not currently have a workshop address or partner network. The supplied AI-generated workshop concept image is centered without a visible caption and is not evidence of a real location or partner; the other supplied image is used as a subdued page background. Reviews are written by signed-in members, stored in MySQL without automatic expiry, and published immediately. All saved reviews are visible to signed-in accounts, five per page; a member can update their own review. Public review cards do not show account names or email addresses. If an account is deleted, its review is retained anonymously.

Customers can request a preferred date and 15-minute time slot between 8:00 AM and 7:30 PM Malaysia time. Same-day requests must be for a time later than now. Future requests appear under **My bookings** and can be cancelled while pending. When a requested time arrives, the server marks that user's pending booking confirmed and it appears under **Booking history** while Motorly is open, or the next time the customer signs in. This transition is based only on the scheduled time; there is no workshop/admin confirmation interface or live workshop availability.

After sign-in, the header shows the live Malaysia date and time with seconds and a countdown to the next active request. Select **Enable alerts** once to grant browser notification permission and enable the alert sound. Motorly shows an in-app alert at a pending or confirmed request's time, and an operating-system notification if the browser allows it. If browser notifications are blocked, allow them for Motorly in the browser's site settings; the in-app alert still works. Keep the site open: this version does not use a push server or send notifications while the browser is closed. If the browser delays background timers, the in-app alert appears when the tab resumes, provided the request time was within the previous five minutes.

Existing vehicle, service-history, and reminder data is not deleted. It remains in the legacy database tables but is no longer displayed in the booking website.

### Existing database update

For an existing Motorly installation, import `database.migrate-bookings.sql` once to add the booking table. If you already created that table using an earlier booking release, run `database.migrate-booking-plate.sql` once to add the plate field. If the database predates the account profile fields used by the app, also import `database.migrate-profile.sql` once. Import `database.migrate-reviews.sql` once to add review storage. If you already have the earlier reviews table, also import `database.migrate-review-retention.sql` once so deleting an account retains its review anonymously. These migrations leave existing reviews, accounts, and bookings intact. Run migrations in phpMyAdmin or another database tool using a database administrator account; the website's restricted app account cannot alter tables. New installations should use the current `database.sql` or `database.shared-host.sql`; do not run migrations on a fresh install.

An actual public URL cannot be created from the project folder alone. You must register with a PHP/MySQL hosting provider, deploy the application, and use either its assigned subdomain or a domain you own. A domain name and search listing are separate: search engines may take time to index a site, and ranking or a specific result title cannot be guaranteed.

GitHub can store and publish the source code, but GitHub Pages is static hosting and cannot run this app's PHP/MySQL login and storage API. A live site needs both a GitHub repository (if desired) and a separate PHP/MySQL host. Never commit `api/config.php` or hosting credentials.

After you create a host account and choose its free web address:

1. Create a MySQL database in the hosting control panel and note the database host, name, username, and password shown by the provider. Select that database in phpMyAdmin and import `database.shared-host.sql`. Unlike `database.sql`, this shared-host script does not try to create or switch databases, which many shared hosts do not permit. For an existing Motorly database, run the applicable booking and profile migrations. Run `database.migrate-reviews.sql` if reviews have not been installed, or `database.migrate-review-retention.sql` once if the earlier reviews table already exists.
2. Copy `api/config.example.php` to `api/config.php` and replace the four placeholder values with the provider's database details. Do not publish or share `config.php`; the included `api/.htaccess` blocks direct web access to it.
3. Upload the website files and folders to the host's public web directory, preserving the `api` folder and the host's `api/config.php`. Do not upload either SQL file; they are only for the initial database import.
4. Open the host-provided HTTPS address and create an account or sign in. Check that `https://YOUR-SITE/api/index.php?action=csrf` returns JSON rather than a PHP error page.
5. Share the actual HTTPS URL with users. A site can be opened by its URL as soon as hosting and DNS are configured; appearing in search results is separate and is not guaranteed. Motorly currently opens at sign-in and does not include a public landing page or sitemap, so search engines have little public content to index.

Never put hosting-panel passwords, database credentials, or account passwords into source control or chat.

## Account and data behavior

- Each account can see only its own booking requests. They remain in MySQL after sign-out and can be viewed from another device on the same deployment.
- Reviews are public to signed-in Motorly users, limited to one review per account, and saved in MySQL without automatic expiry. All saved reviews are available five at a time; updating a review does not modify any booking or profile data. Deleting an account keeps its review but removes the account link.
- Existing vehicle, service-history, and reminder records are left untouched in their legacy tables, but the new booking interface does not load or display them.
- A booking request includes the selected vehicle, number plate, service/part, estimate, preferred appointment, contact details, and optional notes. Future requests stay pending; when the appointment time arrives, they are automatically marked confirmed and moved to **Booking history** while Motorly is open, or the next time the customer signs in. This is a time-based display status, not proof of workshop confirmation.
- The total on **My bookings** sums estimates for upcoming requests and excludes past, cancelled, or declined requests. It must not be interpreted as money paid or an invoice.
- Sign-in sessions use a browser-session cookie; users sign in again after their session ends.
- There is no password recovery, email verification, payment processing, or workshop notification in this student-project version.

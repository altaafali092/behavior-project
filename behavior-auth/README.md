# Laravel Behavior Auth

Behavioral biometric authentication for Laravel applications. Even when a user enters the correct email and password, this package analyzes **keystroke dynamics**, **mouse movement**, **click duration**, and **scroll behavior** to detect automated autofill, pasted passwords, or another person typing the credentials.

When suspicious behavior is detected, the login is paused and a single-use, cryptographically signed verification link is emailed to the account owner.

---

## Features

- **Driver Pattern Architecture:** Supports a companion **Python FastAPI ML service** (`IsolationForest` + Median/MAD Scaled Manhattan distance + active-feature RMS z-score) with an automatic **PHP statistical fallback** if the ML service is unreachable.
- **Anti-Autofill & Paste Detection:** Flags zero-keystroke logins, synthetic sub-human autofill bursts (`< 15 ms` dwell / `< 5 ms` flight), and `Ctrl+V` paste events inside the password input.
- **Per-Key Password Rhythm (Zero Raw Characters):** Measures per-key hold times (`pwd_hold`), down-to-down intervals (`pwd_dd`), and up-to-down intervals (`pwd_ud`, including negative rollover) without ever capturing or transmitting typed characters.
- **Safe Enrollment Phase:** Builds each user's baseline over their first `N` genuine manual logins and refuses to save autofill or pasted sessions into the baseline.
- **Signed Email Challenge Flow:** Generates a SHA-256-hashed, one-time token wrapped in a temporary Laravel signed URL and sends a styled HTML Blade email compatible with Gmail.
- **Gradual Model Adaptation:** Retrains automatically on legitimate logins and real-typing email verifications while logging approved autofill sessions as `verified_untrained` so they never poison the typing model.

---

## Package Structure

```text
laravel-behavior-auth/
├── config/
│   └── behavior-auth.php
├── database/
│   └── migrations/
├── ml-service/
│   ├── main.py                  # FastAPI training & scoring API
│   └── models/                  # Saved per-user .joblib models
├── resources/
│   ├── js/
│   │   └── behavior-collector.js
│   └── views/
│       └── emails/
│           └── verify-login.blade.php
├── routes/
│   └── web.php
└── src/
    ├── BehaviorAuthServiceProvider.php
    ├── Contracts/BehaviorScorer.php
    ├── Drivers/
    │   ├── PhpStatisticalDriver.php
    │   └── PythonMlDriver.php
    ├── Http/Controllers/VerifyChallengeController.php
    ├── Notifications/VerifySuspiciousLogin.php
    └── Services/BehaviorAuthManager.php
```

---

## How It Works

### 1. Client-Side Behavioral Capture
`BehaviorCollector` attaches event listeners on the login page (`keydown`, `keyup`, `mousemove`, `mousedown`, `mouseup`, `scroll`, and `paste`) and computes 11 summary features plus optional password timing sequences:

| Feature / Field | Description |
| --- | --- |
| `avg_dwell_time` / `median_dwell_time` / `std_dwell_time` | Duration keys are held down (ms) |
| `avg_flight_time` / `std_flight_time` | Gap between releasing one key and pressing the next (ms) |
| `rollover_rate` | Share of transitions where the next key is pressed before releasing the previous key |
| `backspace_rate` | Ratio of `Backspace`/`Delete` presses to total keys |
| `click_duration` | Median mouse button hold duration (ms) |
| `avg_mouse_speed` / `mouse_straightness` | Cursor velocity (px/ms) and net-displacement-to-path ratio (`0`–`1`) |
| `avg_scroll_speed` | Scroll velocity (px/ms); ignored automatically when unused |
| `sequences` (`pwd_hold`, `pwd_dd`, `pwd_ud`) | Position-indexed timing arrays from the password field (no characters stored) |
| `password_pasted` | `true` if a `paste` event fired inside the password input |

### 2. Three-Phase Login Evaluation (`BehaviorAuthManager::evaluate`)

1. **Enrollment Phase** (`trusted_samples < enrollment_samples`):
   - Logins are allowed without blocking while building the baseline.
   - Autofill, pasted-password, and sub-human keystroke attempts are **not saved** into the baseline.
   - Once the enrollment target is reached (default `8`), the scorer trains and saves a per-user/device model (`{sha256(user_id:device_type)}.joblib`).

2. **Synthetic / Autofill Guard** (Active Phase):
   - If the user has a typed baseline and the incoming attempt shows `password_pasted: true`, `avg_dwell_time < 15 ms`, or no valid human transitions (`avg_flight_time < 5 ms` and `rollover_rate == 0`), it immediately returns `challenge` with `risk_score = 1.0`.

3. **Hybrid ML Risk Scoring** (Active Phase):
   - **Sequence Risk (`seq_risk`):** Median/MAD Scaled Manhattan distance on `pwd_hold`, `pwd_dd`, and `pwd_ud`. Catches another human typing the same password with a different rhythm.
   - **Global Risk (`global_risk`):** RMS z-score across active features only (skipping always-zero columns such as `avg_scroll_speed` on short login screens).
   - **Anomaly Risk (`iso_risk`):** `IsolationForest` decision score, blended into the final score once the user has at least `20` trusted samples.
   - If `risk_score >= risk_threshold` (default `0.60`), the login is blocked and a challenge email is sent. Otherwise the login succeeds and the model retrains every `retrain_every` logins.

### 3. Email Challenge & One-Time Verification
1. A random 64-character plain token is generated; only its **SHA-256 hash** is stored in `behavior_challenges` with an expiry (`expires_at`).
2. `URL::temporarySignedRoute()` creates a signed link pointing to `behavior-auth.verify`.
3. `VerifySuspiciousLogin` renders `behavior-auth::emails.verify-login` containing the risk percentage, device type, IP address, browser/OS, timestamp, and **Approve Login** button.
4. Clicking the link hits `VerifyChallengeController`:
   - Checks cryptographic signature and expiry via `$request->hasValidSignature()`.
   - Verifies the token with `hash_equals()`, confirms `verified_at` is `null`, and marks it used.
   - Saves real-typing attempts as `verified` (and retrains the model); saves autofill/paste attempts as `verified_untrained` (no retraining).
   - Logs the user in, regenerates the session, and redirects to `post_verify_redirect`.
   - Re-clicking or using an expired link redirects cleanly back to `/login` with an error message.

---

## Requirements

- **PHP** 8.2+ and **Laravel** 11, 12, or 13 (Laravel 10 compatible with `MAIL_ENCRYPTION` env variable; see Mail Setup below)
- **Composer**
- **Node.js & npm** (for React / Inertia frontend integration)
- **Laravel Fortify** (or custom login controller)
- **Python** 3.10+ with `fastapi`, `uvicorn`, `scikit-learn`, `numpy`, and `joblib` *(optional if using `driver=php`)*
- An account implementing `Illuminate\Notifications\Notifiable` (included by default on Laravel's `User` model)

---

## Installation

### 1. Install the Package via Composer

For local development (path repository), add the repository entry to your Laravel app's `composer.json`:

```json
{
    "repositories": [
        {
            "type": "path",
            "url": "../laravel-behavior-auth"
        }
    ]
}
```

Then require the package:

```bash
composer require altaaf/laravel-behavior-auth:@dev
```

*(Note: If Composer copies the package directory instead of symlinking it on Windows, run `composer update altaaf/laravel-behavior-auth` after making changes inside `laravel-behavior-auth/`.)*

Laravel automatically discovers `altaaf\BehaviorAuth\BehaviorAuthServiceProvider` (if auto-discovery is disabled in your app, register it manually).

### 2. Publish Config, JS Collector, and Email Views

```bash
php artisan vendor:publish --tag=behavior-auth-config
php artisan vendor:publish --tag=behavior-auth-js
php artisan vendor:publish --tag=behavior-auth-views   # Optional: customize email Blade template
```

### 3. Run Database Migrations

Package migrations load automatically and create `behavior_samples` and `behavior_challenges`:

```bash
php artisan migrate
```

### 4. Configure Environment Variables

Add these optional variables to your application's `.env` file:

```env
BEHAVIOR_AUTH_DRIVER=python
BEHAVIOR_AUTH_PYTHON_URL=[http://127.0.0.1:8001](http://127.0.0.1:8001)
BEHAVIOR_AUTH_PYTHON_TIMEOUT=3
BEHAVIOR_AUTH_FALLBACK_TO_PHP=true

BEHAVIOR_AUTH_ENROLLMENT_SAMPLES=8
BEHAVIOR_AUTH_RISK_THRESHOLD=0.60
BEHAVIOR_AUTH_RETRAIN_EVERY=5
BEHAVIOR_AUTH_VERIFY_LINK_TTL_MINUTES=15
```

Switch `BEHAVIOR_AUTH_DRIVER=php` if you want to run solely on the PHP statistical fallback without Python.

### 5. Start the Python ML Service

Inside `laravel-behavior-auth/ml-service`:

```bash
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install fastapi uvicorn scikit-learn numpy joblib
uvicorn main:app --host 127.0.0.1 --port 8001
```

Verify it is running by opening `http://127.0.0.1:8001/health` (returns `{"status":"ok"}`).

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/health` | `GET` | Service health check |
| `/train` | `POST` | Fits and saves `StandardScaler`, `IsolationForest`, medians/MAD, and sequence profile |
| `/score` | `POST` | Returns `risk_score`, `seq_risk`, `global_risk`, and `iso_risk` |

---

## Laravel Fortify & React Integration

### 1. Backend (`app/Providers/FortifyServiceProvider.php`)

With Fortify two-factor pipelines, a single login request can call `authenticateUsing()` twice (`RedirectIfTwoFactorAuthenticatable` and `AttemptToAuthenticate`). Cache the evaluation result on `$request->attributes` so each login inserts **one** row and sends **one** email:

```php
use altaaf\BehaviorAuth\Services\BehaviorAuthManager;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;
use Laravel\Fortify\Fortify;

Fortify::authenticateUsing(function (Request $request) {
    $usernameField = Fortify::username();

    $user = User::where($usernameField, $request->input($usernameField))->first();

    if (! $user || ! $user->password || ! Hash::check((string) $request->input('password'), $user->password)) {
        return null;
    }

    // Prevent Fortify's pipeline from evaluating the same login request twice
    $attrKey = '_behavior_auth_result';

    if ($request->attributes->has($attrKey)) {
        $check = $request->attributes->get($attrKey);
    } else {
        $behavior = $request->input('behavior', []);
        if (is_string($behavior)) {
            $behavior = json_decode($behavior, true) ?? [];
        }

        $check = app(BehaviorAuthManager::class)->evaluate(
            $user,
            is_array($behavior) ? $behavior : [],
            $request->boolean('remember'),
        );

        $request->attributes->set($attrKey, $check);
    }

    if ($check['status'] === 'challenge') {
        throw ValidationException::withMessages([
            $usernameField => 'Unusual typing or mouse behavior detected. We sent a verification link to your email.',
        ]);
    }

    return $user;
});
```

### 2. Frontend (React / Inertia Login Page)

1. Import `BehaviorCollector` from `@/vendor/behavior-auth/behavior-collector`.
2. Instantiate and call `collector.start()` inside a `useEffect`, and call `collector.stop()` on cleanup.
3. On form submit, attach `collector.getPayload()` as the `behavior` field (JSON object or string) sent with the login POST request, and keep the submit button disabled while `processing` is `true` to prevent double submissions.

---

## Mail Setup (Gmail SMTP)

Google no longer allows regular account passwords or "Less secure apps" for SMTP. You must use **2-Step Verification** and a **16-character App Password**.

### Step 1: Generate a Google App Password

1. Open your Google Account → **Security** (`https://myaccount.google.com/security`).
2. Turn on **2-Step Verification** if it is not already enabled.
3. Open **App passwords** (`https://myaccount.google.com/apppasswords`).
4. Enter a name (for example, `Laravel BehaviorAuth`) and click **Create**.
5. Copy the generated 16-character password and **remove all spaces** (e.g., `abcdefghijklmnop`).

> Keep your App Password strictly inside `.env` and never commit it to Git. Standard Gmail accounts also enforce daily sending limits, so use a dedicated transactional provider (such as Resend, Postmark, SES, or Brevo) for high-volume production traffic.

### Step 2: Configure `.env`

Check your app's `config/mail.php` first to confirm whether the `smtp` mailer reads `MAIL_SCHEME` (Laravel 11–13) or `MAIL_ENCRYPTION` (Laravel 10 and older).

**Option A — Port 465 (Implicit TLS / SSL, Laravel 11–13):**

```env
APP_URL=http://localhost:8000

MAIL_MAILER=smtp
MAIL_SCHEME=smtps
MAIL_HOST=smtp.gmail.com
MAIL_PORT=465
MAIL_USERNAME=youremail@gmail.com
MAIL_PASSWORD=your16charapppassword
MAIL_FROM_ADDRESS=youremail@gmail.com
MAIL_FROM_NAME="${APP_NAME}"
```

**Option B — Port 587 (STARTTLS, Laravel 11–13):**

```env
APP_URL=http://localhost:8000

MAIL_MAILER=smtp
MAIL_SCHEME=smtp
MAIL_HOST=smtp.gmail.com
MAIL_PORT=587
MAIL_USERNAME=youremail@gmail.com
MAIL_PASSWORD=your16charapppassword
MAIL_FROM_ADDRESS=youremail@gmail.com
MAIL_FROM_NAME="${APP_NAME}"
```

*(For Laravel 10 and older: replace `MAIL_SCHEME=smtps` with `MAIL_ENCRYPTION=ssl` for port `465`, or `MAIL_SCHEME=smtp` with `MAIL_ENCRYPTION=tls` for port `587`.)*

**Important:**
- Match `MAIL_FROM_ADDRESS` to `MAIL_USERNAME` so Gmail does not reject or spam-filter the message.
- Match `APP_URL` to the exact URL opened in your browser (e.g., `http://localhost:8000` vs `http://127.0.0.1:8000`), otherwise signed verification links will fail validation.
- Make sure there are no duplicate `MAIL_MAILER=log` or `MAIL_FROM_ADDRESS=hello@example.com` lines lower down in `.env`.

### Step 3: Clear Config Cache & Restart the Server

```bash
php artisan optimize:clear
```

Fully stop (`Ctrl + C`) and restart `php artisan serve` so the running web server picks up the new `.env` values.

### Step 4: Verify Mail Delivery

Test raw SMTP first in Tinker:

```bash
php artisan tinker
```

```php
Mail::raw('SMTP test from BehaviorAuth', fn ($m) => $m->to('recipient@gmail.com')->subject('BehaviorAuth SMTP Test'));
```

Then test the package Blade template:

```php
Illuminate\Support\Facades\Notification::route('mail', 'recipient@gmail.com')
    ->notify(new altaaf\BehaviorAuth\Notifications\VerifySuspiciousLogin(
        config('app.url') . '/login',
        'desktop',
        0.92,
        15,
        '127.0.0.1',
        'Chrome on Windows',
        now()->format('M d, Y h:i A T')
    ));
```

Check Inbox and **Spam** on the recipient account (security wording combined with `localhost` links can occasionally trigger Gmail spam filters).

### Optional: Queue Emails for Faster Logins

Sending mail synchronously adds 2–4 seconds to blocked login requests. To send emails asynchronously:

1. Implement `Illuminate\Contracts\Queue\ShouldQueue` on `VerifySuspiciousLogin`.
2. Pass `request()?->ip()`, `request()?->userAgent()`, and `now()->format('M d, Y h:i A T')` from `BehaviorAuthManager::issueChallenge()` (because `request()` is unavailable inside background queue workers).
3. Configure your queue driver (e.g., `QUEUE_CONNECTION=database`), run `php artisan queue:work`, and run `php artisan queue:restart` after changing `.env`.

---

## Testing & Calibration Workflow

1. Reset test data and models if needed:
   ```bash
   php artisan tinker --execute="DB::table('behavior_samples')->truncate(); DB::table('behavior_challenges')->truncate();"
   # PowerShell:
   Remove-Item ..\laravel-behavior-auth\ml-service\models\*.joblib -ErrorAction SilentlyContinue
   ```
2. Log in manually (typing both email and password, no autofill) until `enrollment_samples` rows are collected and the `.joblib` model file is created.
3. Log in normally to confirm `decision: "allow"` and a low `risk_score`.
4. Trigger a challenge using **browser autofill**, **password paste (`Ctrl+V`)**, or **another person typing**. Confirm login is blocked, `behavior_challenges` receives a row, and the Gmail card arrives.
5. Open the verification link on the **same machine** matching `APP_URL`. Confirm you are redirected to `/dashboard` and clicking the same link a second time redirects to `/login` with an invalid/expired error.
6. Tune `BEHAVIOR_AUTH_RISK_THRESHOLD` using the logged score breakdowns:
   ```bash
   # PowerShell
   Select-String "BehaviorAuth score breakdown" storage\logs\laravel.log | Select-Object -Last 10
   ```

---

## Troubleshooting

| Symptom | Cause & Fix |
| --- | --- |
| Email appears inside `storage/logs/laravel.log` (`local.DEBUG: From: Laravel <hello@example.com>`) | Running web server still uses old `.env` (`MAIL_MAILER=log`). Stop/restart `php artisan serve`, run `php artisan optimize:clear`, and remove duplicate `MAIL_*` lines in `.env`. On Windows, check stale processes with `netstat -ano \| findstr :8000`. |
| `535-5.7.8 Username and Password not accepted` | Regular Gmail password used instead of an App Password, spaces left inside the 16-character App Password, or 2-Step Verification disabled. |
| Connection timed out on port `465` or `587` | Firewall/ISP blocks that SMTP port. Switch between port `465` (`MAIL_SCHEME=smtps`) and port `587` (`MAIL_SCHEME=smtp`). Test reachability on Windows with `Test-NetConnection smtp.gmail.com -Port 465`. |
| Verification link redirects back as invalid or expired | `APP_URL` does not match the browser host/port, link exceeded `verify_link_ttl_minutes`, or the link was already clicked once. |
| Duplicate `behavior_samples` rows on one login | Fortify called `authenticateUsing()` twice on the same request. Add the `$request->attributes` check shown above and keep the submit button disabled while processing. |
| Autofill or paste logins bypass detection | Verify `behavior-collector.js` is published/updated, clear any polluted baseline rows with `avg_dwell_time < 15`, and remove old `.joblib` files before re-enrolling. |
| Edits in `laravel-behavior-auth/` do not take effect | Composer copied the package instead of symlinking it. Run `composer update altaaf/laravel-behavior-auth` and `php artisan optimize:clear`. |

---

## Security & Privacy Notes

- **No raw password storage:** Only numeric timing measurements are collected and transmitted—never key values or password strings. However, `pwd_hold` array length equals the password length, so restrict database read access to `behavior_samples` (or encrypt the `features` column at rest in production).
- **One-time hashed tokens:** Plain verification tokens are never stored in the database; only SHA-256 hashes are saved alongside signed route verification.
- **Rate limiting:** Keep Fortify's login rate limiter enabled (and consider throttling challenge emails per user) to prevent attackers from flooding a user's inbox with verification requests.
- **Mobile keyboards:** Virtual keyboards on some mobile browsers report `0 ms` dwell times; adjust `hasHumanTyping()` to enforce dwell checks only when `$deviceType === 'desktop'` if mobile users are enabled.

---

## License

MIT — replace with your preferred license in `LICENSE`.
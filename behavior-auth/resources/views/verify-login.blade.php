<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Verify Login Attempt</title>
</head>

<body style="margin:0; padding:0; background-color:#f3f4f6; font-family:Arial, Helvetica, sans-serif; color:#111827;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f3f4f6; padding:32px 16px;">
        <tr>
            <td align="center">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px; background-color:#ffffff; border-radius:10px; border:1px solid #e5e7eb; overflow:hidden;">
                    <!-- Header -->
                    <tr>
                        <td style="background-color:#111827; padding:24px 28px;">
                            <h1 style="margin:0; font-size:20px; font-weight:700; color:#ffffff;">
                                Unusual Login Detected
                            </h1>
                            <p style="margin:6px 0 0; font-size:13px; color:#d1d5db;">
                                {{ config('app.name', 'Laravel') }} Security Check
                            </p>
                        </td>
                    </tr>

                    <!-- Body -->
                    <tr>
                        <td style="padding:28px;">
                            <p style="margin:0 0 14px; font-size:15px; line-height:1.5;">
                                Hi {{ $userName }},
                            </p>
                            <p style="margin:0 0 20px; font-size:15px; line-height:1.6; color:#374151;">
                                Someone entered the correct password for your account, but the typing and mouse behavior did not match your usual profile. We paused the login until you confirm it was you.
                            </p>

                            <!-- Risk & Attempt Details -->
                            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f9fafb; border:1px solid #e5e7eb; border-radius:8px; margin-bottom:24px;">
                                <tr>
                                    <td style="padding:14px 18px; font-size:13px; color:#374151;">
                                        <table role="presentation" width="100%" cellspacing="0" cellpadding="4">
                                            <tr>
                                                <td style="color:#6b7280; width:120px;">Risk Score</td>
                                                <td style="font-weight:700; color:{{ $riskPercent >= 80 ? '#dc2626' : '#d97706' }};">
                                                    {{ $riskPercent }}%
                                                </td>
                                            </tr>
                                            <tr>
                                                <td style="color:#6b7280;">Device Type</td>
                                                <td style="font-weight:600; color:#111827;">{{ ucfirst($deviceType) }}</td>
                                            </tr>
                                            <tr>
                                                <td style="color:#6b7280;">IP Address</td>
                                                <td style="font-weight:600; color:#111827;">{{ $ipAddress }}</td>
                                            </tr>
                                            <tr>
                                                <td style="color:#6b7280;">Browser / OS</td>
                                                <td style="color:#111827;">{{ $userAgent }}</td>
                                            </tr>
                                            <tr>
                                                <td style="color:#6b7280;">Time</td>
                                                <td style="color:#111827;">{{ $attemptedAt }}</td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>
                            </table>

                            <!-- Approve Button -->
                            <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 24px;">
                                <tr>
                                    <td align="center" style="border-radius:6px; background-color:#2563eb;">
                                        <a href="{{ $verifyUrl }}"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            style="display:inline-block; padding:13px 28px; font-size:15px; font-weight:700; color:#ffffff; text-decoration:none; border-radius:6px;">
                                            Yes, It Was Me — Approve Login
                                        </a>
                                    </td>
                                </tr>
                            </table>

                            <p style="margin:0 0 12px; font-size:13px; line-height:1.5; color:#4b5563;">
                                This link expires in <strong>{{ $ttlMinutes }} minutes</strong> and can only be used once.
                            </p>

                            <p style="margin:0 0 20px; font-size:13px; line-height:1.5; color:#b91c1c; background-color:#fef2f2; border:1px solid #fecaca; border-radius:6px; padding:10px 14px;">
                                <strong>Wasn't you?</strong> Do not click the button above. Your account was kept blocked—change your password right away.
                            </p>

                            <!-- Fallback URL -->
                            <p style="margin:0; font-size:12px; line-height:1.5; color:#6b7280; word-break:break-all;">
                                If the button doesn't work, copy and paste this link into your browser:<br>
                                <a href="{{ $verifyUrl }}" style="color:#2563eb;">{{ $verifyUrl }}</a>
                            </p>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="background-color:#f9fafb; border-top:1px solid #e5e7eb; padding:14px 28px; text-align:center; font-size:12px; color:#9ca3af;">
                            Sent automatically by Behavioral Authentication on {{ config('app.name', 'Laravel') }}.
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>

</html>
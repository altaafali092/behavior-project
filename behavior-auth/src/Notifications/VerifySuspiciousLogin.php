<?php

namespace altaaf\BehaviorAuth\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use Illuminate\Support\Str;

class VerifySuspiciousLogin extends Notification
{
    public function __construct(
        private string $verifyUrl,
        private string $deviceType,
        private float $riskScore,
        private int $ttlMinutes,
        private ?string $ipAddress = null,
        private ?string $userAgent = null,
        private ?string $attemptedAt = null,
    ) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $riskPercent = (int) round($this->riskScore * 100);
        $ipAddress = $this->ipAddress ?? request()?->ip() ?? 'Unknown';
        $userAgent = Str::limit($this->userAgent ?? request()?->userAgent() ?? 'Unknown', 100);
        $attemptedAt = $this->attemptedAt ?? now()->format('M d, Y h:i A T');

        return (new MailMessage)
            ->subject("Verify your unusual login attempt ({$riskPercent}% risk)")
            ->view('emails.verify-login', [
                'userName' => $notifiable->name ?? 'there',
                'verifyUrl' => $this->verifyUrl,
                'deviceType' => $this->deviceType,
                'riskPercent' => $riskPercent,
                'ttlMinutes' => $this->ttlMinutes,
                'ipAddress' => $ipAddress,
                'userAgent' => $userAgent,
                'attemptedAt' => $attemptedAt,
            ]);
    }
}

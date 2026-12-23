<?php

namespace altaaf\BehaviorAuth\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

class VerifySuspiciousLogin extends Notification
{
    public function __construct(
        private string $verifyUrl,
        private string $deviceType,
        private float $riskScore,
        private int $ttlMinutes
    ) {
    }

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $riskPercent = (int) round($this->riskScore * 100);

        return (new MailMessage)
            ->subject('Verify your unusual login attempt')
            ->line("Someone entered your password from a {$this->deviceType} device, but the typing and mouse behavior did not match your usual pattern (risk score: {$riskPercent}%).")
            ->line('If this was you, click the button below to approve the login and update your behavioral profile.')
            ->action('Approve Login', $this->verifyUrl)
            ->line("This link expires in {$this->ttlMinutes} minutes. If this wasn't you, change your password immediately.");
    }
}
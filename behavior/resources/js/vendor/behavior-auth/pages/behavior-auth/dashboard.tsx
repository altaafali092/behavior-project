import AppLayout from '@/layouts/app-layout';
import { Head, router } from '@inertiajs/react';
import { Fragment, useState } from 'react';

interface EnrollmentStatus {
    device_type: string;
    collected: number;
    target: number;
    percent: number;
    is_enrolled: boolean;
}

interface RiskPoint {
    id: number;
    risk_score: number;
    decision: string;
    device_type: string;
    time_label: string;
}

interface FeatureMetric {
    key: string;
    label: string;
    unit: string;
    baseline: number;
    latest: number;
    delta_percent: number | null;
}

interface SampleRow {
    id: number;
    device_type: string;
    features: Record<string, number>;
    risk_score: number | null;
    decision: string;
    ip_address: string | null;
    user_agent: string | null;
    time_label: string;
}

interface ChallengeRow {
    id: number;
    device_type: string;
    risk_score: number;
    status: 'verified' | 'pending' | 'expired';
    expires_at: string;
    verified_at: string | null;
    created_at: string;
}

interface DashboardProps {
    deviceFilter: 'all' | 'desktop' | 'mobile';
    comparisonDevice: string;
    deviceEnrollment: Record<string, EnrollmentStatus>;
    stats: {
        total_logins: number;
        allowed_count: number;
        challenge_count: number;
        verified_count: number;
        enrollment_count: number;
        avg_risk_score: number;
        pending_challenges: number;
    };
    riskTrend: RiskPoint[];
    featureComparison: FeatureMetric[];
    latestDecision: string | null;
    recentSamples: SampleRow[];
    challenges: ChallengeRow[];
    system: {
        driver: string;
        ml_online: boolean;
        fallback_to_php: boolean;
        risk_threshold: number;
        enrollment_samples: number;
    };
}

const DECISION_STYLES: Record<string, string> = {
    allow: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    enrollment: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    challenge: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
    verified: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
};

const CHALLENGE_STYLES: Record<string, string> = {
    verified: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    pending: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    expired: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};

const DOT_COLORS: Record<string, string> = {
    allow: '#10b981',
    enrollment: '#64748b',
    challenge: '#e11d48',
    verified: '#3b82f6',
};

function formatFeatureValue(value: number, unit: string): string {
    if (unit === '%') return `${(value * 100).toFixed(1)}%`;
    if (unit === 'ms') return `${value.toFixed(1)} ms`;
    if (unit === 'px/ms') return `${value.toFixed(3)} px/ms`;
    return value.toFixed(3);
}

function RiskTrendChart({ points, threshold }: { points: RiskPoint[]; threshold: number }) {
    if (points.length === 0) {
        return (
            <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-neutral-300 text-sm text-neutral-500 dark:border-neutral-700">
                No login attempts recorded yet. Log out and sign back in to collect samples.
            </div>
        );
    }

    const width = 640;
    const height = 200;
    const padX = 44;
    const padY = 20;
    const plotW = width - padX - 18;
    const plotH = height - padY * 2;

    const toX = (i: number) =>
        points.length === 1 ? padX + plotW / 2 : padX + (i / (points.length - 1)) * plotW;
    const toY = (score: number) => padY + plotH - Math.max(0, Math.min(1, score)) * plotH;

    const thresholdY = toY(threshold);
    const polyline = points.map((p, i) => `${toX(i)},${toY(p.risk_score)}`).join(' ');

    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-52 w-full" role="img" aria-label="Risk score trend chart">
            {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
                const y = toY(tick);
                return (
                    <g key={tick}>
                        <line
                            x1={padX}
                            y1={y}
                            x2={width - 18}
                            y2={y}
                            className="stroke-neutral-200 dark:stroke-neutral-800"
                            strokeWidth="1"
                        />
                        <text
                            x={padX - 8}
                            y={y + 4}
                            textAnchor="end"
                            className="fill-neutral-400 text-[10px]"
                        >
                            {Math.round(tick * 100)}%
                        </text>
                    </g>
                );
            })}

            <line
                x1={padX}
                y1={thresholdY}
                x2={width - 18}
                y2={thresholdY}
                stroke="#e11d48"
                strokeDasharray="6 4"
                strokeWidth="1.5"
            />
            <text
                x={width - 20}
                y={thresholdY - 6}
                textAnchor="end"
                className="fill-rose-600 text-[10px] font-medium dark:fill-rose-400"
            >
                Challenge threshold ({Math.round(threshold * 100)}%)
            </text>

            {points.length > 1 && (
                <polyline
                    points={polyline}
                    fill="none"
                    className="stroke-neutral-400 dark:stroke-neutral-500"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                />
            )}

            {points.map((p, i) => (
                <circle
                    key={p.id}
                    cx={toX(i)}
                    cy={toY(p.risk_score)}
                    r="5"
                    fill={DOT_COLORS[p.decision] ?? '#64748b'}
                    className="stroke-white dark:stroke-neutral-900"
                    strokeWidth="1.5"
                >
                    <title>
                        #{p.id} • {p.decision.toUpperCase()} • {Math.round(p.risk_score * 100)}% risk ({p.device_type}) — {p.time_label}
                    </title>
                </circle>
            ))}
        </svg>
    );
}

export default function BehaviorDashboard({
    deviceFilter,
    comparisonDevice,
    deviceEnrollment,
    stats,
    riskTrend,
    featureComparison,
    latestDecision,
    recentSamples,
    challenges,
    system,
}: DashboardProps) {
    const [expandedSampleId, setExpandedSampleId] = useState<number | null>(null);

    const changeDevice = (device: 'all' | 'desktop' | 'mobile') => {
        router.get(
            '/behavior-auth/dashboard',
            device === 'all' ? {} : { device },
            { preserveState: true, preserveScroll: true },
        );
    };

    const handleReset = () => {
        const scope = deviceFilter === 'all' ? 'all devices' : deviceFilter;
        if (!window.confirm(`Clear all behavioral samples and challenges for ${scope}? You will re-enroll on your next logins.`)) {
            return;
        }
        router.delete('/behavior-auth/dashboard/reset', {
            data: { device: deviceFilter },
            preserveScroll: true,
        });
    };

    const engineBadge =
        system.driver === 'python'
            ? system.ml_online
                ? { text: 'Python ML Online (IsolationForest)', dot: 'bg-emerald-500', style: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300' }
                : { text: system.fallback_to_php ? 'Python Offline — PHP Fallback Active' : 'Python ML Offline', dot: 'bg-amber-500', style: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300' }
            : { text: 'PHP Statistical Driver', dot: 'bg-blue-500', style: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300' };

    return (
        <AppLayout breadcrumbs={[{ title: 'Behavioral Biometrics', href: '/behavior-auth/dashboard' }]}>
            <Head title="Behavioral Biometrics Dashboard" />

            <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-6">
                {/* Header */}
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                    <div>
                        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                            Behavioral Biometrics
                        </h1>
                        <p className="text-sm text-neutral-500 dark:text-neutral-400">
                            Live keystroke, mouse, and scroll profile monitoring for your account.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${engineBadge.style}`}>
                            <span className={`h-2 w-2 rounded-full ${engineBadge.dot}`} />
                            {engineBadge.text}
                        </span>

                        <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5 dark:border-neutral-800 dark:bg-neutral-900">
                            {(['all', 'desktop', 'mobile'] as const).map((tab) => (
                                <button
                                    key={tab}
                                    type="button"
                                    onClick={() => changeDevice(tab)}
                                    className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${deviceFilter === tab
                                            ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900'
                                            : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100'
                                        }`}
                                >
                                    {tab}
                                </button>
                            ))}
                        </div>

                        <button
                            type="button"
                            onClick={handleReset}
                            className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                            Reset Profile
                        </button>
                    </div>
                </div>

                {/* Enrollment Cards */}
                <div className="grid gap-4 md:grid-cols-2">
                    {(['desktop', 'mobile'] as const).map((type) => {
                        const item = deviceEnrollment[type];
                        return (
                            <div
                                key={type}
                                className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
                            >
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-medium capitalize text-neutral-900 dark:text-neutral-100">
                                        {type} Enrollment
                                    </span>
                                    <span
                                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${item.is_enrolled
                                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                            }`}
                                    >
                                        {item.is_enrolled ? 'Active Protection' : 'Learning Baseline'}
                                    </span>
                                </div>
                                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                                    <div
                                        className={`h-full rounded-full transition-all ${item.is_enrolled ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                        style={{ width: `${item.percent}%` }}
                                    />
                                </div>
                                <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                                    {item.collected} / {item.target} trusted samples required
                                    {item.is_enrolled ? ' (ML model continuously adapts)' : ''}
                                </p>
                            </div>
                        );
                    })}
                </div>

                {/* KPI Stats */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                        <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Total Login Samples</p>
                        <p className="mt-1 text-2xl font-semibold text-neutral-900 dark:text-neutral-100">{stats.total_logins}</p>
                        <p className="mt-1 text-xs text-neutral-500">{stats.allowed_count} allowed · {stats.enrollment_count} enrollment</p>
                    </div>
                    <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                        <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Blocked Challenges</p>
                        <p className="mt-1 text-2xl font-semibold text-rose-600 dark:text-rose-400">{stats.challenge_count}</p>
                        <p className="mt-1 text-xs text-neutral-500">{stats.verified_count} verified via email</p>
                    </div>
                    <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                        <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Avg Risk Score</p>
                        <p className="mt-1 text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
                            {Math.round(stats.avg_risk_score * 100)}%
                        </p>
                        <p className="mt-1 text-xs text-neutral-500">
                            Threshold: {Math.round(system.risk_threshold * 100)}%
                        </p>
                    </div>
                    <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
                        <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Pending Email Links</p>
                        <p className="mt-1 text-2xl font-semibold text-amber-600 dark:text-amber-400">{stats.pending_challenges}</p>
                        <p className="mt-1 text-xs text-neutral-500">Awaiting verification click</p>
                    </div>
                </div>

                {/* Risk Trend + Feature Comparison */}
                <div className="grid gap-6 lg:grid-cols-5">
                    <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 lg:col-span-3">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                                    Risk Score Trend
                                </h2>
                                <p className="text-xs text-neutral-500">Last 20 login evaluations (hover a dot for details)</p>
                            </div>
                            <div className="flex flex-wrap gap-3 text-[11px] text-neutral-500">
                                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" />Allow</span>
                                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-600" />Challenge</span>
                                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-blue-500" />Verified</span>
                                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-500" />Enroll</span>
                            </div>
                        </div>
                        <RiskTrendChart points={riskTrend} threshold={system.risk_threshold} />
                    </div>

                    <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900 lg:col-span-2">
                        <div className="mb-3 flex items-center justify-between">
                            <div>
                                <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                                    Latest vs. Baseline
                                </h2>
                                <p className="text-xs text-neutral-500 capitalize">
                                    Scoped to {comparisonDevice}
                                    {latestDecision ? ` · last: ${latestDecision}` : ''}
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-col gap-3">
                            {featureComparison.map((f) => {
                                const max = Math.max(f.baseline, f.latest, 0.0001);
                                const baselineWidth = Math.round((f.baseline / max) * 100);
                                const latestWidth = Math.round((f.latest / max) * 100);
                                const isHighDelta = f.delta_percent !== null && Math.abs(f.delta_percent) >= 40;

                                return (
                                    <div key={f.key} className="space-y-1">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-medium text-neutral-700 dark:text-neutral-300">{f.label}</span>
                                            <span className={isHighDelta ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-neutral-500'}>
                                                {formatFeatureValue(f.latest, f.unit)}
                                                {f.delta_percent !== null && ` (${f.delta_percent > 0 ? '+' : ''}${f.delta_percent}%)`}
                                            </span>
                                        </div>
                                        <div className="space-y-0.5">
                                            <div className="h-1.5 w-full overflow-hidden rounded bg-neutral-100 dark:bg-neutral-800" title={`Baseline: ${formatFeatureValue(f.baseline, f.unit)}`}>
                                                <div className="h-full rounded bg-neutral-400 dark:bg-neutral-500" style={{ width: `${baselineWidth}%` }} />
                                            </div>
                                            <div className="h-1.5 w-full overflow-hidden rounded bg-neutral-100 dark:bg-neutral-800" title={`Latest: ${formatFeatureValue(f.latest, f.unit)}`}>
                                                <div className={`h-full rounded ${isHighDelta ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${latestWidth}%` }} />
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <p className="mt-3 text-[11px] text-neutral-400">
                            Top bar: trusted baseline · Bottom bar: latest login attempt
                        </p>
                    </div>
                </div>

                {/* Tables */}
                <div className="grid gap-6 lg:grid-cols-3">
                    {/* Recent Samples */}
                    <div className="rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 lg:col-span-2">
                        <div className="border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
                            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                                Recent Login Attempts
                            </h2>
                            <p className="text-xs text-neutral-500">Click any row to inspect captured timing metrics</p>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="border-b border-neutral-200 text-xs uppercase text-neutral-500 dark:border-neutral-800">
                                    <tr>
                                        <th className="px-4 py-3">Time</th>
                                        <th className="px-4 py-3">Device</th>
                                        <th className="px-4 py-3">Risk</th>
                                        <th className="px-4 py-3">Decision</th>
                                        <th className="px-4 py-3">IP</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                                    {recentSamples.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="px-4 py-8 text-center text-sm text-neutral-500">
                                                No samples recorded yet.
                                            </td>
                                        </tr>
                                    ) : (
                                        recentSamples.map((row) => {
                                            const isOpen = expandedSampleId === row.id;
                                            return (
                                                <Fragment key={row.id}>
                                                    <tr
                                                        onClick={() => setExpandedSampleId(isOpen ? null : row.id)}
                                                        className="cursor-pointer transition hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                                                    >
                                                        <td className="whitespace-nowrap px-4 py-3 text-neutral-700 dark:text-neutral-300">
                                                            {row.time_label}
                                                        </td>
                                                        <td className="px-4 py-3 capitalize text-neutral-600 dark:text-neutral-400">
                                                            {row.device_type}
                                                        </td>
                                                        <td className="px-4 py-3 font-mono text-xs text-neutral-800 dark:text-neutral-200">
                                                            {row.risk_score !== null ? `${Math.round(row.risk_score * 100)}%` : '—'}
                                                        </td>
                                                        <td className="px-4 py-3">
                                                            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${DECISION_STYLES[row.decision] ?? DECISION_STYLES.enrollment}`}>
                                                                {row.decision}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 font-mono text-xs text-neutral-500">
                                                            {row.ip_address ?? '—'}
                                                        </td>
                                                    </tr>
                                                    {isOpen && (
                                                        <tr className="bg-neutral-50/80 dark:bg-neutral-800/30">
                                                            <td colSpan={5} className="px-4 py-3">
                                                                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                                                    {featureComparison.map((f) => (
                                                                        <div key={f.key} className="rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-900">
                                                                            <p className="text-[10px] text-neutral-500">{f.label}</p>
                                                                            <p className="font-mono font-medium text-neutral-800 dark:text-neutral-200">
                                                                                {formatFeatureValue(Number(row.features[f.key] ?? 0), f.unit)}
                                                                            </p>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                                {row.user_agent && (
                                                                    <p className="mt-2 truncate text-[11px] text-neutral-500" title={row.user_agent}>
                                                                        User-Agent: {row.user_agent}
                                                                    </p>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    )}
                                                </Fragment>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Verification Challenges */}
                    <div className="rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
                        <div className="border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
                            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                                Verification Links
                            </h2>
                            <p className="text-xs text-neutral-500">Email challenges triggered on high risk</p>
                        </div>

                        <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                            {challenges.length === 0 ? (
                                <p className="px-5 py-8 text-center text-sm text-neutral-500">
                                    No suspicious logins challenged yet.
                                </p>
                            ) : (
                                challenges.map((ch) => (
                                    <div key={ch.id} className="flex items-start justify-between gap-3 px-5 py-3 text-xs">
                                        <div className="space-y-0.5">
                                            <div className="flex items-center gap-2">
                                                <span className="font-medium text-neutral-900 dark:text-neutral-100">
                                                    Risk {Math.round(ch.risk_score * 100)}%
                                                </span>
                                                <span className="capitalize text-neutral-500">• {ch.device_type}</span>
                                            </div>
                                            <p className="text-neutral-500">Sent: {ch.created_at}</p>
                                            <p className="text-neutral-400">
                                                {ch.verified_at ? `Approved: ${ch.verified_at}` : `Expires: ${ch.expires_at}`}
                                            </p>
                                        </div>
                                        <span className={`shrink-0 rounded-full px-2 py-0.5 font-medium capitalize ${CHALLENGE_STYLES[ch.status]}`}>
                                            {ch.status}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </AppLayout>
    );
}
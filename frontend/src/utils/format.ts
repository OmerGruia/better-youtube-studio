export function formatCompactNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 1_000_000)
    return `${(val / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (abs >= 10_000) return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  if (abs >= 1_000) return `${(val / 1_000).toFixed(2).replace(/0$/, '').replace(/\.$/, '')}K`;
  return Math.round(val).toLocaleString();
}

export function formatExactNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return Math.round(val).toLocaleString();
}

export function formatSignedCompact(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  if (val > 0) return `+${formatCompactNumber(val)}`;
  return formatCompactNumber(val);
}

export function formatSignedExact(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const rounded = Math.round(val);
  if (rounded > 0) return `+${rounded.toLocaleString()}`;
  return rounded.toLocaleString();
}

export function formatPercent(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${val.toFixed(digits)}%`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '—';
  const total = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatOutlier(score: number | null | undefined): string {
  if (score === null || score === undefined || Number.isNaN(score)) return '—';
  return `${score.toFixed(1)}x`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 0) {
    const abs = Math.abs(diffSec);
    if (abs < 3600) return `in ${Math.max(1, Math.round(abs / 60))}m`;
    if (abs < 86400) return `in ${Math.round(abs / 3600)}h`;
    return `in ${Math.round(abs / 86400)}d`;
  }
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatCountdown(iso: string | null | undefined): string {
  if (!iso) return '—';
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return '—';
  const diffMin = Math.round((target.getTime() - Date.now()) / 60_000);
  if (diffMin <= 0) return 'Publishing soon';
  if (diffMin < 60) return `in ${diffMin}m`;
  const totalHours = Math.floor(diffMin / 60);
  const remMins = diffMin % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `in ${totalHours}h ${remMins}m` : `in ${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `in ${days}d ${remHours}h` : `in ${days}d`;
}

export function formatReleaseDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const day = date.getDate();
  const mon = date.toLocaleString(undefined, { month: 'short' });
  return `${hh}:${mm} · ${day} ${mon}`;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso || !/[T\s]\d{2}:\d{2}/.test(iso)) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const datePart = formatShortDate(iso);
  const timePart = formatShortTime(iso);
  return timePart ? `${datePart} ${timePart}` : datePart;
}

export function toCompactThumbnailUrl(
  thumbnailUrl: string | null | undefined,
  videoId?: string | null,
  platform?: string | null,
): string {
  const raw = (thumbnailUrl ?? '').trim();
  if (raw) {
    return raw.replace(
      /^(https?:\/\/i\.ytimg\.com\/vi(?:_webp)?\/[^/]+\/)hqdefault\.(jpg|webp)/i,
      '$1mqdefault.$2',
    );
  }
  if (videoId && (platform ?? 'youtube') === 'youtube') {
    return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  }
  return '';
}

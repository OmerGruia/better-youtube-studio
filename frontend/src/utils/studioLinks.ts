import type { PlatformType } from '../api/types';

const STUDIO_COMMENTS_ALL_FILTER =
  '%5B%7B%22isDisabled%22%3Afalse%2C%22isPinned%22%3Atrue%2C%22name%22%3A%22SORT_BY%22%2C%22value%22%3A%22SORT_BY_MOST_RELEVANT%22%7D%5D';

export function getStudioCommentUrl(
  videoId: string | null | undefined,
  platform?: PlatformType,
): string {
  const trimmed = videoId?.trim();
  if (platform === 'tiktok') {
    return 'https://www.tiktok.com/tiktokstudio/comment';
  }
  if (platform === 'instagram') {
    if (!trimmed) return 'https://www.instagram.com/';
    if (trimmed.startsWith('ig_sched_')) {
      return 'https://www.instagram.com/scheduled_content/';
    }
    const rawId = trimmed.startsWith('ig_') ? trimmed.slice(3) : trimmed;
    return `https://www.instagram.com/p/${encodeURIComponent(rawId)}/`;
  }
  if (!trimmed) {
    return 'https://studio.youtube.com';
  }
  return `https://studio.youtube.com/video/${encodeURIComponent(trimmed)}/comments/inbox?filter=${STUDIO_COMMENTS_ALL_FILTER}`;
}

export function getExternalVideoUrl(
  videoId: string | null | undefined,
  platform?: PlatformType,
  contentType?: string,
  channelHandle?: string | null,
): string {
  const trimmed = videoId?.trim() ?? '';
  if (platform === 'tiktok') {
    const rawId = trimmed.startsWith('tt_') ? trimmed.slice(3) : trimmed;
    const handle = channelHandle?.trim();
    if (handle && rawId) {
      const normalized = handle.startsWith('@') ? handle : `@${handle}`;
      return `https://www.tiktok.com/${normalized}/video/${encodeURIComponent(rawId)}`;
    }
    return 'https://www.tiktok.com/tiktokstudio/content';
  }
  if (platform === 'instagram') {
    if (trimmed.startsWith('ig_sched_')) {
      return 'https://www.instagram.com/scheduled_content/';
    }
    const rawId = trimmed.startsWith('ig_') ? trimmed.slice(3) : trimmed;
    if (!rawId) return 'https://www.instagram.com/';
    const segment = contentType === 'post' ? 'p' : 'reel';
    return `https://www.instagram.com/${segment}/${encodeURIComponent(rawId)}/`;
  }
  return `https://www.youtube.com/watch?v=${encodeURIComponent(trimmed)}`;
}

export function getPlatformOpenLabel(platform?: PlatformType): 'YouTube' | 'TikTok' | 'Instagram' {
  if (platform === 'tiktok') return 'TikTok';
  if (platform === 'instagram') return 'Instagram';
  return 'YouTube';
}

export function getContentTypeLabel(
  contentType: string,
  platform?: PlatformType,
): string {
  if (platform === 'instagram') {
    return contentType === 'post' ? 'Post' : 'Reel';
  }
  if (platform === 'tiktok') {
    return 'TikTok';
  }
  if (contentType === 'post') return 'Post';
  return contentType === 'short' ? 'Short' : 'Long';
}

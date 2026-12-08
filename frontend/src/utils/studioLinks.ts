const STUDIO_COMMENTS_ALL_FILTER =
  '%5B%7B%22isDisabled%22%3Afalse%2C%22isPinned%22%3Atrue%2C%22name%22%3A%22SORT_BY%22%2C%22value%22%3A%22SORT_BY_MOST_RELEVANT%22%7D%5D';

export function getStudioCommentUrl(videoId: string | null | undefined): string {
  const trimmed = videoId?.trim();
  if (!trimmed) {
    return 'https://studio.youtube.com';
  }
  return `https://studio.youtube.com/video/${encodeURIComponent(trimmed)}/comments/inbox?filter=${STUDIO_COMMENTS_ALL_FILTER}`;
}

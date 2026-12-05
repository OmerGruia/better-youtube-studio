export function scrollToTop(prefersReducedMotion: boolean): void {
  if (typeof window === 'undefined') return;
  window.scrollTo({
    top: 0,
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
  });
}

/**
 * Client-side SPA navigation helper unifying History pushState + popstate broadcast.
 */
export function navigateTo(path: string): void {
  if (typeof window !== 'undefined') {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

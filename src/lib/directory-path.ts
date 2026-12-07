/**
 * `target` resolved, dot segments included, if it is one of the directory's
 * pages, so a redirect never leaves the site.
 */
export function directoryPath(target: string): string | undefined {
  const base = "http://natel.invalid";
  let url: URL;
  try {
    url = new URL(target, base);
  } catch {
    return undefined;
  }
  if (url.origin !== base || !/^\/(?:contacts|settings)(?:\/|$)/.test(url.pathname))
    return undefined;
  return url.pathname + url.search + url.hash;
}

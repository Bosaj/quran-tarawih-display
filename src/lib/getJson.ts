/**
 * Reads a file of the app, and keeps trying while the network is down. A screen on the mosque's network has
 * nobody in front of it to reload the page.
 */
export async function getJson<T>(path: string, wanted: () => boolean = () => true): Promise<T | null> {
  while (wanted()) {
    try {
      const r = await fetch(path)
      if (r.ok) return (await r.json()) as T
    } catch {
      /* network down, or an incomplete answer */
    }
    await new Promise((next) => setTimeout(next, 2000))
  }
  return null
}

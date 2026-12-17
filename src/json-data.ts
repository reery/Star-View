const early = new Map<string, Promise<Response>>()

/** Starts a first visit's data downloads while the app's scripts still load (a preload link would download twice in WebKit). */
export function fetchEarly(urls: readonly string[]): void {
  for (const url of urls) {
    const response = fetch(url)
    response.catch(() => {})
    early.set(url, response)
  }
}

/** The early request for a URL, used once so a retry fetches again. */
export function fetchData(url: string): Promise<Response> {
  const response = early.get(url)
  early.delete(url)
  return response ?? fetch(url)
}

/** Data requests can be retried without the browser retaining a failed module import. */
export async function loadJsonData<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load data (${response.status}).`)
  return response.json() as Promise<T>
}

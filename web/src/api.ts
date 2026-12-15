/** Sends a request and returns the JSON reply, or throws an Error with a message fit to show. */
export async function send<T = { ok: true }>(method: 'POST' | 'PUT', url: string, body?: object): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('No connection. Check your internet and try again.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.')
  return data
}

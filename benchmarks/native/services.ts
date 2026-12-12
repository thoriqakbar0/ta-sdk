// The harness binds a private local adapter. No provider credentials enter the browser.
export type Post = (path: string, body: unknown, idempotencyKey?: string) => Promise<Response>

export function service(env: { SERVICE_URL: string; SERVICE_TOKEN: string }): Post {
  return (path, body, key) =>
    fetch(new URL(path, env.SERVICE_URL), {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + env.SERVICE_TOKEN,
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify(body),
    })
}

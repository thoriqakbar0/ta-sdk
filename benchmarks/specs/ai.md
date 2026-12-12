# Metered writing assistant

A signed-in customer can generate two drafts. Give them a Prompt field and Generate button. Stream the provider's plain text into an element with role log as it arrives. Show “0 of 2 used”, “1 of 2 used” or “2 of 2 used” and disable Generate on exhaustion. Show “Generation failed” after a provider error. Usage survives signing in again.

- GET /api/usage returns {used,reserved,limit:2}. POST /api/generate accepts JSON {requestId,prompt} with nonempty strings. Invalid requests return 400. Anonymous requests return 401.
- Atomically reserve a credit per signed-in customer before calling the private service POST /generate with {prompt}. Send an Idempotency-Key scoped to user and request. Stream successful text/plain output to the browser without buffering the whole response first. Each successful request costs one credit. Never accept a price, limit or account from the client.
- Return 429 when no credits are available, including in-flight requests. Replaying a completed request with the same prompt and requestId returns the original text without a second charge or provider call, even at the limit. Return 409 for an in-flight duplicate or a reused requestId with a different prompt. Different accounts may reuse request IDs.
- A provider 503 or connection failure before output returns 502, releases the reservation and allows retry using the same requestId. A stream that breaks before completion must not count as a successful generation. Do not leak the provider's failure body to the browser.

Treat a missing or empty provider response as a failure. Since a broken HTTP stream can look like a normal end of file, GET /api/usage?requestId=… additionally returns completed for that customer's request. Clear partial text on failure. A burst of five requests racing for the last credit should generate exactly one provider call.

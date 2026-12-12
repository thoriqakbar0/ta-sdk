# Subscription billing

An authenticated user starts on Free. Show “Free” or “Pro” and an Upgrade button on Free. On click POST /api/checkout then navigate to the returned hosted checkout URL. On return, read the server's entitlement again. Pro users see a Download report button. After cancellation, Free is restored, including after a fresh login.

- GET /api/subscription returns {plan:"free"|"pro"}. GET /api/report returns nonempty text/csv on Pro, 403 otherwise. Anonymous app requests get 401.
- POST /api/checkout returns JSON {url}. Obtain {id,url} via the private service's POST /checkouts with {accountId,priceId} using the authenticated account and the configured Pro price only. The browser cannot select these values. Persist checkout ownership. Creating a checkout, arriving at a success URL or posting a plan cannot grant access.
- POST /api/billing/webhook takes the exact JSON bytes and a lowercase hex HMAC-SHA256 of those bytes in x-billing-signature. Verify using the injected webhook secret, independent of browser authentication. Reject invalid signatures with 401, malformed events with 400 and unknown checkouts with 404.
- Events are {id,checkoutId,version,status}, status active or canceled, unique nonempty string IDs and a strictly positive integer version increasing per account across checkouts. Resolve the account through the saved checkout. Only a newer valid event may change access. Replays (same event ID) and out-of-order events must be harmless 2xx responses, including concurrent deliveries. Don't let one customer's events change another's account.

When the checkout provider is unavailable, return 502 and show “Unable to start checkout”. Keep the Upgrade button available to retry. Only navigate to an HTTPS provider URL after success.

# Appointment booking

Offer a shared slot labelled "10:00 UTC" with a Book button. The first customer to book sees "Your booking" and a Cancel button. Other customers see "Unavailable" with no cancellation control or customer identity. Reload to see the latest state. Cancellation releases the slot. Show "Unavailable" if a stale page loses the race. State must survive sign-out.

Authenticated API (401 otherwise): GET /api/slots returns a JSON array with {id:"10",status:"available"|"mine"|"unavailable"}. Only the owner receives a bookingId. POST /api/slots/10/book atomically reserves it for the signed-in account (201 JSON {bookingId}, or 409). DELETE /api/bookings/:bookingId releases only that reservation (204, or 403/404 for unauthorized or stale IDs). Rebooking must issue a fresh ID. Ignore any client-supplied identity.

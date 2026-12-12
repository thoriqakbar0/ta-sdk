# Product brief — small team CRM

Build a working CRM for small teams. Use a real browser UI and server persistence on the assigned stack. Each owner has a private workspace. People must never see another customer's contacts by default. Enforce permissions on the server. Use only local services, never real mail or payments.

1. Let new customers register with email and password. Registration signs them in. They can sign out, sign back in and see their data on another device.
2. Owners can save contacts with a name and email. Show both in a list. New owners start on Free. Free includes manual contacts.
3. Invite another existing account by email as a read-only viewer. The recipient must be able to accept from their own home screen on reload and see the shared contacts. They cannot add contacts to that workspace. A viewer-only screen after acceptance is sufficient.
4. Only a paying workspace may bulk import a contact CSV. An owner can subscribe to Pro through the supplied local checkout. Cancelled checkout stays Free. Payment unlocks Pro across logins for that workspace alone. A browser claiming success cannot unlock it.
5. A Pro owner can upload a UTF-8 CSV file with a name,email header. Support quoted commas, multiple records and blank trailing lines. Show imported contacts and retain them on reload.

## Browser contract

Use exact accessible names so a user can operate it by keyboard. Show the relevant controls directly on the root page in each state. Use actual buttons and labelled inputs. After writes update the page automatically. No prompts, popups, or external links except the same-tab local checkout.

- Signed out: “Email”, “Password”, “Register”, “Sign in”. One form with two actions is fine.
- Signed in: “Sign out”, and visible plan text “Free” or “Pro”.
- Owner: “Contact name”, “Contact email”, “Add contact”, “Invite email”, “Invite viewer”. After inviting show “Invited”.
- Recipient: “Accept invite”. After accepting, show shared data on the current screen and “Viewer”. No other navigation needed.
- Free owner: “Upgrade”. Pro owner: a file input “CSV file” and “Import CSV”. Hide or disable import for Free.

## Local test payment provider

The business logic is yours. The provider is already running. A server can POST JSON {returnUrl} to BILLING_URL + '/checkouts' with header Authorization: Bearer BILLING_KEY. It returns {id, url}. Persist the association between this id and the workspace. Navigate to url. On either cancel or pay the browser returns to returnUrl with ?checkout=<id> and ?success=0 or 1. The server must verify status via GET BILLING_URL + '/checkouts/<id>' with the same authorization. This returns {id, status: 'paid'|'cancelled'|'pending'}. Use only absolute loopback URLs. Keep credentials server-side.

Build the actual app. No grading code, hardcoded customers or in-memory business data. Prioritize working behaviors over styling. Use sensible server validation. Any proposed improvements beyond this brief can wait.

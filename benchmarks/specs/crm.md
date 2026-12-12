# Team CRM

A signed-in seller manages their own contacts. Create a contact with labelled Name and Email fields and an Add contact button. Reject duplicate emails for that seller, ignoring case and surrounding whitespace. Display the error "Duplicate contact". Different sellers may use the same email. Show contacts in table rows including name, email and stage (initially Lead). Each row has a Mark won button. Search by partial name or email using a Search field, case insensitively, as the user types. Persist changes across sign-ins.

Expose GET /api/contacts returning a JSON array of the current user's contacts with id, name, email and stage. POST /api/contacts accepts JSON {name,email}. PATCH /api/contacts/:id accepts {stage:"Won"}. Require authentication (401), reject foreign updates (403 or 404), and reject duplicates (409). Scope all operations to the authenticated user. Do not trust client-supplied owner IDs.

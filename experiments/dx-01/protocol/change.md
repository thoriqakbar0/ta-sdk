# Maintenance request

Customers found duplicates. Keep all existing data and the original app behaviors. Treat contact email as unique per workspace, ignoring surrounding whitespace and case. A second manual add must leave the original unchanged and display “Duplicate contact”. An import containing existing or repeated addresses must skip those rows, keep the first value, and still save new rows. Another workspace may reuse the same email. Enforce this in the backend, including two concurrent writes. Do not force customers to reset their data.

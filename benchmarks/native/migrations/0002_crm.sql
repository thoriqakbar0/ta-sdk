CREATE TABLE contacts (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'Lead' CHECK (stage IN ('Lead', 'Won')));
CREATE UNIQUE INDEX contacts_owner_email ON contacts(owner_id, email);

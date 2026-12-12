CREATE TABLE billing_checkouts (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL
);
CREATE TABLE billing_events (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'canceled'))
);
CREATE TABLE billing_subscriptions (
  account_id TEXT PRIMARY KEY NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'canceled'))
);

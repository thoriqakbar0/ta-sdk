CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES user(id),
  user_id TEXT NOT NULL REFERENCES user(id),
  role TEXT NOT NULL CHECK(role IN ('editor', 'viewer')),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE contacts (
  workspace_id TEXT NOT NULL REFERENCES user(id),
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (workspace_id, email)
);

CREATE TABLE ai_generations (
  user_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed')),
  output TEXT,
  PRIMARY KEY (user_id, request_id)
);

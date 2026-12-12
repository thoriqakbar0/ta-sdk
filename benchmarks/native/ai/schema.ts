import { sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { primaryKey } from 'drizzle-orm/sqlite-core'

export const generations = sqliteTable(
  'ai_generations',
  {
    userId: text('user_id').notNull(),
    requestId: text('request_id').notNull(),
    prompt: text('prompt').notNull(),
    status: text('status', { enum: ['pending', 'completed'] }).notNull(),
    output: text('output'),
  },
  (table) => [primaryKey({ columns: [table.userId, table.requestId] })],
)

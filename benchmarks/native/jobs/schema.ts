import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const jobs = sqliteTable(
  'report_jobs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    requestId: text('request_id').notNull(),
    title: text('title').notNull(),
    status: text('status', { enum: ['queued', 'completed', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    generation: integer('generation').notNull().default(1),
  },
  (table) => [uniqueIndex('report_jobs_user_request').on(table.userId, table.requestId)],
)

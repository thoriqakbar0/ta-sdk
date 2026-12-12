import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const billingCheckouts = sqliteTable('billing_checkouts', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
})
export const billingEvents = sqliteTable('billing_events', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  version: integer('version').notNull(),
  status: text('status').notNull(),
})
export const billingSubscriptions = sqliteTable('billing_subscriptions', {
  accountId: text('account_id').primaryKey(),
  version: integer('version').notNull(),
  status: text('status').notNull(),
})

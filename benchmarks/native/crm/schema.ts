import { sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const contacts = sqliteTable('contacts', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  stage: text('stage', { enum: ['Lead', 'Won'] }).notNull().default('Lead'),
}, (table) => [uniqueIndex('contacts_owner_email').on(table.ownerId, table.email)]);

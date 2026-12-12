import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const bookings = sqliteTable('bookings', {
  slotId: text('slot_id').primaryKey(),
  id: text('id').notNull().unique(),
  userId: text('user_id').notNull(),
});

import { type Kysely, sql } from 'kysely'

export async function up(db: Kysely<unknown>) {
  // Names are spelled the American way from here on. What earlier versions stored under the old spelling takes the new one.
  await sql`update invitations set ended = 'canceled' where ended = 'cancelled'`.execute(db)
  await sql`update activity set action = 'invitation_canceled' where action = 'invitation_cancelled'`.execute(db)
  await sql`update activity set action = 'password_link_canceled' where action = 'password_link_cancelled'`.execute(db)
}

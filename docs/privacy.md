# Privacy — user data

What the bot stores about people, and how to delete it when someone asks. Users see a summary with
`/privacidad` (`/privacitat`, `/privacy`); requests arrive at the `contactEmail` in the public config.

## What is stored

| Data                                                 | Table               | Notes                                    |
| ---------------------------------------------------- | ------------------- | ---------------------------------------- |
| Telegram chat id → internal UUID                     | `user_identities`   | The only link to a Telegram account      |
| Internal UUID, language, first and last seen        | `users`             |                                          |
| Searches: station/line ids, date, internal UUID      | `analytics_events`  | No free text, no names                   |
| Registration and language changes (`user.registered`, `user.language_changed`): language, internal UUID | `domain_events` | `aggregate_type = 'user'` |
| Text users type, with the internal UUID              | Container logs      | Rotated (3 × 10 MB), gone on redeploy    |

Not stored: names, usernames, phone numbers (dropped in migration `0016`). Groups are disabled in
BotFather (`/setjoingroups` → Disable) for every bot, so the chat id is always one person's.

## Deleting a user

There is no self-service delete; requests are handled by hand.

1. **Get the user code.** `/privacidad` shows each person their internal UUID and asks them to
   include it in the email. If it's missing, reply asking them to send `/privacidad` to the bot
   and copy the code. Only that person sees it in their own chat, so it also shows the request is
   theirs. Don't try to identify people from their searches.
2. **Run, in that environment's database** (DataGrip over the SSH tunnel, see
   [infrastructure.md](./infrastructure.md)):

```sql
BEGIN;

-- Check the code exists before deleting anything
SELECT id, first_seen_at, last_seen_at FROM users WHERE id = '<UUID>';

-- Keep the stats, drop the link to the person
-- The UUID is also copied into each event's JSON body
UPDATE analytics_events SET user_id = NULL, body = body - 'userId' WHERE user_id = '<UUID>';
UPDATE domain_events SET aggregate_id = NULL, body = body - 'aggregateId' - 'userId'
WHERE aggregate_type = 'user' AND aggregate_id = '<UUID>';

-- The identity goes with it (ON DELETE CASCADE)
DELETE FROM users WHERE id = '<UUID>';

COMMIT;
```

3. **Reply** confirming the deletion. Backups still hold the user until they expire: 7 days on the
   server, 30 days in R2 (see [infrastructure.md](./infrastructure.md#backups)).

If the person writes to the bot again, they come back as a new user with a new UUID.

The UUID is a label, not a credential: never accept it as proof of identity in an API or web
endpoint (only after a real login).

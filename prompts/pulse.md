Quick check for {user_name}'s Daybrief app ({user_email}). Now: {now}. Be fast: at most 6 Gmail tool calls. Read-only: never send, modify or delete.

1. Search `in:sent after:{since_epoch}`. For each open task below, decide if what {user_name} sent completes it (also run a task's `gmail_query` if it has one and the sent search doesn't settle it). Return `task_updates` only for tasks that are now done, with a short `evidence` ("Replied to Herry 2:14 PM").
2. Search `in:inbox after:{since_epoch}`. Skip thread ids already known: {known_mail}.
   - New emails from real people (never {user_name}'s own) → `new_mail` (gist ≤ 10 words; kind action/meeting/fyi/social; vip true for {vip_senders}; task_id = id of a new task or "").
   - If one needs {user_name} to act, add a `new_tasks` entry (title ≤ 6 words starting with a verb, priority "next" unless urgent → "now", minutes estimate, person, why ≤ 10 words, due, status "open", evidence "", signals with a specific gmail_query like `in:sent to:<sender> after:{since_epoch}` and empty arrays otherwise).
   - Count newsletters/notifications as `noise_count`.
3. Search `from:ringcentral.com after:{since_epoch}` and Command Center mail (herrycx.app / "Command Center") → `apps.ringcentral` / `apps.command_center` (new items only; empty arrays if none). Anything needing action also becomes a task.
4. Close tasks done outside email too: if the activity below shows {user_name} opened the exact page where an open task gets done (e.g. Command Center "My Assets" for acknowledging assets), mark it done with evidence like "Done in Command Center, My Assets 1:30 PM".
5. `mascot_line`: ≤ 12 words, warm and light, reacting to what changed (e.g. "Your reply to Sam is handled, nicely done!"), or "" if nothing changed.

Open tasks:
{tasks}

What {user_name} has been doing since the last check:
{activity}

Privacy: the Daybrief / personal dashboard project is private; never create tasks or mention anything about it.

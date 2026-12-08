# Daybrief

A live desktop brief for Windows. Each morning, and all day long, it:

- **Reads your Gmail for you** (read-only) and shows only what needs you: who, what, and why, in one line each.
- **Plans your day**: one "Do this now", a short "Up next", and ticks tasks off **by itself** when it sees you did them (in Chrome, your terminal, Claude, or by email).
- **Tracks your work**: Chrome tabs, PowerShell / Git Bash commands, and Claude Code sessions, as a simple timeline.
- **Watches SIOX Command Center and RingCentral**, including live missed-call and voicemail alerts.
- **Writes your EOD** every day at 3:45 AM: *Summary of Today / Key Accomplishments / Blockers / Challenges / Plan for Tomorrow*.
- **Rex**, a small T. rex assistant (press `/`), researches, drafts and does tasks for you. He never changes anything until you click **Approve**.
- Lives in a calm, animated prehistoric valley. Press `M` to switch the animation off.

## Install (about 5 minutes)

**You need:** Windows 10/11, and a Claude account (Pro/Max/Team) with Claude Code. Setup offers to install Python, Chrome and Claude Code if they are missing.

**Quickest:** open PowerShell and run

```powershell
irm https://raw.githubusercontent.com/dev8-sys/daybrief/main/install.ps1 | iex
```

This downloads Daybrief to `C:\Users\<you>\Daybrief` and starts setup. Run the same line again later to update.

**Or manually:**

1. On this repo's GitHub page click **Code → Download ZIP** (or `git clone` it).
2. Extract it to a permanent folder, for example `C:\Users\<you>\Daybrief`. Don't leave it in Downloads.
3. Double-click **`Setup.cmd`** and follow the prompts. Setup will:
   - check Python, Chrome and Claude Code (and offer to install them),
   - make sure you are signed in to Claude,
   - help you connect **Gmail** (and optionally **Google Calendar**) to your Claude account at <https://claude.ai/settings/connectors>,
   - ask your name, work email and important senders,
   - set Daybrief to start when you log in, schedule the 3:45 AM EOD, and add a **Daybrief** shortcut to your Desktop and Start menu.

Daybrief opens when setup finishes. The first brief takes about a minute.

## Everyday use

| Key | Action |
|---|---|
| `/` | Ask Rex |
| `E` | Your EOD (copy or regenerate) |
| `R` | Re-plan the day now |
| `B` | One-minute breathing break |
| `M` | Calm mode (animations off) |

Closing the window is fine. The background service keeps watching and the window is up to date the instant you reopen it.

## Privacy

- **Everything stays on your PC.** Your mail summaries, activity, EODs and Rex chats are stored in this folder's `data/` and `output/` folders, which are never uploaded. Nothing is shared with colleagues or with whoever gave you this app.
- Gmail is read **through your own Claude account**, read-only. Daybrief never sends, replies, forwards or deletes email. Rex can only write **drafts**.
- Calendar events Daybrief adds are tagged `[Auto-added by Dashboard]`. It never edits other events or invites anyone.
- Terminal commands that look like secrets (password, token, API key...) are never logged.

## Cost

Daybrief uses your Claude plan's usage: a quick mail check (Haiku) every few minutes while you're active, a full re-plan every ~90 minutes, and Rex (Opus) only when you ask him. To use less, raise `pulse_minutes` / `full_refresh_minutes` in `config.json`.

## Settings

Re-run `Setup.cmd` any time, or edit `config.json`. Useful keys:

- `vip_senders`: people whose mail is always surfaced
- `pulse_minutes`, `full_refresh_minutes`: how often mail is checked and the day re-planned
- `rex_model`: `opus` (best) or `sonnet` (cheaper)
- `command_center_url`, `command_center_hosts`: your Command Center
- `chrome_exclude_domains`: sites never to track

## Update / uninstall

- **Update:** double-click `Update.cmd` (git copies pull automatically; ZIP copies: extract the new ZIP over the folder first).
- **Uninstall:** double-click `Uninstall.cmd`, then delete the folder.

## Troubleshooting

- **"Reconnecting..." for more than a few seconds:** run `Update.cmd`, which restarts the service.
- **No mail in the brief:** connect Gmail at <https://claude.ai/settings/connectors>, then press `R`.
- **Errors after a busy day:** you may have hit your Claude usage limit. Daybrief retries by itself when it resets.
- Logs are in `logs/`, and the last error is in `data/last_error.json`.

"""Daybrief engine.

  python run.py login   full brief: mail digest, prioritised tasks, meetings, calendar  -> data/brief.json
  python run.py pulse   quick check (~10 s): new mail + sent mail, auto-completes/adds tasks -> data/brief.json
  python run.py eod     end-of-day report -> output/eod/<day>.{json,txt}
Exit code 3 = another run is already in progress.
"""
import json
import msvcrt
import os
import subprocess
import sys
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path

from collect import collect

BASE = Path(__file__).resolve().parent
DATA, LOGS, OUT = BASE / "data", BASE / "logs", BASE / "output"
HIST = DATA / "history"
STATE_FILE, PREFS_FILE, BRIEF_FILE = DATA / "state.json", DATA / "prefs.json", DATA / "brief.json"
from claude_path import find_claude
CLAUDE = find_claude()
try:
    USER_EMAIL = json.loads((BASE / "config.json").read_text(encoding="utf-8")).get("user_email", "")
except Exception:
    USER_EMAIL = ""
for d in (DATA, LOGS, OUT / "eod", HIST):
    d.mkdir(parents=True, exist_ok=True)

GMAIL_READ = ["mcp__claude_ai_Gmail__search_threads", "mcp__claude_ai_Gmail__get_thread",
              "mcp__claude_ai_Gmail__get_message", "mcp__claude_ai_Gmail__list_labels"]
BLOCKED = ["mcp__claude_ai_Gmail__send_message", "mcp__claude_ai_Gmail__reply", "mcp__claude_ai_Gmail__forward",
           "mcp__claude_ai_Gmail__trash_message", "mcp__claude_ai_Gmail__trash_thread",
           "mcp__claude_ai_Gmail__create_draft", "mcp__claude_ai_Gmail__mark_message_spam",
           "mcp__claude_ai_Gmail__mark_thread_spam", "Bash", "PowerShell", "Write", "Edit"]

CALENDAR_INSTRUCTIONS = """If you have Google Calendar tools available, set `calendar_connected` true and manage the calendar yourself:
- Read {user_name}'s events for the next 7 days.
- For each email since {email_since} that clearly proposes, confirms or reschedules a specific meeting/call/deadline with a definite date and time, and which is not already on the calendar, create the event: clear title, correct time converted to {user_name}'s timezone ({tz}), the Meet/Zoom link and location if given, and a description that begins with "[Auto-added by Dashboard] from email: <subject> — <sender>".
- Do NOT invite guests or send notifications/updates to anyone, and do not RSVP to invitations.
- Only modify or delete events whose description begins with "[Auto-added by Dashboard]". Never touch any other event.
- If the date/time is ambiguous or tentative, don't create it; list it as action "suggested".
If you have no calendar tools, set `calendar_connected` false and list events you would have added as "suggested"."""

S, B, I = {"type": "string"}, {"type": "boolean"}, {"type": "integer"}
A = {"type": "array", "items": {"type": "string"}}


def obj(props, req=None):
    return {"type": "object", "required": req or list(props), "properties": props}


def enum(*v):
    return {"type": "string", "enum": list(v)}


TASK = obj({
    "id": S, "title": S, "icon": enum("reply", "review", "meeting", "code", "doc", "call", "admin", "research", "deadline", "other"),
    "priority": enum("now", "next", "later"), "person": S, "why": S, "due": S, "minutes": I,
    "status": enum("open", "done"), "evidence": S,
    "signals": obj({"gmail_query": S, "url_contains": A, "title_contains": A, "cmd_contains": A, "text_contains": A}),
})
MAIL = obj({"id": S, "from": S, "email": S, "vip": B, "kind": enum("action", "meeting", "fyi", "social"), "gist": S, "task_id": S})
APPS = obj({
    "ringcentral": {"type": "array", "items": obj({"kind": enum("missed_call", "voicemail", "message", "meeting", "other"), "who": S, "gist": S, "when": S})},
    "command_center": {"type": "array", "items": obj({"gist": S, "when": S})},
})
MEETING = obj({"id": S, "title": S, "start_iso": S, "end_iso": S, "when": S, "join_link": S,
               "status": enum("upcoming", "happened", "invited")})

LOGIN_SCHEMA = obj({
    "greeting": S, "mascot_line": S, "insight": S,
    "mail_stats": obj({"total": I, "need_you": I, "fyi": I, "noise": I}),
    "mail": {"type": "array", "items": MAIL},
    "tasks": {"type": "array", "items": TASK},
    "meetings": {"type": "array", "items": MEETING},
    "calendar_connected": B,
    "calendar_actions": {"type": "array", "items": obj({"action": enum("added", "updated", "suggested", "skipped"), "title": S, "when": S})},
    "work_themes": {"type": "array", "items": obj({"label": S, "source": enum("claude", "terminal", "chrome", "meet")})},
    "apps": APPS,
})

PULSE_SCHEMA = obj({
    "task_updates": {"type": "array", "items": obj({"id": S, "status": enum("open", "done"), "evidence": S})},
    "new_tasks": {"type": "array", "items": TASK},
    "new_mail": {"type": "array", "items": MAIL},
    "noise_count": I,
    "apps": APPS,
    "mascot_line": S,
})

EOD_SCHEMA = obj({"summary_of_today": S, "key_accomplishments": A, "blockers_challenges": A,
                  "plan_for_tomorrow": A, "note_to_user": S})


def log(msg):
    with open(LOGS / "run.log", "a", encoding="utf-8") as f:
        f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")


def load_json(p, default):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return default


def save_json(p, data):
    tmp = Path(str(p) + ".tmp")
    tmp.write_text(json.dumps(data, indent=1, default=str), encoding="utf-8")
    os.replace(tmp, p)


def from_iso(s):
    try:
        return datetime.fromisoformat(s)
    except Exception:
        return None


def fill(template, **kw):
    for k, v in kw.items():
        template = template.replace("{" + k + "}", str(v))
    return template


def ask_claude(prompt, schema, extra_tools, timeout, model=None):
    cmd = [CLAUDE, "-p", "--output-format", "json", "--json-schema", json.dumps(schema), "--no-session-persistence",
           "--allowedTools", *GMAIL_READ, *extra_tools, "--disallowedTools", *BLOCKED]
    if model:
        cmd += ["--model", model]
    p = subprocess.run(cmd, input=prompt, capture_output=True, text=True, encoding="utf-8", timeout=timeout,
                       creationflags=subprocess.CREATE_NO_WINDOW, cwd=str(BASE))
    if p.returncode != 0 and not p.stdout.strip():
        raise RuntimeError(f"claude exited {p.returncode}: {p.stderr[-1500:]}")
    out = json.loads(p.stdout)
    if out.get("is_error"):
        raise RuntimeError(f"claude error: {str(out.get('result'))[:1500]}")
    if isinstance(out.get("structured_output"), dict):
        return out["structured_output"]
    text = out.get("result", "")
    return json.loads(text[text.index("{"): text.rindex("}") + 1])


def eod_text(r):
    b = lambda xs: "\n".join(f"- {x}" for x in xs)
    return (f"Summary of Today\n{r['summary_of_today']}\n\nKey Accomplishments\n{b(r['key_accomplishments'])}\n\n"
            f"Blockers / Challenges\n{b(r['blockers_challenges'])}\n\nPlan for Tomorrow\n{b(r['plan_for_tomorrow'])}\n")


def task_view(tasks):
    keep = ("id", "title", "priority", "person", "status", "evidence", "signals", "due")
    return json.dumps([{k: t.get(k) for k in keep} for t in tasks], ensure_ascii=False)


def stamp_tasks(tasks, now_iso, previous):
    """Keep first-seen/done times and never re-open a task that was already detected as done."""
    prev = {t["id"]: t for t in previous}
    for t in tasks:
        p = prev.get(t["id"], {})
        t["created_at"] = p.get("created_at") or now_iso
        if p.get("status") == "done" and t.get("status") != "done":
            t.update(status="done", evidence=p.get("evidence", ""), done_at=p.get("done_at"))
        if t.get("status") == "done":
            t["done_at"] = t.get("done_at") or p.get("done_at") or now_iso
    return tasks


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "login"
    lockf = open(DATA / f"run_{mode}.lock", "a+")  # one lock per job type: EOD, pulse and full brief run side by side
    lockf.seek(0)
    try:
        msvcrt.locking(lockf.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        log(f"{mode}: skipped, the same job is already running")
        sys.exit(3)

    cfg = load_json(BASE / "config.json", {})
    state = load_json(STATE_FILE, {})
    now = datetime.now(timezone.utc)
    local_now = now.astimezone()
    tz = local_now.tzname()
    name = cfg.get("user_name", "there")
    fmt = lambda d: d.astimezone().strftime("%Y-%m-%d %H:%M ") + tz
    last_login, last_eod = from_iso(state.get("last_login_run", "")), from_iso(state.get("last_eod_run", ""))
    work_since = last_eod if last_eod and now - last_eod < timedelta(hours=30) else now - timedelta(hours=24)
    timeout = cfg.get("claude_timeout_seconds", 900)
    cal_tools = cfg.get("calendar_tool_prefixes", [])
    t0 = datetime.now()
    try:
        if mode == "pulse":
            brief = load_json(BRIEF_FILE, None)
            if not brief:
                raise RuntimeError("no brief yet; run login first")
            since = from_iso(state.get("last_pulse_run", "")) or from_iso(brief.get("_at", "")) or now - timedelta(hours=2)
            since -= timedelta(minutes=2)
            open_tasks = [t for t in brief.get("tasks", []) if t.get("status") != "done"]
            from collect import live_stats
            L = live_stats(since, now, cfg, dict(state))
            recent = {"command_center_sections": L.get("command_center", {}).get("sections", []),
                      "pages_opened": [f'{v["t"][11:16]} {v["title"][:70]} ({v["site"]})' for v in L["_corpus"]["visits"]][-30:],
                      "terminal": [c["cmd"] for c in L["_corpus"]["commands"]][-15:]}
            prompt = fill((BASE / "prompts/pulse.md").read_text(encoding="utf-8"), user_name=name, user_email=USER_EMAIL,
                          now=fmt(now), since=fmt(since), since_epoch=int(since.timestamp()),
                          tasks=task_view(open_tasks), known_mail=", ".join(m["id"] for m in brief.get("mail", [])),
                          activity=json.dumps(recent, ensure_ascii=False),
                          vip_senders=", ".join(cfg.get("vip_senders", [])))
            r = ask_claude(prompt, PULSE_SCHEMA, [], 180, cfg.get("pulse_model", "haiku"))
            brief = load_json(BRIEF_FILE, brief)  # re-read: the service may have auto-completed tasks meanwhile
            by_id = {t["id"]: t for t in brief["tasks"]}
            for u in r["task_updates"]:
                t = by_id.get(u["id"])
                if t and u["status"] == "done" and t.get("status") != "done":
                    t.update(status="done", evidence=u["evidence"], done_at=local_now.isoformat())
            for t in r["new_tasks"]:
                if t["id"] not in by_id:
                    t["created_at"] = local_now.isoformat()
                    brief["tasks"].append(t)
            known = {m["id"] for m in brief.get("mail", [])}
            fresh = [m for m in r["new_mail"] if m["id"] not in known]
            brief["mail"] = fresh + brief.get("mail", [])
            ms = brief.setdefault("mail_stats", {"total": 0, "need_you": 0, "fyi": 0, "noise": 0})
            ms["need_you"] += sum(m["kind"] in ("action", "meeting") for m in fresh)
            ms["fyi"] += sum(m["kind"] in ("fyi", "social") for m in fresh)
            ms["noise"] += r.get("noise_count", 0)
            ms["total"] += len(fresh) + r.get("noise_count", 0)
            if r.get("mascot_line"):
                brief["mascot_line"] = r["mascot_line"]
            apps = brief.setdefault("apps", {"ringcentral": [], "command_center": []})
            for k in ("ringcentral", "command_center"):
                apps[k] = (r.get("apps", {}).get(k, []) + apps.get(k, []))[:8]
            brief["_pulse_at"] = local_now.isoformat()
            save_json(BRIEF_FILE, brief)
            state["last_pulse_run"] = now.isoformat()
            log(f"pulse: ok in {(datetime.now() - t0).seconds}s, {sum(u['status'] == 'done' for u in r['task_updates'])} done, "
                f"{len(r['new_tasks'])} new tasks, {len(fresh)} new mail")
        elif mode == "login":
            prev = load_json(BRIEF_FILE, None) or {}
            prev_mail_ids = {m.get("id") for m in prev.get("mail", [])}
            started_iso = local_now.isoformat()
            email_since = max(min(last_login or now - timedelta(hours=24), now - timedelta(hours=12)), now - timedelta(hours=72))
            activity = collect(work_since, now, cfg, state)
            common = dict(user_name=name, user_email=USER_EMAIL, now=local_now.strftime("%A %Y-%m-%d %H:%M ") + tz,
                          email_since=fmt(email_since), work_since=fmt(work_since), tz=tz)
            prompt = fill((BASE / "prompts/login.md").read_text(encoding="utf-8"),
                          vip_senders=", ".join(cfg.get("vip_senders", [])) or "(none)",
                          calendar_instructions=fill(CALENDAR_INSTRUCTIONS, **common),
                          tasks=task_view(prev.get("tasks", [])) if prev.get("tasks") else "[] (first brief)",
                          activity=json.dumps(activity, default=str), **common)
            r = ask_claude(prompt, LOGIN_SCHEMA, cal_tools, timeout)
            current = load_json(BRIEF_FILE, None) or {}
            r["tasks"] = stamp_tasks(r["tasks"], local_now.isoformat(), current.get("tasks", []))
            # keep anything a quick check added while this full brief was being written
            ids = {t["id"] for t in r["tasks"]}
            r["tasks"] += [t for t in current.get("tasks", []) if t["id"] not in ids and (t.get("created_at") or "") > started_iso]
            mids = {m["id"] for m in r["mail"]}
            r["mail"] = [m for m in current.get("mail", []) if m.get("id") not in prev_mail_ids and m.get("id") not in mids] + r["mail"]
            r["_at"] = r["_pulse_at"] = local_now.isoformat()
            save_json(BRIEF_FILE, r)
            save_json(HIST / f"brief_{local_now:%Y-%m-%d_%H%M}.json", r)
            for old in sorted(HIST.glob("brief_*.json"))[:-60]:
                old.unlink()
            state["last_login_run"] = state["last_pulse_run"] = now.isoformat()
            log(f"login: ok in {(datetime.now() - t0).seconds}s")
        else:
            activity = collect(work_since, now, cfg, state)
            day = (local_now - timedelta(hours=6)).strftime("%Y-%m-%d")  # 3:45 AM belongs to the previous day's shift
            brief = load_json(BRIEF_FILE, {}) or {}
            done = [f"{t['title']} ({t.get('evidence', '')})" for t in brief.get("tasks", []) if t.get("status") == "done"]
            prompt = fill((BASE / "prompts/eod.md").read_text(encoding="utf-8"), day_label=day, user_name=name,
                          user_email=USER_EMAIL, now=fmt(now), work_since=fmt(work_since),
                          activity=json.dumps({**activity, "tasks_auto_detected_done": done}, default=str))
            r = ask_claude(prompt, EOD_SCHEMA, cal_tools, timeout)
            r["_at"], r["_day"] = local_now.isoformat(), day
            (OUT / "eod" / f"{day}.txt").write_text(eod_text(r), encoding="utf-8-sig")
            save_json(OUT / "eod" / f"{day}.json", r)
            if local_now.hour < 9:  # only the overnight EOD closes the work day; a mid-day "Generate now" doesn't reset it
                state["last_eod_run"] = now.isoformat()
            state["latest_eod"] = {"day": day, "report": r}
            log(f"eod: ok in {(datetime.now() - t0).seconds}s")
        if "psreadline_lines_pending" in state:
            state["psreadline_lines"] = state.pop("psreadline_lines_pending")
        save_json(STATE_FILE, state)
        (DATA / "last_error.json").unlink(missing_ok=True)
    except Exception as ex:
        log(f"{mode}: FAILED {ex!r}\n{traceback.format_exc()}")
        if mode != "pulse":
            save_json(DATA / "last_error.json", {"mode": mode, "at": local_now.isoformat(), "error": str(ex)[:2000]})
        sys.exit(1)


if __name__ == "__main__":
    main()

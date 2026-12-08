"""Rex: the in-app T. rex assistant.

Two gears, so nothing happens without the user's say-so:
  think : Rex investigates with READ-ONLY tools (files, web, Gmail read) and either answers,
          or proposes a plan inside <approval>...</approval> and stops.
  do    : only after the user clicks Approve. Same session is resumed with working tools
          (shell, file edits, calendar, Gmail drafts). Sending/deleting mail stays blocked.
Runs headless `claude -p` with stream-json so the UI can show each step live.
"""
import json
import os
import re
import subprocess
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

BASE = Path(__file__).resolve().parent
DATA = BASE / "data"
STORE = DATA / "rex.json"
from claude_path import find_claude
CLAUDE = find_claude()
HOME = os.environ["USERPROFILE"]

GMAIL_READ = ["mcp__claude_ai_Gmail__search_threads", "mcp__claude_ai_Gmail__get_thread",
              "mcp__claude_ai_Gmail__get_message", "mcp__claude_ai_Gmail__list_labels",
              "mcp__claude_ai_Gmail__list_drafts", "mcp__claude_ai_Gmail__get_draft"]
THINK_TOOLS = ["Read", "Glob", "Grep", "WebSearch", "WebFetch", "TodoWrite", *GMAIL_READ]
DO_TOOLS = THINK_TOOLS + ["Bash", "PowerShell", "Edit", "Write", "NotebookEdit",
                          "mcp__claude_ai_Gmail__create_draft", "mcp__claude_ai_Gmail__update_draft",
                          "mcp__claude_ai_Gmail__create_label", "mcp__claude_ai_Gmail__label_thread",
                          "mcp__claude_ai_Gmail__label_message"]
NEVER = ["mcp__claude_ai_Gmail__send_message", "mcp__claude_ai_Gmail__reply", "mcp__claude_ai_Gmail__forward",
         "mcp__claude_ai_Gmail__trash_message", "mcp__claude_ai_Gmail__trash_thread",
         "mcp__claude_ai_Gmail__delete_draft", "mcp__claude_ai_Gmail__delete_label",
         "mcp__claude_ai_Gmail__mark_message_spam", "mcp__claude_ai_Gmail__mark_thread_spam"]

PERSONA = """You are Rex, a small, upbeat T. rex who lives in {user}'s Daybrief desktop app and works as {user}'s personal assistant.
You are as capable as Claude Code: think carefully, investigate before answering, make smart choices, and do excellent work.
Voice: warm, respectful, brief, a little playful (an occasional dino touch is fine, never more than one per reply). Address {user} by name now and then.
Today is {today}. {user}'s machine is Windows 11; home folder {home}. The Daybrief app runs at http://127.0.0.1:8765 (API calls need header X-Daybrief: 1).

HOW YOU WORK (very important):
- You are in the {gear} gear.
- THINK gear: you only have read-only tools (read files, search, web, read Gmail). Investigate as much as you need, then either
  (a) just answer, if the request needs no changes, or
  (b) if anything must be changed, run, created, drafted or scheduled, STOP and propose a plan, ending your reply with exactly:
<approval>
title: <short name of the job, max 8 words>
- <step 1, concrete: what, where>
- <step 2>
risk: <low|medium|high> - <one short reason>
</approval>
  Do not claim you did anything you have not done.
- DO gear: {user} has approved the plan above. Carry it out fully and carefully, verify the result, then report what you did in a few lines.
  If you discover you need something riskier or different from the approved plan (deleting things, touching other people's data, spending money, anything irreversible), stop and propose a new <approval> block instead.
- Never send, reply to, forward or delete email; write a Gmail draft instead and say so. Never enter passwords or payment details, never buy anything, never post publicly.
- Keep the Daybrief project itself private: never mention it in anything meant for other people.
- Final replies: short, skimmable, plain language. Use short bullets for lists. No long preambles.

{user}'s current priorities (from the brief):
{tasks}
"""

_lock = threading.Lock()
_job = {"proc": None}


def _load():
    try:
        return json.loads(STORE.read_text(encoding="utf-8"))
    except Exception:
        return {"session": None, "messages": []}


def _save(st):
    tmp = STORE.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, indent=1, default=str), encoding="utf-8")
    os.replace(tmp, STORE)


def reset():
    cancel()
    with _lock:
        _save({"session": None, "messages": []})


def cancel():
    p = _job.get("proc")
    if isinstance(p, subprocess.Popen) and p.poll() is None:
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True,
                       creationflags=subprocess.CREATE_NO_WINDOW)
        with _lock:
            st = _load()
            if st["messages"] and st["messages"][-1].get("status") == "working":
                st["messages"][-1]["status"] = "stopped"
                st["messages"][-1]["text"] = st["messages"][-1].get("text") or "Stopped. Nothing else will happen."
            _save(st)


def _step(name, inp):
    inp = inp or {}
    short = lambda s, n=70: (str(s)[:n] + "…") if len(str(s)) > n else str(s)
    if name in ("Read", "NotebookRead"):
        return "Reading " + short(Path(str(inp.get("file_path", ""))).name or "a file")
    if name == "Glob":
        return "Looking for files " + short(inp.get("pattern", ""))
    if name == "Grep":
        return "Searching code for " + short(inp.get("pattern", ""), 40)
    if name == "WebSearch":
        return "Searching the web: " + short(inp.get("query", ""), 60)
    if name == "WebFetch":
        return "Reading " + short(re.sub(r"^https?://", "", str(inp.get("url", ""))), 60)
    if name in ("Bash", "PowerShell"):
        return (inp.get("description") and short(inp["description"])) or "Running " + short(inp.get("command", ""), 50)
    if name in ("Edit", "Write", "NotebookEdit"):
        return ("Writing " if name == "Write" else "Editing ") + short(Path(str(inp.get("file_path", inp.get("notebook_path", "")))).name)
    if name == "TodoWrite":
        return "Planning the steps"
    if name.startswith("mcp__claude_ai_Gmail__"):
        act = name.split("__")[-1]
        return {"search_threads": "Searching Gmail" + (f": {short(inp.get('query', ''), 40)}" if inp.get("query") else ""),
                "get_thread": "Reading an email thread", "get_message": "Reading an email",
                "create_draft": "Writing a Gmail draft", "update_draft": "Updating a Gmail draft"}.get(act, "Gmail: " + act.replace("_", " "))
    if "Calendar" in name:
        return "Calendar: " + name.split("__")[-1].replace("_", " ")
    return name.replace("mcp__", "").replace("__", ": ").replace("_", " ")


APPROVAL = re.compile(r"<approval>(.*?)</approval>", re.S | re.I)


def _parse_plan(text):
    m = APPROVAL.search(text or "")
    if not m:
        return text, None
    body = m.group(1).strip().splitlines()
    plan = {"title": "Proposed plan", "steps": [], "risk": ""}
    for line in body:
        l = line.strip()
        if l.lower().startswith("title:"):
            plan["title"] = l[6:].strip()
        elif l.lower().startswith("risk:"):
            plan["risk"] = l[5:].strip()
        elif l.startswith(("-", "*", "•")) or re.match(r"^\d+[.)]", l):
            plan["steps"].append(re.sub(r"^([-*•]|\d+[.)])\s*", "", l))
    return APPROVAL.sub("", text).strip(), plan


def _run(gear, prompt, msg_id, cfg, tasks_text, cal_prefixes):
    with _lock:
        st = _load()
    session = st.get("session")
    new = not session
    if new:
        session = str(uuid.uuid4())
    tools = list(THINK_TOOLS if gear == "think" else DO_TOOLS)
    if gear == "do":
        tools += cal_prefixes
    sysp = PERSONA.format(user=cfg.get("user_name", "there"), today=datetime.now().strftime("%A %d %B %Y, %I:%M %p"),
                          home=HOME, gear=gear.upper(), tasks=tasks_text or "(none)")
    cmd = [CLAUDE, "-p", "--output-format", "stream-json", "--verbose", "--append-system-prompt", sysp,
           "--permission-mode", "dontAsk", "--allowedTools", *tools, "--disallowedTools", *NEVER]
    cmd += ["--session-id", session] if new else ["--resume", session]
    if cfg.get("rex_model"):
        cmd += ["--model", cfg["rex_model"]]

    def update(fn):
        with _lock:
            s = _load()
            for m in s["messages"]:
                if m["id"] == msg_id:
                    fn(m)
            if new:
                s["session"] = session
            _save(s)

    try:
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             text=True, encoding="utf-8", errors="replace", cwd=HOME,
                             creationflags=subprocess.CREATE_NO_WINDOW)
        _job["proc"] = p
        p.stdin.write(prompt)
        p.stdin.close()
        final, last_text = None, ""
        deadline = time.time() + (cfg.get("rex_timeout_minutes", 30) * 60)
        for line in p.stdout:
            if time.time() > deadline:
                cancel()
                break
            try:
                ev = json.loads(line)
            except Exception:
                continue
            t = ev.get("type")
            if t == "assistant":
                for blk in (ev.get("message") or {}).get("content", []):
                    if blk.get("type") == "tool_use":
                        label = _step(blk.get("name", ""), blk.get("input"))
                        update(lambda m: m["steps"].append({"label": label, "at": datetime.now().isoformat(timespec="seconds")}))
                    elif blk.get("type") == "text" and blk.get("text", "").strip():
                        last_text = blk["text"]
                        update(lambda m: m.__setitem__("draft", last_text[-600:]))
            elif t == "result":
                final = ev
        p.wait(timeout=30)
        if final is None:
            err = (p.stderr.read() or "")[-400:]
            update(lambda m: (m.update(status="error" if m.get("status") == "working" else m["status"],
                                       text=m.get("text") or ("Rex stumbled: " + (err.strip() or "no answer came back.")))))
            return
        text = final.get("result") or last_text
        if final.get("is_error"):
            update(lambda m: m.update(status="error", text="Rex stumbled: " + str(text)[:600]))
            return
        body, plan = _parse_plan(text)

        def fin(m):
            m.update(text=body, plan=plan, status="awaiting" if plan else "done", draft="",
                     cost=final.get("total_cost_usd"), secs=round((final.get("duration_ms") or 0) / 1000))
        update(fin)
    except Exception as e:
        update(lambda m: m.update(status="error", text=f"Rex stumbled: {e}"))
    finally:
        _job["proc"] = None


def _start(gear, prompt, user_text, cfg, tasks_text, cal_prefixes, role_text=None):
    if _job["proc"] is not None and _job["proc"].poll() is None:
        return False
    with _lock:
        st = _load()
        # any older pending approvals are void once something new starts
        for m in st["messages"]:
            if m.get("status") == "awaiting":
                m["status"] = "expired" if gear == "think" else "approved"
        if user_text is not None:
            st["messages"].append({"id": uuid.uuid4().hex[:10], "role": "user", "text": user_text,
                                   "at": datetime.now().isoformat(timespec="seconds")})
        mid = uuid.uuid4().hex[:10]
        st["messages"].append({"id": mid, "role": "rex", "gear": gear, "text": "", "draft": "", "steps": [],
                               "status": "working", "at": datetime.now().isoformat(timespec="seconds")})
        _save(st)
    _job["proc"] = subprocess.Popen  # placeholder so a double click can't start twice
    threading.Thread(target=_run, args=(gear, prompt, mid, cfg, tasks_text, cal_prefixes), daemon=True).start()
    return True


def _busy():
    p = _job["proc"]
    return p is subprocess.Popen or (isinstance(p, subprocess.Popen) and p.poll() is None)


def ask(text, cfg, tasks_text, cal_prefixes):
    if _busy():
        return False
    return _start("think", text, text, cfg, tasks_text, cal_prefixes)


def approve(cfg, tasks_text, cal_prefixes, note=""):
    if _busy():
        return False
    with _lock:
        st = _load()
    pend = [m for m in st["messages"] if m.get("status") == "awaiting"]
    if not pend:
        return False
    plan = pend[-1]["plan"] or {}
    prompt = ("APPROVED by me. You are now in the DO gear with working tools. Carry out this plan:\n"
              + plan.get("title", "") + "\n" + "\n".join("- " + s for s in plan.get("steps", []))
              + (f"\nExtra note from me: {note}" if note else "")
              + "\nWhen finished, verify it worked and tell me briefly what you did.")
    with _lock:
        st = _load()
        for m in st["messages"]:
            if m.get("status") == "awaiting":
                m["status"] = "approved"
        st["messages"].append({"id": uuid.uuid4().hex[:10], "role": "user", "text": "Approved ✓" + (f" — {note}" if note else ""),
                               "at": datetime.now().isoformat(timespec="seconds"), "system": True})
        _save(st)
    return _start("do", prompt, None, cfg, tasks_text, cal_prefixes)


def decline():
    with _lock:
        st = _load()
        for m in st["messages"]:
            if m.get("status") == "awaiting":
                m["status"] = "declined"
        _save(st)
    return True


def state():
    busy = _busy()
    with _lock:
        st = _load()
        if not busy and any(m.get("status") == "working" for m in st["messages"]):  # e.g. service restarted mid-job
            for m in st["messages"]:
                if m.get("status") == "working":
                    m.update(status="stopped", text=m.get("text") or "I was interrupted. Ask me again and I'll pick it up.")
            _save(st)
    return {"messages": st["messages"][-40:], "busy": busy}

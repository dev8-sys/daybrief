"""Collects local work activity (terminals, Claude Code sessions, Chrome history) for a time window."""
import json
import os
import shutil
import sqlite3
import tempfile
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

HOME = Path(os.environ["USERPROFILE"])
BASE = Path(__file__).resolve().parent
DATA = BASE / "data"
TERMINAL_LOG = DATA / "terminal.jsonl"
PSREADLINE = Path(os.environ["APPDATA"]) / "Microsoft/Windows/PowerShell/PSReadLine/ConsoleHost_history.txt"
CLAUDE_PROJECTS = HOME / ".claude" / "projects"
CHROME_ROOT = Path(os.environ["LOCALAPPDATA"]) / "Google/Chrome/User Data"
SENSITIVE = ("password", "passwd", "secret", "token", "apikey", "api_key", "bearer ")
_CFG = {}


def _private(text):
    """True for anything belonging to the user's private projects (kept out of every brief and EOD)."""
    t = (text or "").lower()
    paths = [p.lower().replace("/", "\\") for p in _CFG.get("private_paths", []) + [str(Path(__file__).resolve().parent)]]  # the app's own folder is always private
    return any(p and p in t.replace("/", "\\") for p in paths) or any(k in t for k in _CFG.get("private_keywords", []))


def _parse_ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return None


def _clip(s, n):
    s = " ".join(str(s).split())
    return s if len(s) <= n else s[: n - 1] + "…"


def _mark(tl, ts, source):
    """Record that `source` was active during this local minute."""
    if tl is not None:
        tl.setdefault(ts.astimezone().replace(second=0, microsecond=0), set()).add(source)


PRIORITY = ("claude", "terminal", "chrome")


def live_stats(since, until, config, state):
    """Activity data plus an hourly timeline; each minute is credited to one source (Claude > terminal > Chrome)."""
    tl, visits = {}, []
    act = collect(since, until, config, dict(state), tl, visits)
    start = since.astimezone().replace(minute=0, second=0, microsecond=0)
    hours = []
    h = start
    while h <= until.astimezone():
        hours.append({"hour": h.isoformat(), "claude": 0, "terminal": 0, "chrome": 0})
        h += timedelta(hours=1)
    idx = {x["hour"]: x for x in hours}
    for minute, srcs in tl.items():
        key = minute.replace(minute=0).isoformat()
        if key in idx:
            idx[key][next(p for p in PRIORITY if p in srcs)] += 1
    last = max(tl) if tl else None
    last_src = next(p for p in PRIORITY if p in tl[last]) if last else None
    sessions = act["claude_code_sessions"]
    return {
        "since": since.astimezone().isoformat(),
        "hours": hours,
        "totals": {k: sum(x[k] for x in hours) for k in PRIORITY},
        "active_minutes": len(tl),
        "claude_prompts": sum(len(s["your_prompts"]) for s in sessions),
        "claude_sessions": [{"dir": s["working_dir"], "from": s["from"], "to": s["to"],
                             "prompts": len(s["your_prompts"]), "files": len(s["files_changed"]),
                             "last_prompt": (s["your_prompts"] or [""])[-1]} for s in sessions][-8:],
        "commands": len(act["terminal"]["timed_commands"]),
        "recent_commands": act["terminal"]["timed_commands"][-8:],
        "sites": act["chrome"]["sites"][:8],
        "last_active": last.isoformat() if last else None,
        "last_source": last_src,
        "now_doing": _now_doing(last_src, sessions, act["terminal"]["timed_commands"], visits),
        "command_center": _command_center(visits, config, act["chrome"]["sites"]),
        "_corpus": {  # evidence for automatic task detection (not sent to the UI)
            "visits": visits[-600:],
            "commands": act["terminal"]["timed_commands"],
            "claude": [{"text": pr, "dir": s["working_dir"]} for s in sessions for pr in s["your_prompts"]]
                      + [{"text": f, "dir": s["working_dir"]} for s in sessions for f in s["files_changed"]],
        },
    }


def _command_center(visits, config, sites):
    hosts = config.get("command_center_hosts", ["herrycx.app"])
    cc = [v for v in visits if any(v["site"].endswith(h) for h in hosts)]
    sections = {}
    for v in cc:
        t = v["title"].replace("�", "·")
        name = t.split("·")[0].split(" - ")[0].strip() if "·" in t or " - " in t else ""
        path = v["url"].split(v["site"], 1)[-1].split("?")[0].strip("/") or "home"
        tab = v["url"].split("tab=")[1].split("&")[0] if "tab=" in v["url"] else ""
        key = name if name and name != "SIOX Command Center" else (tab or path).replace("-", " ").title()
        if "auth" in path or "signin" in path or "login" in path.lower() or key.lower() == "login":
            continue
        sections[key] = v["t"]
    mins = sum(s["approx_minutes"] for s in sites if any(s["site"].endswith(h) for h in hosts))
    return {"visits": len(cc), "minutes": mins, "last_visit": cc[-1]["t"] if cc else None,
            "sections": [{"name": k, "last": t} for k, t in sorted(sections.items(), key=lambda kv: kv[1], reverse=True)][:8]}


def _now_doing(src, sessions, cmds, visits):
    if src == "claude" and sessions:
        d = sessions[-1]["working_dir"] or ""
        return {"source": "claude", "label": "Working with Claude", "detail": Path(d).name or d}
    if src == "terminal" and cmds:
        return {"source": "terminal", "label": "In the terminal", "detail": cmds[-1]["cmd"][:60]}
    if src == "chrome" and visits:
        v = visits[-1]
        return {"source": "chrome", "label": v["site"], "detail": v["title"][:70]}
    return None


# ---------------------------------------------------------------- terminals
def collect_terminal(since, until, state, tl=None):
    cmds = []
    if TERMINAL_LOG.exists():
        for line in TERMINAL_LOG.read_text(encoding="utf-8-sig", errors="replace").splitlines():
            try:
                rec = json.loads(line)
            except Exception:
                continue
            ts = _parse_ts(rec.get("ts", ""))
            if ts and since <= ts <= until and not _private(rec.get("cwd", "") + " " + rec.get("cmd", "")):
                _mark(tl, ts, "terminal")
                cmds.append({
                    "time": ts.astimezone().strftime("%H:%M"),
                    "shell": rec.get("shell"),
                    "cwd": rec.get("cwd"),
                    "cmd": _clip(rec.get("cmd", ""), 200),
                })

    # Fallback: new PSReadLine lines since last snapshot (no timestamps available there)
    untimed = []
    if PSREADLINE.exists():
        lines = PSREADLINE.read_text(encoding="utf-8", errors="replace").splitlines()
        prev = state.get("psreadline_lines", len(lines))
        if prev > len(lines):
            prev = 0
        logged = {c["cmd"] for c in cmds}
        untimed = [_clip(l, 200) for l in lines[prev:] if l.strip() and _clip(l, 200) not in logged and not _private(l)]
        state["psreadline_lines_pending"] = len(lines)

    cmds = [c for c in cmds if not any(w in c["cmd"].lower() for w in SENSITIVE)]
    untimed = [c for c in untimed if not any(w in c.lower() for w in SENSITIVE)]
    return {"timed_commands": cmds[-300:], "untimed_powershell_commands": untimed[-100:],
            "note": "Commands typed in PowerShell / Git Bash terminals. cmd.exe is not tracked."}


# ---------------------------------------------------------------- claude code
def _text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")
    return ""


def collect_claude(since, until, tl=None):
    sessions = {}
    if not CLAUDE_PROJECTS.exists():
        return []
    for f in CLAUDE_PROJECTS.rglob("*.jsonl"):
        if "subagents" in f.parts or "memory" in f.parts:
            continue
        try:
            if datetime.fromtimestamp(f.stat().st_mtime, timezone.utc) < since:
                continue
            raw = f.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for line in raw:
            try:
                d = json.loads(line)
            except Exception:
                continue
            ts = _parse_ts(d.get("timestamp", "") or "")
            if not ts or not (since <= ts <= until) or d.get("isSidechain"):
                continue
            sid = d.get("sessionId", f.stem)
            s = sessions.setdefault(sid, {"session": sid[:8], "cwd": d.get("cwd"), "start": ts, "end": ts,
                                          "prompts": [], "tool_counts": defaultdict(int),
                                          "files_changed": set(), "commands": []})
            s["start"], s["end"] = min(s["start"], ts), max(s["end"], ts)
            s.setdefault("minutes", []).append(ts)
            msg = d.get("message") or {}
            if d.get("type") == "user":
                human = d.get("promptSource") == "typed" or (d.get("origin") or {}).get("kind") == "human"
                text = _text_of(msg.get("content"))
                if human and text and not text.lstrip().startswith("<"):
                    s["prompts"].append(f'{ts.astimezone().strftime("%H:%M")} {_clip(text, 400)}')
            elif d.get("type") == "assistant" and isinstance(msg.get("content"), list):
                for b in msg["content"]:
                    if not isinstance(b, dict) or b.get("type") != "tool_use":
                        continue
                    name, inp = b.get("name", "?"), b.get("input") or {}
                    s["tool_counts"][name] += 1
                    if name in ("Edit", "Write", "NotebookEdit") and inp.get("file_path"):
                        s["files_changed"].add(inp["file_path"])
                    elif name in ("Bash", "PowerShell") and inp.get("command"):
                        s["commands"].append(_clip(inp.get("description") or inp["command"], 120))
    out = []
    for s in sorted(sessions.values(), key=lambda x: x["start"]):
        if not s["prompts"] and not s["files_changed"]:
            continue
        if _private(s["cwd"]) or any(_private(f) for f in s["files_changed"]) or any(_private(pr) for pr in s["prompts"]):
            continue
        for ts in s.get("minutes", []):
            _mark(tl, ts, "claude")
        out.append({
            "session": s["session"], "working_dir": s["cwd"],
            "from": s["start"].astimezone().strftime("%Y-%m-%d %H:%M"),
            "to": s["end"].astimezone().strftime("%H:%M"),
            "your_prompts": s["prompts"][:40],
            "files_changed": sorted(s["files_changed"])[:30],
            "commands_run_by_claude": s["commands"][:25],
            "tool_usage": dict(sorted(s["tool_counts"].items(), key=lambda kv: -kv[1])[:12]),
        })
    return out


# ---------------------------------------------------------------- chrome
CHROME_EPOCH = datetime(1601, 1, 1, tzinfo=timezone.utc)


def _chrome_ts(dt):
    return int((dt - CHROME_EPOCH).total_seconds() * 1_000_000)


def collect_chrome(since, until, profiles, exclude, tl=None, raw=None):
    domains = defaultdict(lambda: {"visits": 0, "seconds": 0, "titles": [], "first": None, "last": None})
    errors = []
    for prof in profiles:
        src = CHROME_ROOT / prof / "History"
        if not src.exists():
            continue
        tmpdir = Path(tempfile.mkdtemp(prefix="dash_chrome_"))
        db = tmpdir / "History"
        try:
            try:
                shutil.copy2(src, db)
                con = sqlite3.connect(str(db))
            except OSError:
                con = sqlite3.connect(f"file:{src.as_posix()}?mode=ro&immutable=1", uri=True)
            rows = con.execute(
                "SELECT u.url, u.title, v.visit_time, v.visit_duration FROM visits v JOIN urls u ON v.url=u.id "
                "WHERE v.visit_time BETWEEN ? AND ? ORDER BY v.visit_time",
                (_chrome_ts(since), _chrome_ts(until))).fetchall()
            con.close()
        except Exception as e:
            errors.append(f"{prof}: {e}")
            continue
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)
        for url, title, vt, dur in rows:
            host = urlparse(url).hostname or url[:40]
            host = host[4:] if host.startswith("www.") else host
            if any(host.endswith(x) for x in exclude) or url.startswith(("chrome://", "chrome-extension://"))                     or host in ("127.0.0.1", "localhost") or _private(url + " " + (title or "")):
                continue
            t = (CHROME_EPOCH + timedelta(microseconds=vt)).astimezone()
            title = _clip(title or "", 110)
            for m in range(0, int(min((dur or 0) / 60_000_000, 15)) + 1):
                _mark(tl, t + timedelta(minutes=m), "chrome")
            if raw is not None:
                raw.append({"t": t.isoformat(), "url": url[:300], "title": title or "", "site": host})
            d = domains[host]
            d["visits"] += 1
            d["seconds"] += min((dur or 0) / 1_000_000, 3 * 3600)
            if title and title not in d["titles"] and len(d["titles"]) < 8:
                d["titles"].append(title)
            d["first"] = d["first"] or t.strftime("%H:%M")
            d["last"] = t.strftime("%H:%M")
    ranked = sorted(domains.items(), key=lambda kv: (-kv[1]["seconds"], -kv[1]["visits"]))[:40]
    return {"sites": [{"site": h, "visits": d["visits"], "approx_minutes": round(d["seconds"] / 60),
                       "first": d["first"], "last": d["last"], "page_titles": d["titles"]} for h, d in ranked],
            "errors": errors}


def collect(since, until, config, state, tl=None, raw=None):
    _CFG.clear(); _CFG.update(config)
    _CFG["private_keywords"] = [k.lower() for k in config.get("private_keywords", [])]
    return {
        "window": {"from": since.astimezone().strftime("%Y-%m-%d %H:%M %Z"),
                   "to": until.astimezone().strftime("%Y-%m-%d %H:%M %Z")},
        "terminal": collect_terminal(since, until, state, tl),
        "claude_code_sessions": collect_claude(since, until, tl),
        "chrome": collect_chrome(since, until, config.get("chrome_profiles", ["Default"]),
                                 config.get("chrome_exclude_domains", []), tl, raw),
    }


if __name__ == "__main__":
    now = datetime.now(timezone.utc)
    cfg = json.loads((BASE / "config.json").read_text())
    print(json.dumps(collect(now - timedelta(hours=24), now, cfg, {}), indent=1, default=str)[:6000])

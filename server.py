"""Daybrief background service: serves the app, watches activity live, keeps tasks and mail current on its own.

Three speeds:
  instant  (every 20 s, local) : activity + automatic task completion from Chrome / terminal / Claude evidence
  pulse    (~10 s Haiku run)   : new + sent mail; triggered right after Gmail use, else every few minutes
  full     (~1 min)            : re-prioritised brief, every ~90 min while you're at the PC
Runs on 127.0.0.1 only.
"""
import ctypes
import json
import msvcrt
import os
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from collect import live_stats, TERMINAL_LOG, CLAUDE_PROJECTS, CHROME_ROOT
import rex
import rcwatch

BASE = Path(__file__).resolve().parent
DATA, APP, EOD_DIR = BASE / "data", BASE / "app", BASE / "output" / "eod"
BRIEF = DATA / "brief.json"
PORT = 8765
PYW = str(Path(sys.executable).with_name("pythonw.exe"))
RUN_LOCK, BRIEF_LOCK = threading.Lock(), threading.Lock()
_live = {"at": 0, "data": None}
_proc = {}
_events = []  # recent auto-detections, for the UI to celebrate


def cfg():
    try:
        return json.loads((BASE / "config.json").read_text(encoding="utf-8"))
    except Exception:
        return {}


def load(p, default=None):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return default


def save(p, data):
    tmp = Path(str(p) + ".srv.tmp")
    tmp.write_text(json.dumps(data, indent=1, default=str), encoding="utf-8")
    os.replace(tmp, p)


def log(msg):
    with open(BASE / "logs" / "server.log", "a", encoding="utf-8") as f:
        f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")


def now():
    return datetime.now(timezone.utc)


def idle_seconds():
    class LII(ctypes.Structure):
        _fields_ = [("cbSize", ctypes.c_uint), ("dwTime", ctypes.c_uint)]
    lii = LII(ctypes.sizeof(LII), 0)
    ctypes.windll.user32.GetLastInputInfo(ctypes.byref(lii))
    return (ctypes.windll.kernel32.GetTickCount() - lii.dwTime) / 1000.0


MODES = ("login", "pulse", "eod")


def running(mode):
    """True if a run.py job of this type holds its lock (ours, or the scheduled 3:45 AM EOD)."""
    try:
        with open(DATA / f"run_{mode}.lock", "a+") as f:
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
        return False
    except OSError:
        return True


def busy_modes():
    return [m for m in MODES if running(m)]


MIN_GAP = {"pulse": 45, "login": 300, "eod": 120}  # seconds; also acts as back-off if a run fails
_last_start = {}


def start_run(mode):
    with RUN_LOCK:
        if mode == "pulse" and not BRIEF.exists():
            mode = "login"
        p = _proc.get(mode)
        if running(mode) or (p and p.poll() is None):
            return False
        if time.time() - _last_start.get(mode, 0) < MIN_GAP[mode]:
            return False
        _last_start[mode] = time.time()
        _proc[mode] = subprocess.Popen([PYW, str(BASE / "run.py"), mode], cwd=str(BASE),
                                      creationflags=subprocess.CREATE_NO_WINDOW)
        log(f"started {mode}")
        return True


def ts(s):
    try:
        return datetime.fromisoformat(s)
    except Exception:
        return None


def minutes_since(iso):
    t = ts(iso or "")
    return (now() - t).total_seconds() / 60 if t else 1e9


def work_since():
    t = ts(load(DATA / "state.json", {}).get("last_eod_run", ""))
    return t if t and now() - t < timedelta(hours=30) else now() - timedelta(hours=16)


_live_busy = threading.Lock()


def _live_bg():
    if _live_busy.acquire(blocking=False):
        def go():
            try:
                live(force=True)
            finally:
                _live_busy.release()
        threading.Thread(target=go, daemon=True).start()


def live(force=False):
    if not force and _live["data"] is not None and time.time() - _live["at"] > 15:
        _live_bg()                      # stale: answer instantly with the last numbers, refresh behind the scenes
        return _live["data"]
    if force or _live["data"] is None:
        try:
            _live["data"] = live_stats(work_since(), now(), cfg(), load(DATA / "state.json", {}))
        except Exception as e:
            _live["data"] = {"error": str(e), "_corpus": {}}
        _live["at"] = time.time()
    return _live["data"]


# ------------------------------------------------------------------ live app watcher (foreground window every 3 s)
import re
from ctypes import wintypes
U32, K32 = ctypes.windll.user32, ctypes.windll.kernel32
APPS = {"day": None, "seconds": {}, "cc_seconds": 0, "cc_now": None, "fg": None, "rc": {"running": False, "title": "", "unread": 0}}
APPS_FILE = DATA / "apps.json"


def _exe(pid):
    h = K32.OpenProcess(0x1000, False, pid)
    if not h:
        return ""
    try:
        buf, n = ctypes.create_unicode_buffer(520), wintypes.DWORD(520)
        return Path(buf.value).name if K32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)) else ""
    finally:
        K32.CloseHandle(h)


def _title(hwnd):
    n = U32.GetWindowTextLengthW(hwnd)
    buf = ctypes.create_unicode_buffer(n + 1)
    U32.GetWindowTextW(hwnd, buf, n + 1)
    return buf.value


def _pid(hwnd):
    pid = wintypes.DWORD()
    U32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def _windows():
    out = []
    CB = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)
    def cb(h, _):
        if U32.IsWindowVisible(h):
            t = _title(h)
            if t:
                out.append((_exe(_pid(h)), t))
        return True
    U32.EnumWindows(CB(cb), 0)
    return out


def app_watcher():
    saved = load(APPS_FILE, {})
    day = work_since().isoformat()
    if saved.get("day") == day:
        APPS.update({k: saved[k] for k in ("seconds", "cc_seconds") if k in saved})
    APPS["day"] = day
    tick = 0
    while True:
        try:
            d = work_since().isoformat()
            if d != APPS["day"]:
                APPS.update(day=d, seconds={}, cc_seconds=0)
            hwnd = U32.GetForegroundWindow()
            exe, title = (_exe(_pid(hwnd)), _title(hwnd)) if hwnd else ("", "")
            APPS["fg"] = {"app": exe, "title": title[:120]}
            if idle_seconds() < 120 and exe:
                APPS["seconds"][exe] = APPS["seconds"].get(exe, 0) + 1
                if "Command Center" in title:
                    APPS["cc_seconds"] += 1
            APPS["cc_now"] = title.split(" - Google Chrome")[0].replace("�", "·") if "Command Center" in title else None
            if APPS["cc_now"]:
                cm = re.match(r"\((\d+)\)", APPS["cc_now"])
                APPS["cc_unread"] = int(cm.group(1)) if cm else 0
            gm = re.search(r"Inbox \((\d+)\).*Gmail", title) if exe.lower() == "chrome.exe" else None
            if gm:
                n = int(gm.group(1))
                if APPS.get("gmail_unread") is not None and n > APPS["gmail_unread"]:
                    log(f"gmail unread {APPS['gmail_unread']} -> {n}: pulse now")
                    start_run("pulse")
                APPS["gmail_unread"] = n
            if tick % 15 == 0:
                rc = [t for e, t in _windows() if e.lower().startswith("ringcentral")]
                m = re.search(r"\((\d+)\)", " ".join(rc))
                APPS["rc"] = {"running": bool(rc), "title": (rc[0] if rc else "")[:80], "unread": int(m.group(1)) if m else 0}
            if tick % 60 == 0:
                save(APPS_FILE, {"day": APPS["day"], "seconds": APPS["seconds"], "cc_seconds": APPS["cc_seconds"]})
            tick += 1
        except Exception as e:
            log(f"app watcher error {e!r}")
        time.sleep(1)


def apps_payload():
    sec = APPS["seconds"]
    rc_s = sum(v for k, v in sec.items() if k.lower().startswith("ringcentral"))
    top = sorted(((k, v) for k, v in sec.items() if k.lower() not in ("pythonw.exe", "explorer.exe", "")), key=lambda kv: -kv[1])[:6]
    try:
        calls = rcwatch.calls(24)
    except Exception as e:
        log(f"rcwatch error {e!r}")
        calls = []
    return {"ringcentral": {**APPS["rc"], "minutes": round(rc_s / 60), "active_now": (APPS["fg"] or {}).get("app", "").lower().startswith("ringcentral"),
                            "calls": calls[:8], "missed": sum(1 for c in calls if c["kind"] in ("missed_call", "voicemail"))},
            "command_center": {"open_now": APPS["cc_now"], "minutes_live": round(APPS["cc_seconds"] / 60), "unread": APPS.get("cc_unread", 0)},
            "foreground": APPS["fg"], "top_apps": [{"app": k.replace(".exe", ""), "minutes": round(v / 60)} for k, v in top]}


# ------------------------------------------------------------------ instant task detection
def detect(corpus):
    """Mark open tasks done when local evidence appears after the task was created."""
    with BRIEF_LOCK:
        b = load(BRIEF)
        if not b:
            return
        changed = False
        for t in b.get("tasks", []):
            if t.get("status") == "done":
                continue
            sig, born = t.get("signals") or {}, ts(t.get("created_at", "")) or now() - timedelta(hours=1)
            low = lambda xs: [x.lower() for x in (xs or []) if len(x.strip()) >= 4]
            hit = None
            for v in corpus.get("visits", []):
                if (ts(v["t"]) or born) < born:
                    continue
                if any(x in v["url"].lower() for x in low(sig.get("url_contains"))) or \
                   any(x in v["title"].lower() for x in low(sig.get("title_contains"))):
                    hit = f"Spotted in Chrome: {v['title'][:60] or v['site']}"
            for c in corpus.get("commands", []):
                if any(x in c["cmd"].lower() for x in low(sig.get("cmd_contains"))):
                    hit = f"Ran in terminal: {c['cmd'][:60]}"
            for c in corpus.get("claude", []):
                if any(x in c["text"].lower() for x in low(sig.get("text_contains"))):
                    hit = f"Seen in your Claude work: {c['text'][:60]}"
            if hit:
                t.update(status="done", evidence=hit, done_at=datetime.now().astimezone().isoformat(), auto="local")
                _events.append({"at": time.time(), "id": t["id"], "title": t["title"], "evidence": hit})
                threading.Timer(0.1, bump).start()
                log(f"auto-done {t['id']}: {hit}")
                changed = True
        if changed:
            save(BRIEF, b)


# ------------------------------------------------------------------ scheduler
def scheduler():
    time.sleep(3)
    while True:
        try:
            c = cfg()
            L = live(force=True)
            detect(L.get("_corpus", {}))
            st, b = load(DATA / "state.json", {}), load(BRIEF) or {}
            active = idle_seconds() < c.get("idle_minutes", 15) * 60
            since_pulse = minutes_since(st.get("last_pulse_run"))
            last_pulse = ts(st.get("last_pulse_run", "")) or now() - timedelta(days=1)
            gmail_touch = any(v["site"] == "mail.google.com" and (ts(v["t"]) or last_pulse) > last_pulse
                              for v in L.get("_corpus", {}).get("visits", [])[-40:])
            if not b:
                start_run("login")
            elif active and minutes_since(b.get("_at")) >= c.get("full_refresh_minutes", 90):
                start_run("login")
            elif active and ((gmail_touch and since_pulse >= 0.75) or since_pulse >= c.get("pulse_minutes", 4)):
                start_run("pulse")
        except Exception as e:
            log(f"scheduler error {e!r}")
        time.sleep(20)


# ------------------------------------------------------------------ live push (no refreshing)
CHANGE = threading.Condition()
_ver = {"n": 0, "sig": None}


def _mt(p):
    try:
        return os.stat(p).st_mtime_ns
    except OSError:
        return 0


def _sig():
    a = APPS
    return (_mt(BRIEF), _mt(DATA / "state.json"), _mt(DATA / "rex.json"), _mt(DATA / "last_error.json"),
            tuple(busy_modes()), len(_events), _live["at"], json.dumps(a.get("rc")), a.get("cc_now"),
            (a.get("fg") or {}).get("app"), a.get("cc_unread"), tuple(c["id"] + c["result"] for c in _rc_calls()[:4]), round(idle_seconds()) // 60 if idle_seconds() > 240 else 0)


def _rc_calls():
    try:
        return rcwatch.calls(24)
    except Exception:
        return []


def bump():
    with CHANGE:
        _ver["n"] += 1
        CHANGE.notify_all()


def change_watcher():
    """Every 0.5 s: if anything the UI shows has changed, push it to the open window."""
    while True:
        try:
            s = _sig()
            if s != _ver["sig"]:
                _ver["sig"] = s
                bump()
        except Exception as e:
            log(f"change watcher error {e!r}")
        time.sleep(0.5)


def _sources():
    srcs = [TERMINAL_LOG] + [CHROME_ROOT / p / "History" for p in cfg().get("chrome_profiles", ["Default"])]
    cut = time.time() - 6 * 3600
    try:
        srcs += [f for f in CLAUDE_PROJECTS.glob("*/*.jsonl") if f.stat().st_mtime > cut]
    except OSError:
        pass
    return srcs


def activity_watcher():
    """Every second: the moment Chrome history, a terminal command or a Claude transcript changes,
    re-read activity and auto-close finished tasks (instead of waiting for the 20 s scheduler)."""
    srcs, seen, rescan = [], {}, 0
    while True:
        try:
            if time.time() > rescan:
                srcs, rescan = _sources(), time.time() + 30
            cur = {str(p): _mt(p) for p in srcs}
            if seen and cur != seen:
                time.sleep(1.2)  # let the writer finish
                L = live(force=True)
                detect(L.get("_corpus", {}))
            seen = cur
        except Exception as e:
            log(f"activity watcher error {e!r}")
        time.sleep(1)


# ------------------------------------------------------------------ API
def eod_list():
    return sorted((p.stem for p in EOD_DIR.glob("*.json")), reverse=True)[:30]


def state_payload():
    c, modes = cfg(), busy_modes()
    st = load(DATA / "state.json", {})
    L = dict(live())
    L.pop("_corpus", None)
    return {
        "user": c.get("user_name", ""), "brief": load(BRIEF), "live": L,
        "eod": (st.get("latest_eod") or {}).get("report"), "eods": eod_list(),
        "busy": bool(modes), "busy_modes": modes, "error": load(DATA / "last_error.json"),
        "last_pulse": st.get("last_pulse_run"), "idle_seconds": round(idle_seconds()),
        "events": [e for e in _events if time.time() - e["at"] < 120],
        "apps": apps_payload(),
    }


def set_task(tid, status):
    with BRIEF_LOCK:
        b = load(BRIEF) or {}
        for t in b.get("tasks", []):
            if t["id"] == tid:
                t["status"] = status
                if status == "open":
                    t["evidence"], t["done_at"] = "", None
                    t["signals"] = {}  # its signals misfired; don't auto-close it again
                else:
                    t.update(evidence="Marked done by you", done_at=datetime.now().astimezone().isoformat())
        save(BRIEF, b)


class ExclusiveServer(ThreadingHTTPServer):
    """Windows lets SO_REUSEADDR sockets share a port, which let two copies of the service split traffic. Never again."""
    allow_reuse_address = False
    daemon_threads = True

    def server_bind(self):
        import socket
        self.socket.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_EXCLUSIVEADDRUSE", -5), 1)
        super().server_bind()


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _ok(self):
        return self.headers.get("Host", "") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def _send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _stream(self):
        """One long-lived response; a JSON line is pushed whenever something changes (keep-alive every 15 s)."""
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        sent, last_rex = -1, None
        try:
            while True:
                with CHANGE:
                    if _ver["n"] == sent:
                        CHANGE.wait(15)
                    n = _ver["n"]
                if n == sent:
                    self.wfile.write(b"{}" + bytes([10]))
                else:
                    sent = n
                    r = rex.state()
                    msg = {"state": state_payload()}
                    if r != last_rex:
                        msg["rex"], last_rex = r, r
                    self.wfile.write(json.dumps(msg, default=str).encode() + bytes([10]))
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            return

    def do_GET(self):
        if not self._ok():
            return self._send(403, {"error": "forbidden"})
        u = urlparse(self.path)
        if u.path in ("/", "/index.html"):
            return self._send(200, (APP / "index.html").read_bytes(), "text/html; charset=utf-8")
        if u.path == "/icon.svg":
            return self._send(200, (APP / "icon.svg").read_bytes(), "image/svg+xml")
        if u.path == "/actors.js":
            return self._send(200, (APP / "actors.js").read_bytes(), "text/javascript; charset=utf-8")
        if self.headers.get("X-Daybrief") != "1":
            return self._send(403, {"error": "forbidden"})
        if u.path == "/api/state":
            return self._send(200, state_payload())
        if u.path == "/api/eod":
            day = (parse_qs(u.query).get("day") or [""])[0]
            return self._send(200, load(EOD_DIR / f"{day}.json")) if day in eod_list() else self._send(404, {})
        if u.path == "/api/rex":
            return self._send(200, rex.state())
        if u.path == "/api/stream":
            return self._stream()
        if u.path == "/api/ping":
            return self._send(200, {"ok": True})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if not self._ok() or self.headers.get("X-Daybrief") != "1":
            return self._send(403, {"error": "forbidden"})
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}") if n else {}
        path = urlparse(self.path).path
        threading.Timer(0.3, bump).start()
        if path == "/api/refresh":
            return self._send(200, {"started": start_run("login")})
        if path == "/api/eod":
            return self._send(200, {"started": start_run("eod")})
        if path == "/api/wake":
            st, b = load(DATA / "state.json", {}), load(BRIEF) or {}
            if not b or minutes_since(b.get("_at")) > cfg().get("full_on_open_minutes", 180):
                started = start_run("login")
            elif minutes_since(st.get("last_pulse_run")) > 1.5:
                started = start_run("pulse")
            else:
                started = False
            return self._send(200, {"started": started})
        if path == "/api/open":  # open Gmail / Meet links in your normal (signed-in) browser, or a desktop app
            url = str(body.get("url", ""))
            rc_exe = cfg().get("ringcentral_exe") or os.path.expandvars(r"%LOCALAPPDATA%\Programs\RingCentral\RingCentral.exe")
            if url == "app:ringcentral" and Path(rc_exe).exists():
                os.startfile(rc_exe)
                return self._send(200, {"ok": True})
            if url == "app:commandcenter":
                url = cfg().get("command_center_url", "https://www.herrycx.app/my-day")
            if url.startswith("https://") and len(url) < 2000:
                os.startfile(url)
                return self._send(200, {"ok": True})
            return self._send(400, {"error": "bad url"})
        if path.startswith("/api/rex/"):
            act, c = path.rsplit("/", 1)[1], cfg()
            b = load(BRIEF) or {}
            tasks = chr(10).join(f"- [{t.get('priority')}] {t.get('title')} ({t.get('why', '')})" for t in b.get("tasks", []) if t.get("status") != "done")
            cal = c.get("calendar_tool_prefixes", [])
            if act == "ask" and str(body.get("text", "")).strip():
                return self._send(200, {"started": rex.ask(str(body["text"])[:8000], c, tasks, cal)})
            if act == "approve":
                return self._send(200, {"started": rex.approve(c, tasks, cal, str(body.get("note", ""))[:2000])})
            if act == "decline":
                return self._send(200, {"ok": rex.decline()})
            if act == "stop":
                rex.cancel()
                return self._send(200, {"ok": True})
            if act == "new":
                rex.reset()
                return self._send(200, {"ok": True})
            return self._send(400, {"error": "bad rex action"})
        if path == "/api/task" and body.get("title") and not body.get("id"):  # Rex (or you) can add a task
            with BRIEF_LOCK:
                b = load(BRIEF) or {}
                tid = "t" + str(int(time.time()))
                b.setdefault("tasks", []).append({"id": tid, "title": str(body["title"])[:120], "icon": "other",
                                                  "priority": body.get("priority") if body.get("priority") in ("now", "next", "later") else "next",
                                                  "why": str(body.get("why", ""))[:160], "status": "open", "signals": {},
                                                  "created_at": now().isoformat()})
                save(BRIEF, b)
            return self._send(200, {"ok": True, "id": tid})
        if path == "/api/task" and body.get("id") and body.get("status") in ("open", "done"):
            set_task(str(body["id"]), body["status"])
            return self._send(200, {"ok": True})
        self._send(404, {"error": "not found"})


def main():
    (BASE / "logs").mkdir(exist_ok=True)
    mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\DaybriefService")
    if ctypes.windll.kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS: another copy is already serving
        return
    try:
        srv = ExclusiveServer(("127.0.0.1", PORT), H)
    except OSError:
        return  # port taken: already running
    log("server started")
    _live_bg()  # warm the activity numbers right away so the first window paint has them
    threading.Thread(target=scheduler, daemon=True).start()
    threading.Thread(target=app_watcher, daemon=True).start()
    threading.Thread(target=change_watcher, daemon=True).start()
    threading.Thread(target=activity_watcher, daemon=True).start()
    srv.serve_forever()


if __name__ == "__main__":
    main()

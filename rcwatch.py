"""Live RingCentral call alerts, read locally from the RingCentral desktop app's own call-log cache.

RingCentral (an Electron app) keeps its call log in IndexedDB (LevelDB files). Records are V8-serialised;
strings appear as 0x22 <varint length> <ascii>. A call-log entry looks like:
  "id" <id> "sessionId" <sid> "startTime" <iso> ... "direction" Inbound "action" "Phone Call" "result" Missed
  "to" {name, extensionNumber|phoneNumber} "from" {name, extensionNumber|phoneNumber} ...
Read-only: we only open copies of the bytes, never write to RingCentral's files.
"""
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

DB = Path(os.environ["APPDATA"]) / "RingCentral" / "IndexedDB" / "https_app.ringcentral.com_0.indexeddb.leveldb"
ISO = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d")
_cache = {}  # path -> (mtime, {id: call})


def _tokens(b):
    out, i, n = [], 0, len(b)
    while i < n - 2:
        if b[i] == 0x22:
            j, ln, sh = i + 1, 0, 0
            while j < n and b[j] & 0x80 and sh < 21:
                ln |= (b[j] & 0x7F) << sh
                sh += 7
                j += 1
            if j < n:
                ln |= b[j] << sh
                j += 1
            if 0 < ln < 400 and j + ln <= n:
                s = b[j:j + ln]
                if all(32 <= c < 127 for c in s):
                    out.append(s.decode())
                    i = j + ln
                    continue
        i += 1
    return out


def _party(T, k):
    """name / number after a 'from' or 'to' key."""
    name = num = ""
    for m in range(k + 1, min(k + 12, len(T) - 1)):
        if T[m] in ("from", "to", "telephonySessionId", "uri", "extension", "startTime"):
            break
        if T[m] == "name" and not name:
            name = T[m + 1]
        elif T[m] in ("phoneNumber", "extensionNumber") and not num:
            num = T[m + 1]
    return name, num


def _parse(b):
    calls = {}
    for m in re.finditer(rb"\x22\x09startTime\x22", b):
        T = _tokens(b[max(0, m.start() - 260): m.start() + 900])
        try:
            k = T.index("startTime")
        except ValueError:
            continue
        if k < 4 or T[k - 4] != "id" or not ISO.match(T[k + 1]):
            continue
        c = {"id": T[k - 3], "start": T[k + 1], "direction": "", "result": "", "action": "", "who": "", "number": ""}
        for q in range(k + 2, min(k + 70, len(T) - 1)):
            t = T[q]
            if t == "startTime":
                break
            if t in ("direction", "result", "action") and not c[t]:
                c[t] = T[q + 1]
            elif t == "from" and not c["who"] and c["direction"] == "Inbound":
                c["who"], c["number"] = _party(T, q)
            elif t == "to" and not c["who"] and c["direction"] == "Outbound":
                c["who"], c["number"] = _party(T, q)
        if c["direction"] in ("Inbound", "Outbound") and c["result"]:
            calls[c["id"]] = c
    return calls


def calls(hours=24):
    """Recent calls, newest first. Cheap to call often: files are only re-read when they change."""
    if not DB.exists():
        return []
    merged = {}
    for f in sorted(DB.glob("*.l*")):  # .log (live) and .ldb (compacted)
        try:
            mt = f.stat().st_mtime_ns
            if _cache.get(str(f), (None,))[0] != mt:
                _cache[str(f)] = (mt, _parse(f.read_bytes()))
            merged.update(_cache[str(f)][1])
        except OSError:
            continue
    cut = datetime.now(timezone.utc) - timedelta(hours=hours)
    out = []
    for c in merged.values():
        try:
            t = datetime.fromisoformat(c["start"].replace("Z", "+00:00"))
        except ValueError:
            continue
        if t >= cut:
            kind = ("voicemail" if c["result"] == "Voicemail" else "missed_call" if c["result"] in ("Missed", "Busy", "Rejected", "No Answer")
                    else "call_in" if c["direction"] == "Inbound" else "call_out")
            out.append({**c, "kind": kind, "at": t.isoformat()})
    return sorted(out, key=lambda c: c["at"], reverse=True)


if __name__ == "__main__":
    import time
    t = time.time()
    cs = calls(48)
    print(f"{len(cs)} calls in {time.time() - t:.2f}s")
    for c in cs[:10]:
        print(c["at"][:16], c["kind"], c["direction"], c["result"], c["who"], c["number"])

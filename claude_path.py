"""Find the Claude Code CLI on any Windows PC (installer location, PATH, or npm)."""
import json
import os
import shutil
from pathlib import Path

BASE = Path(__file__).resolve().parent


def find_claude():
    try:
        p = json.loads((BASE / "config.json").read_text(encoding="utf-8")).get("claude_path")
        if p and Path(p).exists():
            return p
    except Exception:
        pass
    home = Path(os.environ.get("USERPROFILE", str(Path.home())))
    for cand in (home / ".local/bin/claude.exe", shutil.which("claude"), shutil.which("claude.exe"),
                 Path(os.environ.get("APPDATA", "")) / "npm/claude.cmd"):
        if cand and Path(cand).exists():
            return str(cand)
    return str(home / ".local/bin/claude.exe")

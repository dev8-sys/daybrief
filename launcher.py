"""Opens Daybrief: makes sure the background service is running, then shows (or focuses) the app window.

  pythonw launcher.py            start service + open window
  pythonw launcher.py --service  start service only (used at logon when you don't want the window)
"""
import ctypes
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

BASE = Path(__file__).resolve().parent
URL = "http://127.0.0.1:8765/"
PYW = str(Path(sys.executable).with_name("pythonw.exe"))
TITLE = "Daybrief"


def alive():
    """Is the service there? A busy service still accepts the connection, so test the port, not response speed."""
    import socket
    try:
        with socket.create_connection(("127.0.0.1", 8765), timeout=1):
            return True
    except OSError:
        return False


def ensure_service():
    if alive():
        return
    # fully detached: closing a terminal (or whatever launched us) must never stop the service
    flags = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS
    try:
        subprocess.Popen([PYW, str(BASE / "server.py")], cwd=str(BASE), close_fds=True,
                         creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB)
    except OSError:  # the parent job doesn't allow breakaway
        subprocess.Popen([PYW, str(BASE / "server.py")], cwd=str(BASE), close_fds=True, creationflags=flags)
    for _ in range(40):
        time.sleep(0.25)
        if alive():
            return


def focus_existing():
    hwnd = ctypes.windll.user32.FindWindowW(None, TITLE)
    if hwnd:
        ctypes.windll.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        ctypes.windll.user32.SetForegroundWindow(hwnd)
        return True
    return False


def browser():
    cands = [Path(os.environ.get(v, "")) / "Google/Chrome/Application/chrome.exe"
             for v in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
    cands += [Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Microsoft/Edge/Application/msedge.exe",
              Path(os.environ.get("PROGRAMFILES", "")) / "Microsoft/Edge/Application/msedge.exe"]
    return next((str(c) for c in cands if c.exists()), None)


def open_window():
    if focus_existing():
        return
    exe = browser()
    sw = ctypes.windll.user32.GetSystemMetrics(0)
    sh = ctypes.windll.user32.GetSystemMetrics(1)
    w, h = min(1360, sw - 80), min(900, sh - 100)
    subprocess.Popen([exe, f"--app={URL}", f"--user-data-dir={BASE / 'appwindow'}", "--no-first-run",
                      "--no-default-browser-check", f"--window-size={w},{h}",
                      f"--window-position={(sw - w) // 2},{max(20, (sh - h) // 2 - 20)}"])


if __name__ == "__main__":
    ensure_service()
    if "--service" not in sys.argv:
        open_window()

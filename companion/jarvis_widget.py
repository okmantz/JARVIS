#!/usr/bin/env python3
"""Floating JARVIS orb: a small always-on-top button on your desktop.

Drag it anywhere. Click it to open a mini JARVIS window that starts listening.
Right-click for more. Uses only the Python standard library (tkinter).
"""
import argparse
import json
import math
import os
import platform
import shutil
import subprocess
import webbrowser
from pathlib import Path

try:
    import tkinter as tk
except ImportError:
    tk = None

OS = platform.system()
APP = "https://okmantz.github.io/JARVIS/"
POSITION = Path.home() / ".jarvis_widget.json"
SIZE = 92
KEY = "#010203"  # painted pixels of this colour are see-through on Windows


def browser():
    """A Chromium browser gives a clean app window without tabs."""
    names = ["chrome", "msedge", "google-chrome", "chromium", "chromium-browser", "brave-browser", "microsoft-edge"]
    for name in names:
        if found := shutil.which(name):
            return found
    paths = []
    if OS == "Windows":
        for root in (os.environ.get(k) for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")):
            if root:
                paths += [rf"{root}\Google\Chrome\Application\chrome.exe", rf"{root}\Microsoft\Edge\Application\msedge.exe"]
    elif OS == "Darwin":
        paths = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                 "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
    return next((p for p in paths if os.path.isfile(p)), None)


def open_app(url, query):
    target = f"{url}?{query}" if query else url
    exe = browser()
    if exe:
        subprocess.Popen([exe, f"--app={target}", "--window-size=400,680"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        webbrowser.open(target)


class Orb:
    def __init__(self, url):
        self.url, self.t, self.drag, self.hover = url, 0.0, None, False
        self.root = root = tk.Tk()
        root.title("JARVIS")
        root.overrideredirect(True)
        root.attributes("-topmost", True)
        background = KEY
        if OS == "Windows":
            root.attributes("-transparentcolor", KEY)
        elif OS == "Darwin":
            try:
                root.attributes("-transparent", True)
                background = "systemTransparent"
            except tk.TclError:
                background = "#070b16"
        else:
            background = "#070b16"
        root.configure(bg=background)
        self.canvas = tk.Canvas(root, width=SIZE, height=SIZE, bg=background, highlightthickness=0, cursor="hand2")
        self.canvas.pack()
        x, y = root.winfo_screenwidth() - SIZE - 28, root.winfo_screenheight() - SIZE - 90
        try:
            saved = json.loads(POSITION.read_text(encoding="utf-8"))
            x = max(0, min(int(saved["x"]), root.winfo_screenwidth() - SIZE))
            y = max(0, min(int(saved["y"]), root.winfo_screenheight() - SIZE))
        except (OSError, ValueError, KeyError, TypeError):
            pass
        root.geometry(f"{SIZE}x{SIZE}+{x}+{y}")
        self.menu = tk.Menu(root, tearoff=0)
        self.menu.add_command(label="Talk to JARVIS", command=lambda: open_app(url, "widget=1&talk=1"))
        self.menu.add_command(label="Open full app", command=lambda: open_app(url, ""))
        self.menu.add_separator()
        self.menu.add_command(label="Close orb", command=root.destroy)
        c = self.canvas
        c.bind("<ButtonPress-1>", self.press)
        c.bind("<B1-Motion>", self.move)
        c.bind("<ButtonRelease-1>", self.release)
        c.bind("<Button-3>", self.popup)
        c.bind("<Button-2>" if OS == "Darwin" else "<Control-Button-1>", self.popup)
        c.bind("<Enter>", lambda _e: setattr(self, "hover", True))
        c.bind("<Leave>", lambda _e: setattr(self, "hover", False))
        self.draw()

    def press(self, event):
        self.drag = (event.x_root, event.y_root, self.root.winfo_x(), self.root.winfo_y(), False)

    def move(self, event):
        if not self.drag:
            return
        sx, sy, x, y, moved = self.drag
        dx, dy = event.x_root - sx, event.y_root - sy
        moved = moved or abs(dx) + abs(dy) > 5
        self.drag = (sx, sy, x, y, moved)
        if moved:
            self.root.geometry(f"+{x + dx}+{y + dy}")

    def release(self, _event):
        if not self.drag:
            return
        moved = self.drag[4]
        self.drag = None
        if moved:
            try:
                POSITION.write_text(json.dumps({"x": self.root.winfo_x(), "y": self.root.winfo_y()}), encoding="utf-8")
            except OSError:
                pass
        else:
            open_app(self.url, "widget=1&talk=1")

    def popup(self, event):
        self.drag = None
        self.menu.tk_popup(event.x_root, event.y_root)

    def draw(self):
        c, mid = self.canvas, SIZE / 2
        self.t += 0.05
        t = self.t * (2.2 if self.hover else 1)
        c.delete("all")
        c.create_oval(3, 3, SIZE - 3, SIZE - 3, fill="#070d1f", outline="#1d3157")
        # Each ring turns on its own, in its own direction.
        for radius, speed, parts, extent, width, colour in (
                (40, 22, 3, 62, 2, "#4cc9f0"), (34, -38, 2, 110, 1, "#9b8cff"), (28, 55, 4, 44, 2, "#6fd6ff"), (22, -80, 3, 70, 1, "#cfefff")):
            for i in range(parts):
                start = t * speed + i * 360 / parts
                c.create_arc(mid - radius, mid - radius, mid + radius, mid + radius, start=start % 360, extent=extent,
                             style="arc", outline=colour, width=width)
        pulse = 1 + 0.09 * math.sin(self.t * 2.4)
        for radius, colour in ((17, "#153a75"), (13, "#2a74c9"), (9, "#6fd6ff"), (5, "#eafaff")):
            r = radius * pulse
            c.create_oval(mid - r, mid - r, mid + r, mid + r, fill=colour, outline="")
        self.root.after(40, self.draw)


def main():
    ap = argparse.ArgumentParser(description="Floating JARVIS orb")
    ap.add_argument("--url", default=APP, help="address of your JARVIS app")
    args = ap.parse_args()
    if not args.url.startswith(("https://", "http://localhost", "http://127.0.0.1")):
        ap.error("--url must be https or localhost")
    if tk is None:
        raise SystemExit("tkinter is missing. Install it (Linux: sudo apt install python3-tk; macOS Homebrew: brew install python-tk).")
    Orb(args.url.split("?")[0].split("#")[0]).root.mainloop()


if __name__ == "__main__":
    main()

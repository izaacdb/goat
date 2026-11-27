#!/usr/bin/env python3
"""What the Agent status panel shows, as one JSON object on stdout.

Usage: collect.py <herdr terminal address> [--force-mcp]

Everything here is read-only: `hc get` for the terminal, the agent's Claude Code
transcript under ~/.claude/projects, the usage cache in ~/.claude.json, and
`claude mcp list` (slow, so its result is cached for MCP_TTL seconds).
"""

import json
import os
import re
import subprocess
import sys
import time

HOME = os.path.expanduser("~")
PROJECTS = os.path.join(HOME, ".claude", "projects")
MCP_CACHE = os.path.join(
    os.environ.get("HERDR_APP_HOME", os.path.join(HOME, ".config", "herdr-app")),
    "data", "agent-status-mcp.json",
)
MCP_TTL = 180.0
TAIL = 512 * 1024          # how much of a transcript's end we parse
SCAN = 12                  # transcripts considered when matching a session

MODELS = {
    "claude-opus-5": "Opus 5", "claude-opus-5-5": "Opus 5.5",
    "claude-sonnet-5": "Sonnet 5", "claude-sonnet-5-5": "Sonnet 5.5",
    "claude-haiku-5": "Haiku 5", "claude-haiku-5-5": "Haiku 5.5",
    "claude-fable-5": "Fable 5", "claude-fable-5-1": "Fable 5.1", "claude-fable-5-2": "Fable 5.2",
}


def model_name(mid):
    if not mid:
        return None
    if mid in MODELS:
        return MODELS[mid]
    m = re.match(r"claude-([a-z]+)-(\d+)(?:-(\d+))?", mid)
    if m:
        name = m.group(1).capitalize() + " " + m.group(2)
        return name + ("." + m.group(3) if m.group(3) else "")
    return mid


def run(argv, cwd=None, timeout=20):
    try:
        p = subprocess.run(argv, capture_output=True, text=True, cwd=cwd, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except Exception as e:                                    # noqa: BLE001
        return 1, "", str(e)


def tail_lines(path, size=TAIL):
    """The last whole JSON lines of a transcript, oldest first."""
    try:
        with open(path, "rb") as f:
            end = f.seek(0, os.SEEK_END)
            f.seek(max(0, end - size))
            chunk = f.read()
    except OSError:
        return []
    if end > size:
        chunk = chunk.split(b"\n", 1)[-1]
    out = []
    for line in chunk.split(b"\n"):
        if not line.strip():
            continue
        try:
            out.append(json.loads(line))
        except ValueError:
            continue
    return out


def count_lines(path):
    """(lines, typed prompts) without holding the file in memory."""
    lines = prompts = 0
    needle = b'"promptSource":"typed"'
    try:
        with open(path, "rb") as f:
            carry = b""
            while True:
                chunk = f.read(1 << 20)
                if not chunk:
                    break
                lines += chunk.count(b"\n")
                prompts += (carry + chunk).count(needle)
                carry = chunk[-len(needle):]
    except OSError:
        return 0, 0
    return lines, prompts


def last_title(path):
    for d in reversed(tail_lines(path, 128 * 1024)):
        if d.get("type") == "ai-title" and d.get("aiTitle"):
            return d["aiTitle"]
    return None


def pick_session(cwd, title):
    """The transcript for this agent: same folder, then its title, then newest."""
    slug = re.sub(r"[^A-Za-z0-9]", "-", cwd or "")
    folder = os.path.join(PROJECTS, slug)
    files = []
    if os.path.isdir(folder):
        files = [os.path.join(folder, f) for f in os.listdir(folder) if f.endswith(".jsonl")]
    if not files and os.path.isdir(PROJECTS):
        for d in os.listdir(PROJECTS):
            p = os.path.join(PROJECTS, d)
            if os.path.isdir(p):
                files += [os.path.join(p, f) for f in os.listdir(p) if f.endswith(".jsonl")]
    if not files:
        return None
    files.sort(key=lambda p: os.path.getmtime(p), reverse=True)
    files = files[:SCAN]
    if title:
        for p in files:
            if last_title(p) == title:
                return p
    return files[0]


def session_facts(path, brief=False):
    # Pasted images and big tool results can fill the last megabytes of a transcript,
    # so widen the window until a reply with usage in it turns up.
    lines = []
    for size in (TAIL, 4 * TAIL, 32 * TAIL):
        lines = tail_lines(path, size)
        if any(d.get("type") == "assistant" and (d.get("message") or {}).get("usage") for d in lines):
            break
    out = {"file": path, "bytes": os.path.getsize(path), "updated_ms": int(os.path.getmtime(path) * 1000)}
    for d in reversed(lines):
        if out.get("model") is None and d.get("type") == "assistant" and (d.get("message") or {}).get("usage"):
            msg = d.get("message") or {}
            u = msg.get("usage") or {}
            out["model"] = msg.get("model")
            out["effort"] = d.get("effort")
            out["ctx"] = {
                "input": u.get("input_tokens") or 0,
                "cache_read": u.get("cache_read_input_tokens") or 0,
                "cache_write": u.get("cache_creation_input_tokens") or 0,
                "output": u.get("output_tokens") or 0,
            }
            out["ctx_total"] = sum(out["ctx"].values())
        if out.get("last_reply") is None and d.get("type") == "assistant" and d.get("timestamp"):
            out["last_reply"] = d["timestamp"]
        if out.get("last_prompt") is None and d.get("type") == "user" \
                and d.get("promptSource") == "typed" and d.get("timestamp"):
            out["last_prompt"] = d["timestamp"]
        if out.get("session") is None and d.get("sessionId"):
            out["session"] = d.get("sessionId")
        if out.get("version") is None and d.get("version"):
            out["version"] = d.get("version")
        if out.get("title") is None and d.get("type") == "ai-title":
            out["title"] = d.get("aiTitle")
        if all(key in out for key in ("model", "session", "version", "title", "last_reply", "last_prompt")):
            break
    out["model_name"] = model_name(out.get("model"))
    if not brief:
        out["lines"], out["prompts"] = count_lines(path)
    return out


MAX_LOG = 500
SNIPPET = 240


def text_of(message):
    """The words of a message: a string, or the text blocks of a content list."""
    content = (message or {}).get("content")
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts = []
        for block in content:
            if isinstance(block, dict) and block.get("type") == "text" and block.get("text"):
                parts.append(block["text"])
        return "\n".join(parts).strip()
    return ""


def chat_log(path, limit=MAX_LOG):
    """Every message of a session with the time it was sent.

    Read straight from the transcript Claude Code already writes, so the log costs
    the conversation nothing. Tool calls, attachments and meta lines are left out;
    what is left is what a person would call the conversation."""
    out = []
    try:
        with open(path) as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    d = json.loads(line)
                except ValueError:
                    continue
                kind = d.get("type")
                if kind not in ("user", "assistant") or d.get("isMeta"):
                    continue
                if kind == "user" and d.get("promptSource") not in ("typed", "paste", None):
                    continue
                body = text_of(d.get("message"))
                if not body:
                    continue
                if kind == "user" and body.startswith("<") and body.endswith(">"):
                    continue                       # command and reminder plumbing
                out.append({
                    "ts": d.get("timestamp"),
                    "role": kind,
                    "model": model_name((d.get("message") or {}).get("model")) if kind == "assistant" else None,
                    "effort": d.get("effort") if kind == "assistant" else None,
                    "thinking_ms": d.get("thinkingDurationMs") if kind == "assistant" else None,
                    "chars": len(body),
                    "text": body[:SNIPPET] + ("…" if len(body) > SNIPPET else ""),
                })
    except OSError:
        return []
    # Consecutive assistant lines are one reply split over blocks; keep the first.
    merged = []
    for row in out:
        if merged and row["role"] == "assistant" and merged[-1]["role"] == "assistant" \
                and merged[-1]["ts"] and row["ts"] and row["ts"][:16] == merged[-1]["ts"][:16]:
            merged[-1]["chars"] += row["chars"]
            continue
        merged.append(row)
    return merged[-limit:]


def limits():
    try:
        with open(os.path.join(HOME, ".claude.json")) as f:
            cached = json.load(f).get("cachedUsageUtilization") or {}
    except (OSError, ValueError):
        return None
    u = cached.get("utilization") or {}
    out = {"fetched_ms": cached.get("fetchedAtMs")}
    for key in ("five_hour", "seven_day", "seven_day_opus"):
        v = u.get(key)
        if isinstance(v, dict) and v.get("utilization") is not None:
            out[key] = {"pct": v.get("utilization"), "resets_at": v.get("resets_at")}
    return out


MCP_LINE = re.compile(r"^(?P<name>.+?): (?P<target>\S.*?) - (?P<mark>[✔✓✘✗!])\s*(?P<note>.*)$")


def mcp(cwd, force):
    now = time.time()
    if not force:
        try:
            with open(MCP_CACHE) as f:
                cached = json.load(f)
            if now - cached.get("checked", 0) < MCP_TTL:
                return cached
        except (OSError, ValueError):
            pass
    code, out, err = run(["claude", "mcp", "list"], cwd=cwd, timeout=60)
    servers = []
    for line in (out or "").splitlines():
        m = MCP_LINE.match(line.strip())
        if not m:
            continue
        mark, note = m.group("mark"), m.group("note").strip()
        # The mark alone decides: a failed server's note can mention authorization
        # ("Authorization header is badly formatted") without needing a login.
        state = "ok" if mark in "✔✓" else ("auth" if mark == "!" else "failed")
        servers.append({
            "name": m.group("name").strip(),
            "state": state,
            "note": re.sub(r"^[—-]\s*", "", note),
        })
    result = {
        "checked": now,
        "servers": servers,
        "ok": sum(1 for s in servers if s["state"] == "ok"),
        "failed": sum(1 for s in servers if s["state"] == "failed"),
        "auth": sum(1 for s in servers if s["state"] == "auth"),
        "error": None if servers else (err or out or "claude mcp list said nothing").strip()[:160],
    }
    try:
        os.makedirs(os.path.dirname(MCP_CACHE), exist_ok=True)
        tmp = MCP_CACHE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(result, f)
        os.replace(tmp, MCP_CACHE)
    except OSError:
        pass
    return result


KYA_APP = "/Applications/KeepingYouAwake.app"
KYA_PROC = "KeepingYouAwake"


def etime_seconds(text):
    """[[dd-]hh:]mm:ss from ps -o etime= as seconds."""
    text = (text or "").strip()
    if not text:
        return None
    days, _, rest = text.rpartition("-") if "-" in text else ("0", "", text)
    parts = [int(x) for x in rest.split(":")] if rest else []
    while len(parts) < 3:
        parts.insert(0, 0)
    h, m, s = parts[-3:]
    return int(days or 0) * 86400 + h * 3600 + m * 60 + s


def kya_installed(running):
    """Installed anywhere LaunchServices knows about, not just /Applications."""
    if running or os.path.isdir(KYA_APP):
        return True
    code, _, _ = run(["open", "-Ra", KYA_PROC], timeout=10)
    return code == 0


def awake_state():
    """Is the coffee cup lit? KeepingYouAwake holds sleep off with a caffeinate of
    its own, so its child process is the honest answer, whoever flipped the switch.

    Without the app this stays {"on": False, "installed": False} and the panel
    shows a dead toggle; nothing else in the panel depends on it."""
    out = {"on": False, "since": None, "app": "KeepingYouAwake",
           "installed": False, "running": False}
    code, pids, _ = run(["pgrep", "-x", KYA_PROC], timeout=5)
    app_pids = [p for p in (pids or "").split() if p]
    out["running"] = bool(code == 0 and app_pids)
    out["installed"] = kya_installed(out["running"])
    if not out["running"]:
        return out
    code, caffs, _ = run(["pgrep", "-x", "caffeinate"], timeout=5)
    for pid in (caffs or "").split():
        code, info, _ = run(["ps", "-o", "ppid=,etime=", "-p", pid], timeout=5)
        bits = (info or "").split()
        if len(bits) >= 2 and bits[0] in app_pids:
            out["on"] = True
            secs = etime_seconds(bits[1])
            out["since"] = int((time.time() - secs) * 1000) if secs is not None else None
            break
    return out


def awake_set(on):
    """Flip KeepingYouAwake through its URL scheme, then report what it did."""
    state = awake_state()
    if not state["installed"]:
        return state
    if on and not state["running"]:
        run(["open", "-g", "-a", KYA_APP], timeout=15)
        time.sleep(1.0)
    run(["open", "-g", f"keepingyouawake:///{'activate' if on else 'deactivate'}"], timeout=15)
    for _ in range(12):                      # the app answers in well under a second
        time.sleep(0.15)
        state = awake_state()
        if state["on"] == bool(on):
            break
    return state


def main():
    addr = sys.argv[1] if len(sys.argv) > 1 else ""
    force = "--force-mcp" in sys.argv
    brief = "--brief" in sys.argv
    wants_log = "--log" in sys.argv
    want = None
    if "--awake" in sys.argv:
        at = sys.argv.index("--awake") + 1
        want = sys.argv[at] == "on" if at < len(sys.argv) else None
    out = {"address": addr, "agent": None, "session": None}
    if not brief and not wants_log:
        out["limits"] = limits()
        out["mcp"] = None
        out["awake"] = awake_set(want) if want is not None else awake_state()

    term = {}
    if addr:
        code, stdout, _ = run(["hc", "get", addr], timeout=10)
        if code == 0:
            try:
                term = json.loads(stdout)
            except ValueError:
                term = {}
    fg = term.get("foreground") or {}
    cwd = fg.get("cwd") or term.get("cwd") or ""
    out["agent"] = {
        "app": (term.get("status") or {}).get("app"),
        "state": (term.get("status") or {}).get("state"),
        "msg": (term.get("status") or {}).get("msg"),
        "title": term.get("title"),
        "cwd": cwd,
        "pid": fg.get("pid"),
        "version": fg.get("name"),
        "program": (fg.get("argv") or [None])[0],
    }
    if not brief and not wants_log:
        out["mcp"] = mcp(cwd or None, force)

    if (out["agent"]["app"] or "").startswith("claude") or out["agent"]["program"] == "claude":
        path = pick_session(cwd, term.get("title"))
        if path:
            out["session"] = session_facts(path, brief or wants_log)
            if wants_log:
                out["log"] = chat_log(path)
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()

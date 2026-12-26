#!/usr/bin/env python3
"""Build city/state.json for the public operations-city dashboard.

Usage:
    python3 build_state.py tasks.json todos.json [blocked.json] > state.json

Inputs
    tasks.json    output of `tools tasks list --json`
    todos.json    output of `tools todos list --json`
    blocked.json  optional JSON array of `tools todos get --include all --json`
                  objects for the open todos that report blocked_by_count > 0

Privacy contract (also in ../README.md): this file publishes role labels,
company ids, worker counts and the states working / waiting / idle / blocked.
It never publishes todo titles, task briefs, channel names, topics, leads,
customers, revenue or any plan text. Every published string comes from the
fixed vocabulary below or from a company table, never from tool payload text.
"""

import hashlib
import json
import re
import sys
from datetime import datetime, timedelta, timezone

NPT = timezone(timedelta(hours=5, minutes=45))

COMPANIES = [
    # id, display name, one-line function (public, generic)
    ("head", "Head Office", "Direction, platform and the founder's room"),
    ("research", "Research", "Picks what we cover next"),
    ("production", "Production", "Makes the films"),
    ("publishing", "Publishing", "Uploads, scheduling and packaging"),
    ("community", "Community", "Talks to viewers"),
    ("learning", "Learning", "Storytelling and craft"),
    ("testing", "Testing", "Quality gates and review"),
    ("infra", "Security & Infrastructure", "App, hosting and render farm"),
    ("sales", "Sales", "Outreach and revenue"),
    ("analysis", "Analysis", "Watches the city and decides what to improve"),
]
COMPANY_IDS = [c[0] for c in COMPANIES]

# name -> (company, public role label). Keys are lowercased task-agent names.
# Labels are curated so nothing about strategy, channels, topics or money
# leaks through a role name.
ROLE_TABLE = {
    "analytics desk": ("analysis", "Analytics"),
    "packaging desk": ("publishing", "Packaging"),
    "storytelling engine": ("learning", "Storytelling engine"),
    "render speed and free gpu": ("infra", "Render speed"),
    "blender starter kit": ("production", "3D starter kit"),
    "framedstudio dashboard lock-down": ("infra", "Dashboard security"),
    "clay 3d and city diorama reels": ("production", "3D reel desk"),
    "story loop skill and ui-mockup reels": ("learning", "Script engine"),
    "overnight money push: promo videos": ("sales", "Promo desk"),
    "look-test film, toi style": ("production", "Look test"),
    "framedclone build line": ("infra", "App build line"),
    "first sale: offer and prospects": ("sales", "First sale"),
    "viral structure research": ("research", "Structure research"),
    "deep index back catalogue": ("publishing", "Back catalogue"),
    "deep index daily production": ("production", "Docs daily film"),
    "release and apk budget": ("infra", "Release pipeline"),
    "app qa harness": ("testing", "QA harness"),
    "zippycast daily production": ("production", "Tech channel daily"),
    "deep index shorts production": ("production", "Shorts daily"),
    "deep index docs uploads": ("publishing", "Upload desk"),
    "zippycast comment replies": ("community", "Comment replies"),
    "instinct-to-instinct": ("head", "Peer channel"),
    "agent mail notification manager": ("head", "Mail desk"),
    "proactive value creation": ("analysis", "Proactive desk"),
    # by name, not by keyword: the keyword rules put several of these in the wrong
    # company (a design desk in infra because its brief mentions "app"), and a city
    # whose floors lie about who works where is worse than a small city
    "website security and access": ("infra", "Access review"),
    "dropshipping: winning product": ("sales", "Product test"),
    "city experience and design": ("production", "Design desk"),
    "city camera and presets": ("production", "Camera desk"),
    "city load time": ("infra", "Load time"),
    "city performance budget": ("infra", "Performance"),
    "city lighting module": ("production", "Lighting"),
    "city architecture module": ("production", "Architecture"),
    "city rooms and tablet": ("production", "Rooms and tablet"),
    "channel metrics desk": ("analysis", "Channel metrics"),
    "city analysis desk": ("analysis", "City analysis"),
}

# Fallback for agents hired after this file was written: keyword -> company.
# The label always comes from this table, never from the agent's own text.
KEYWORD_RULES = [
    (r"\bqa\b|quality|review|test", "testing", "QA desk"),
    (r"comment|community|repl", "community", "Community desk"),
    (r"upload|publish|schedul|packag|catalog", "publishing", "Publishing desk"),
    (r"research|topic|trend|structur", "research", "Research desk"),
    (r"stor|script|learning|craft|teach", "learning", "Learning desk"),
    (r"render|gpu|infra|host|deploy|app|android|build|security", "infra", "Infra desk"),
    (r"sale|lead|outreach|offer|money|revenue|price", "sales", "Sales desk"),
    (r"film|reel|short|video|production|edit|blender|3d|animation", "production", "Production desk"),
]
DEFAULT_ROLE = ("head", "Desk")


def classify(name, brief):
    key = (name or "").strip().lower()
    if key in ROLE_TABLE:
        return ROLE_TABLE[key]
    hay = (key + " " + (brief or "")[:240]).lower()
    for pattern, company, label in KEYWORD_RULES:
        if re.search(pattern, hay):
            return (company, label)
    return DEFAULT_ROLE


def worker_id(agent_id):
    return "w" + hashlib.sha1(agent_id.encode("utf-8")).hexdigest()[:6]


def load(path):
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    tasks = load(sys.argv[1])
    todos = load(sys.argv[2])
    blocked = []
    if len(sys.argv) > 3:
        try:
            blocked = load(sys.argv[3])
        except Exception:
            blocked = []

    todo_owner = {}
    for t in todos.get("todos", []):
        todo_owner[t["id"]] = t.get("owner")

    agents = tasks.get("task_agents", [])
    todo_to_worker = {}
    workers = []

    for a in agents:
        name = a.get("name") or ""
        company, label = classify(name, a.get("task") or "")
        linked = [t for t in (a.get("linked_todos") or []) if t.get("status") == "open"]
        owners = [t.get("owner") for t in linked]
        is_blocked = any((t.get("blocked_by_count") or 0) > 0 for t in linked)

        if is_blocked:
            state = "blocked"
        elif "agent" in owners:
            state = "working"
        elif owners:
            # the only open work is owned by the user or the outside world
            state = "waiting"
        else:
            state = "idle"

        wid = worker_id(a["agent_id"])
        for t in linked:
            todo_to_worker[t["id"]] = wid

        workers.append(
            {
                "id": wid,
                "role": label,
                "company": company,
                "state": state,
                "wakes": len(a.get("wake_schedules") or []),
                "expires": a.get("expires_at"),
            }
        )

    # Handoffs: worker whose todo is blocked by another worker's todo walks to
    # that worker's company. Real dependency edges only.
    links = []
    for item in blocked:
        todo = item.get("todo") or {}
        src = todo_to_worker.get(todo.get("id"))
        if not src:
            continue
        for blocker in todo.get("blocked_by") or []:
            bid = blocker.get("id") if isinstance(blocker, dict) else blocker
            dst = todo_to_worker.get(bid)
            if dst and dst != src and {"from": src, "to": dst} not in links:
                links.append({"from": src, "to": dst})

    # Stable desk order inside each company so workers keep their seat.
    workers.sort(key=lambda w: (COMPANY_IDS.index(w["company"]), w["id"]))

    companies = []
    for cid, cname, purpose in COMPANIES:
        crew = [w for w in workers if w["company"] == cid]
        companies.append(
            {
                "id": cid,
                "name": cname,
                "purpose": purpose,
                "workers": len(crew),
                "working": sum(1 for w in crew if w["state"] == "working"),
                "waiting": sum(1 for w in crew if w["state"] == "waiting"),
                "idle": sum(1 for w in crew if w["state"] == "idle"),
                "blocked": sum(1 for w in crew if w["state"] == "blocked"),
            }
        )

    now = datetime.now(NPT)
    state = {
        "schema": 1,
        "generated_at": now.isoformat(timespec="seconds"),
        "generated_at_utc": now.astimezone(timezone.utc).isoformat(timespec="seconds"),
        "totals": {
            "workers": len(workers),
            "working": sum(1 for w in workers if w["state"] == "working"),
            "waiting": sum(1 for w in workers if w["state"] == "waiting"),
            "idle": sum(1 for w in workers if w["state"] == "idle"),
            "blocked": sum(1 for w in workers if w["state"] == "blocked"),
        },
        "companies": companies,
        "workers": workers,
        "links": links,
    }
    json.dump(state, sys.stdout, indent=1, ensure_ascii=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()

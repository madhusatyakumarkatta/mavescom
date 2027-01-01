"""Fetch public GitHub activity & repositories for madhusatyakumarkatta and update timeline.json.

Uses only Python stdlib. Supports optional GITHUB_TOKEN env var to avoid rate
limits, falls back to public HTML pages when the REST API is unavailable, and
only rewrites timeline.json when actual events, stats, or projects change.
"""

from __future__ import annotations

import datetime as _dt
import html as _html
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Tuple
from urllib.parse import urlsplit

BASE_DIR = Path(__file__).resolve().parent
TIMELINE_FILE = BASE_DIR / "timeline.json"
USERNAME = os.environ.get("GITHUB_USERNAME", "madhusatyakumarkatta")
USER_AGENT = "mavescom-timeline-sync"
TIMEOUT = 8

# Optional curated copy/tech overrides keyed by lowercase repo name.
# Any public repo NOT listed here still appears automatically from GitHub;
# any repo made private/deleted is dropped automatically on the next sync.
PROJECT_OVERRIDES: Dict[str, Dict[str, Any]] = {
    "goblin": {
        "name": "goblin",
        "desc": "AI-powered GitHub project, plugin, and skill finder with an SSRF-safe URL scraper that inspects READMEs, skills, and MCP configs from a terminal REPL — includes a Blood 0.0.28 port (goblin-blood/) on the red-goblin branch.",
        "tech": ["python", "blood", "rich", "httpx"],
    },
    "kriti": {
        "name": "Kriti",
        "desc": "Minimalist, open-source Android music player engineered in Kotlin to eliminate latency and telemetry bloat with custom audio decoding.",
        "tech": ["android", "kotlin", "exoplayer"],
    },
    "temp": {
        "name": "temp",
        "desc": "Account-free online clipboard for temporary text and file sharing with 8-character access codes, server-enforced UTC expiry, and automatic storage cleanup.",
        "tech": ["typescript", "next.js", "supabase"],
    },
    "niriksh": {
        "name": "Niriksh",
        "desc": "Domain-specific semantic search engine helping civil engineers, contractors, and MSMEs query Indian BIS/IS standards with automated compliance checks.",
        "tech": ["python", "lancedb", "streamlit"],
    },
    "mavescom": {
        "name": "mavescom",
        "desc": "Personal desktop-style website, writing archive, and static site built with Starlette, Jinja2, Tailwind CSS, and deployed on Vercel.",
        "tech": ["javascript", "python", "tailwindcss"],
    },
}


def _host_of(url: str) -> str:
    if not url or url.startswith("/"):
        return ""
    host = urlsplit(url).netloc
    return host[4:] if host.startswith("www.") else host


def _get(url: str, accept: str = "application/vnd.github+json") -> str:
    headers = {"User-Agent": USER_AGENT, "Accept": accept}
    token = (os.environ.get("GITHUB_TOKEN") or "").strip()
    if token and "api.github.com" in url:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def _fetch_profile_api() -> Dict[str, Any] | None:
    try:
        data = json.loads(_get(f"https://api.github.com/users/{USERNAME}"))
        if isinstance(data, dict) and data.get("login"):
            return data
    except Exception:
        pass
    return None


def _fetch_repos_api() -> List[Dict[str, Any]] | None:
    try:
        data = json.loads(
            _get(f"https://api.github.com/users/{USERNAME}/repos?sort=pushed&per_page=100")
        )
        if isinstance(data, list):
            return [r for r in data if isinstance(r, dict) and not r.get("private")]
    except Exception:
        pass
    return None


def _fetch_repos_html() -> List[Dict[str, Any]]:
    raw = _get(f"https://github.com/{USERNAME}?tab=repositories", accept="text/html")
    repos: List[Dict[str, Any]] = []
    for block in raw.split('<li class="col-12 d-flex')[1:]:
        nm = re.search(r'itemprop="name codeRepository"[^>]*>\s*([^<\s]+)\s*<', block)
        if not nm:
            continue
        dm = re.search(r'itemprop="description"[^>]*>\s*(.*?)\s*</p>', block, re.S)
        lm = re.search(r'itemprop="programmingLanguage"[^>]*>([^<]+)<', block)
        tm = re.search(r'<relative-time[^>]*datetime="([^"]+)"', block)
        desc = _html.unescape(re.sub(r"<[^>]+>", "", dm.group(1)).strip()) if dm else ""
        repos.append({
            "name": nm.group(1),
            "description": desc,
            "language": lm.group(1).strip() if lm else "",
            "pushed_at": tm.group(1) if tm else "",
            "created_at": "",
            "fork": "Forked from" in block,
            "html_url": f"https://github.com/{USERNAME}/{nm.group(1)}",
        })
    return repos


def _fetch_contributions() -> Tuple[int | None, int | None]:
    try:
        raw = _get(f"https://github.com/users/{USERNAME}/contributions", accept="text/html")
        total = None
        m = re.search(r"(\d[\d,]*)\s+contributions?\s+in\s+the\s+last\s+year", raw)
        if m:
            total = int(m.group(1).replace(",", ""))
        active_days = len(re.findall(r'data-date="[^"]+"[^>]*data-level="[1-4]"', raw))
        return total, active_days
    except Exception:
        return None, None


def _short_date(iso: str) -> str:
    return iso[:10] if iso and len(iso) >= 10 else ""


def _repo_detail(repo: Dict[str, Any]) -> str:
    desc = (repo.get("description") or "").strip()
    if desc:
        return desc
    name = (repo.get("name") or "").lower()
    if name == USERNAME.lower():
        return "profile README"
    if repo.get("fork"):
        return "forked repository"
    return ""


def _build_projects(repos: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    # Exclude the special GitHub profile README repo
    sorted_repos = sorted(
        [r for r in repos if (r.get("name") or "").strip().lower() != USERNAME.lower()],
        key=lambda r: r.get("pushed_at") or "",
        reverse=True,
    )
    projects: List[Dict[str, Any]] = []
    for repo in sorted_repos:
        raw_name = (repo.get("name") or "").strip()
        if not raw_name:
            continue
        key = raw_name.lower()
        override = PROJECT_OVERRIDES.get(key, {})
        gh_lang = (repo.get("language") or "").strip().lower()
        gh_desc = (repo.get("description") or "").strip()
        topics = [str(t).lower() for t in (repo.get("topics") or []) if t]
        url = repo.get("html_url") or f"https://github.com/{USERNAME}/{raw_name}"

        if override.get("tech"):
            tech = list(override["tech"])
        else:
            tech = []
            if gh_lang:
                tech.append(gh_lang)
            for t in topics[:3]:
                if t not in tech:
                    tech.append(t)

        desc = override.get("desc") or gh_desc or (
            "Forked open-source repository." if repo.get("fork") else "Public GitHub repository."
        )
        status = override.get("status") or (
            "in progress" if "under-progress" in gh_desc.lower() or "wip" in topics else ""
        )

        entry: Dict[str, Any] = {
            "name": override.get("name") or raw_name,
            "desc": desc,
            "tech": tech,
            "link": url,
            "host": _host_of(url),
            "pushed": _short_date(repo.get("pushed_at") or ""),
        }
        if status:
            entry["status"] = status
        projects.append(entry)
    return projects


def fetch_timeline(existing: Dict[str, Any] | None = None) -> Dict[str, Any] | None:
    profile = _fetch_profile_api()
    repos = _fetch_repos_api()
    used_html_fallback = False
    if repos is None:
        try:
            repos = _fetch_repos_html()
            used_html_fallback = True
        except Exception as exc:
            print(f"[timeline] Could not fetch GitHub repos: {exc}", file=sys.stderr)
            return None

    contrib_total, active_days = _fetch_contributions()

    old_stats = (existing or {}).get("stats", {})
    old_events = (existing or {}).get("events", [])
    old_created: Dict[str, str] = {}
    for ev in old_events:
        title = ev.get("title", "")
        if ev.get("kind") in ("create", "fork") and ev.get("date"):
            repo_name = title.split(" ", 1)[-1].strip().lower()
            old_created[repo_name] = ev["date"]

    joined = (
        _short_date(profile.get("created_at", ""))
        if profile
        else old_stats.get("joined", "")
    )
    stats: Dict[str, Any] = {
        "username": USERNAME,
        "profile_url": f"https://github.com/{USERNAME}",
        "joined": joined,
        "public_repos": (
            int(profile["public_repos"])
            if profile and profile.get("public_repos") is not None
            else len(repos)
        ),
        "followers": (
            int(profile["followers"])
            if profile and profile.get("followers") is not None
            else int(old_stats.get("followers", 0))
        ),
        "contributions": (
            contrib_total
            if contrib_total is not None
            else int(old_stats.get("contributions", 0))
        ),
        "active_days": (
            active_days
            if active_days is not None
            else int(old_stats.get("active_days", 0))
        ),
        "updated": _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%d"),
    }

    events: List[Dict[str, str]] = []
    seen = set()

    def _add(date: str, kind: str, title: str, detail: str, lang: str, url: str) -> None:
        if not date:
            return
        key = (date, kind, title.lower())
        if key in seen:
            return
        seen.add(key)
        events.append({
            "date": date,
            "kind": kind,
            "title": title,
            "detail": detail,
            "lang": lang or "",
            "url": url,
        })

    for repo in repos:
        name = (repo.get("name") or "").strip()
        if not name:
            continue
        url = repo.get("html_url") or f"https://github.com/{USERNAME}/{name}"
        lang = (repo.get("language") or "").strip()
        detail = _repo_detail(repo)
        pushed = _short_date(repo.get("pushed_at") or "")
        created = _short_date(repo.get("created_at") or "") or old_created.get(name.lower(), "")
        is_fork = bool(repo.get("fork"))

        if pushed and pushed != created:
            _add(pushed, "push", f"pushed to {name}", detail, lang, url)
        if created:
            kind = "fork" if is_fork else "create"
            verb = "forked" if is_fork else "created"
            _add(created, kind, f"{verb} {name}", detail, lang, url)
        elif pushed and used_html_fallback:
            _add(pushed, "push", f"pushed to {name}", detail, lang, url)

    if joined:
        _add(joined, "join", "joined GitHub", f"@{USERNAME}", "", f"https://github.com/{USERNAME}")

    kind_rank = {"push": 0, "fork": 1, "create": 2, "join": 3}
    events.sort(key=lambda e: (e["date"], -kind_rank.get(e["kind"], 9)), reverse=True)

    projects = _build_projects(repos)

    return {"stats": stats, "events": events, "projects": projects}


def _semantic_key(data: Dict[str, Any] | None) -> str:
    if not data:
        return ""
    stats = {k: v for k, v in (data.get("stats") or {}).items() if k != "updated"}
    return json.dumps(
        {
            "stats": stats,
            "events": data.get("events") or [],
            "projects": data.get("projects") or [],
        },
        sort_keys=True,
    )


def load_timeline_file(path: Path = TIMELINE_FILE) -> Dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("events"), list) and isinstance(data.get("stats"), dict):
            return data
    except Exception:
        pass
    return None


def refresh_timeline_file(path: Path = TIMELINE_FILE, force: bool = False) -> Tuple[Dict[str, Any] | None, bool]:
    """Refresh timeline.json (events, stats, public projects) from GitHub if changed."""
    existing = load_timeline_file(path)
    fresh = fetch_timeline(existing)
    if fresh is None:
        return existing, False
    changed = force or _semantic_key(fresh) != _semantic_key(existing)
    if changed:
        path.write_text(json.dumps(fresh, indent=2) + "\n", encoding="utf-8")
    return fresh if changed else existing, changed


def main() -> int:
    force = "--force" in sys.argv[1:]
    data, changed = refresh_timeline_file(force=force)
    if data is None:
        print("[timeline] No data fetched and no existing timeline.json.", file=sys.stderr)
        return 0
    if changed:
        print(
            f"[timeline] Updated timeline.json: {len(data['events'])} events, "
            f"{len(data.get('projects', []))} public projects, "
            f"{data['stats'].get('contributions', 0)} contributions."
        )
    else:
        print("[timeline] No changes detected.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

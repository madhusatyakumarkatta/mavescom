import os
import re
import json
import time
import yaml
from pathlib import Path
from typing import List, Dict, Any, Tuple
from urllib.parse import quote, unquote, urlsplit
import jinja2
from markdown_it import MarkdownIt
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import HTMLResponse, RedirectResponse, JSONResponse, Response, FileResponse
from starlette.routing import Route, Mount
from starlette.staticfiles import StaticFiles
import uvicorn

BASE_DIR = Path(__file__).resolve().parent
CONTENT_DIR = BASE_DIR / "content"
STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "templates"
SITE_URL = os.environ.get("SITE_URL", "https://mavescom.vercel.app").rstrip("/")

md_parser = MarkdownIt("commonmark", {"html": False})

class TeraEnv(jinja2.Environment):
    def preprocess(self, source, name, filename=None):
        return source.replace("self::", "")

jinja_env = TeraEnv(
    loader=jinja2.FileSystemLoader(str(TEMPLATES_DIR)),
    autoescape=jinja2.select_autoescape(["html", "xml"])
)

def tera_default(val, default_value="", value=None, boolean=False):
    target = value if value is not None else default_value
    return val if val else target

jinja_env.filters["default"] = tera_default
jinja_env.filters["json_encode"] = json.dumps
jinja_env.globals["site_url"] = SITE_URL

PROJECTS_DATA = [
    {
        "type": "Public Repositories",
        "array": [
            {
                "name": "goblin",
                "desc": "AI-powered GitHub project, plugin, and skill finder with an SSRF-safe URL scraper that inspects READMEs, skills, and MCP configs from a terminal REPL — includes a Blood 0.0.28 port (goblin-blood/) on the red-goblin branch.",
                "tech": ["python", "blood", "rich", "httpx"],
                "link": "https://github.com/madhusatyakumarkatta/goblin"
            },
            {
                "name": "Kriti",
                "desc": "Minimalist, open-source Android music player engineered in Kotlin to eliminate latency and telemetry bloat with custom audio decoding.",
                "tech": ["android", "kotlin", "exoplayer"],
                "link": "https://github.com/madhusatyakumarkatta/kriti"
            },
            {
                "name": "temp",
                "desc": "Account-free online clipboard for temporary text and file sharing with 8-character access codes, server-enforced UTC expiry, and automatic storage cleanup.",
                "tech": ["typescript", "next.js", "supabase"],
                "link": "https://github.com/madhusatyakumarkatta/temp"
            },
            {
                "name": "Niriksh",
                "desc": "Domain-specific semantic search engine helping civil engineers, contractors, and MSMEs query Indian BIS/IS standards with automated compliance checks.",
                "tech": ["typescript", "next.js", "python"],
                "link": "https://github.com/madhusatyakumarkatta/niriksh"
            },
            {
                "name": "mavescom",
                "desc": "Personal desktop-style website, writing archive, and static site built with Starlette, Jinja2, Tailwind CSS, and deployed on Vercel.",
                "tech": ["javascript", "python", "tailwindcss"],
                "link": "https://github.com/madhusatyakumarkatta/mavescom"
            }
        ]
    }
]

TIMELINE_STATS = {
    "username": "madhusatyakumarkatta",
    "profile_url": "https://github.com/madhusatyakumarkatta",
    "joined": "2026-01-14",
    "public_repos": 6,
    "followers": 12,
    "contributions": 330,
    "active_days": 67,
    "updated": "2027-01-02",
}

TIMELINE_DATA: List[Dict[str, str]] = [
    {
        "date": "2027-01-01",
        "kind": "push",
        "title": "pushed to mavescom",
        "detail": "com itself ig.",
        "lang": "JavaScript",
        "url": "https://github.com/madhusatyakumarkatta/mavescom",
    },
    {
        "date": "2026-12-31",
        "kind": "push",
        "title": "pushed to niriksh",
        "detail": "forked BIS/IS standards search engine",
        "lang": "Python",
        "url": "https://github.com/madhusatyakumarkatta/niriksh",
    },
    {
        "date": "2026-12-31",
        "kind": "push",
        "title": "pushed to madhusatyakumarkatta",
        "detail": "profile README",
        "lang": "",
        "url": "https://github.com/madhusatyakumarkatta/madhusatyakumarkatta",
    },
    {
        "date": "2026-12-30",
        "kind": "push",
        "title": "pushed to goblin",
        "detail": "terminal ai agent",
        "lang": "Python",
        "url": "https://github.com/madhusatyakumarkatta/goblin",
    },
    {
        "date": "2026-12-29",
        "kind": "create",
        "title": "created goblin",
        "detail": "terminal ai agent",
        "lang": "Python",
        "url": "https://github.com/madhusatyakumarkatta/goblin",
    },
    {
        "date": "2026-12-26",
        "kind": "push",
        "title": "pushed to temp",
        "detail": "by doing",
        "lang": "TypeScript",
        "url": "https://github.com/madhusatyakumarkatta/temp",
    },
    {
        "date": "2026-12-03",
        "kind": "fork",
        "title": "forked niriksh",
        "detail": "BIS standards recommendation engine",
        "lang": "Python",
        "url": "https://github.com/madhusatyakumarkatta/niriksh",
    },
    {
        "date": "2026-12-03",
        "kind": "push",
        "title": "pushed to kriti",
        "detail": "open-source Android music player",
        "lang": "Kotlin",
        "url": "https://github.com/madhusatyakumarkatta/kriti",
    },
    {
        "date": "2026-11-01",
        "kind": "create",
        "title": "created mavescom",
        "detail": "com itself ig.",
        "lang": "JavaScript",
        "url": "https://github.com/madhusatyakumarkatta/mavescom",
    },
    {
        "date": "2026-10-22",
        "kind": "create",
        "title": "created temp",
        "detail": "by doing",
        "lang": "TypeScript",
        "url": "https://github.com/madhusatyakumarkatta/temp",
    },
    {
        "date": "2026-10-01",
        "kind": "create",
        "title": "created madhusatyakumarkatta",
        "detail": "GitHub profile README",
        "lang": "",
        "url": "https://github.com/madhusatyakumarkatta/madhusatyakumarkatta",
    },
    {
        "date": "2026-09-16",
        "kind": "create",
        "title": "created kriti",
        "detail": "Android music player in Kotlin",
        "lang": "Kotlin",
        "url": "https://github.com/madhusatyakumarkatta/kriti",
    },
    {
        "date": "2026-01-14",
        "kind": "join",
        "title": "joined GitHub",
        "detail": "@madhusatyakumarkatta",
        "lang": "",
        "url": "https://github.com/madhusatyakumarkatta",
    },
]


from fetch_github_timeline import (
    TIMELINE_FILE,
    load_timeline_file,
    fetch_timeline,
)

_TIMELINE_CACHE: Dict[str, Any] = {"ts": 0.0, "data": None}
_TIMELINE_TTL_SECONDS = 900  # 15 minutes


def get_live_github_data() -> Dict[str, Any]:
    now = time.time()
    cached = _TIMELINE_CACHE["data"]
    if cached and (now - _TIMELINE_CACHE["ts"]) < _TIMELINE_TTL_SECONDS:
        return cached

    fallback_projects = [p for cat in enrich_projects(PROJECTS_DATA) for p in cat["array"]]
    base = load_timeline_file(TIMELINE_FILE)
    if base is None:
        base = {
            "events": TIMELINE_DATA,
            "stats": TIMELINE_STATS,
            "projects": fallback_projects,
        }
    elif "projects" not in base:
        base = {**base, "projects": fallback_projects}
    if os.environ.get("TIMELINE_AUTO_FETCH", "1") != "0":
        fresh = fetch_timeline(base)
        if fresh:
            base = fresh
    _TIMELINE_CACHE["ts"] = now
    _TIMELINE_CACHE["data"] = base
    return base


def get_live_timeline() -> Tuple[List[Dict[str, str]], Dict[str, Any]]:
    data = get_live_github_data()
    return data["events"], data["stats"]


def get_live_projects_data() -> List[Dict[str, Any]]:
    data = get_live_github_data()
    items = data.get("projects") or []
    return [{"type": "Public Repositories", "array": items}]


def group_timeline_by_year(events: List[Dict[str, str]]) -> List[Tuple[str, List[Dict[str, str]]]]:
    groups: Dict[str, List[Dict[str, str]]] = {}
    for ev in events:
        y = ev.get("date", "")[:4] or "other"
        groups.setdefault(y, []).append(ev)
    return [(y, groups[y]) for y in sorted(groups.keys(), reverse=True)]


def make_excerpt(body: str, limit: int = 155) -> str:
    text = re.sub(r"```.*?```", " ", body, flags=re.S)
    text = re.sub(r"!\[[^\]]*\]\([^)]+\)", " ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"[#*`>_\-~|]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= limit:
        return text
    return text[:limit].rsplit(" ", 1)[0].rstrip(".,;:") + "..."


def build_sitemap_xml(content_dir: Path) -> str:
    urls = ["/", "/about", "/writing", "/stuff", "/timeline"]
    for sec in get_sections(content_dir):
        urls.append(f"/{sec}")
    for post in collect_posts(content_dir):
        urls.append(post["url"])
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u in urls:
        lines.append(f"  <url><loc>{SITE_URL}{u}</loc></url>")
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def build_robots_txt() -> str:
    return f"User-agent: *\nAllow: /\nSitemap: {SITE_URL}/sitemap.xml\n"


def _format_date(val: Any) -> Tuple[str, str]:
    if not val:
        return "", ""
    s = str(val).strip()
    if not s or s.lower() == "none" or s.lower() == "null":
        return "", ""
    return s[:10], s[:10]


def _host_of(url: str) -> str:
    if not url or url.startswith("/"):
        return ""
    host = urlsplit(url).netloc
    return host[4:] if host.startswith("www.") else host


def collect_posts(content_dir: Path, section: str | None = None) -> List[Dict[str, Any]]:
    posts: List[Dict[str, Any]] = []
    if not content_dir.exists():
        return posts
    for md_file in sorted(content_dir.rglob("*.md")):
        rel_path = md_file.relative_to(content_dir)
        if any(part.startswith(".") for part in rel_path.parts):
            continue
        sec = rel_path.parts[0] if len(rel_path.parts) > 1 else "writing"
        if section and sec.lower() != section.lower():
            continue
        text = md_file.read_text(encoding="utf-8")
        fm, body = extract_frontmatter(text)
        if bool(fm.get("draft", False)):
            continue
        rel_str = str(rel_path.with_suffix("")).replace("\\", "/")
        date_str, date_iso = _format_date(fm.get("date"))
        status = str(fm.get("status") or "").strip()
        posts.append({
            "title": str(fm.get("title") or md_file.stem),
            "slug": md_file.stem,
            "path": rel_str,
            "section": sec,
            "url": f"/{rel_str}",
            "date": date_str,
            "date_iso": date_iso,
            "year": date_str[:4] if len(date_str) >= 4 else "undated",
            "author": str(fm.get("author") or "Madhu Satyakumar"),
            "status": status,
        })
    posts.sort(key=lambda p: (
        p["date_iso"] == "",
        "" if p["date_iso"] == "" else p["date_iso"],
    ))
    # Sort dated newest first, then undated alphabetically
    dated = sorted([p for p in posts if p["date_iso"]], key=lambda p: (p["date_iso"], p["title"].lower()), reverse=True)
    undated = sorted([p for p in posts if not p["date_iso"]], key=lambda p: p["title"].lower())
    return dated + undated


def group_posts_by_year(posts: List[Dict[str, Any]]) -> List[Tuple[str, List[Dict[str, Any]]]]:
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for p in posts:
        y = p.get("year") or "undated"
        groups.setdefault(y, []).append(p)
    years = sorted([y for y in groups if y != "undated"], reverse=True)
    result = [(y, groups[y]) for y in years]
    if "undated" in groups:
        result.append(("undated", groups["undated"]))
    return result


def get_sections(content_dir: Path) -> List[str]:
    if not content_dir.exists():
        return []
    dirs = [d.name for d in content_dir.iterdir() if d.is_dir() and not d.name.startswith(".")]
    order = {"academia": 1, "journal": 2}
    dirs.sort(key=lambda n: (order.get(n.lower(), 99), n.lower()))
    return dirs


def enrich_projects(projects_data: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    enriched = []
    for cat in projects_data:
        items = []
        for p in cat.get("array", []):
            link = p.get("link") or f"https://github.com/madhusatyakumarkatta/{p['name']}"
            items.append({**p, "link": link, "host": _host_of(link)})
        enriched.append({"type": cat.get("type", "Projects"), "array": items})
    return enriched


def extract_frontmatter(text: str) -> Tuple[Dict[str, Any], str]:
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            try:
                fm = yaml.safe_load(parts[1])
                body = parts[2]
                if isinstance(fm, dict):
                    return fm, body
            except Exception:
                pass
    return {}, text

def _resolve_content_asset_url(url: str, source_dir: Path) -> str:
    """Resolve a relative markdown asset URL to a root-relative path under content/."""
    parts = urlsplit(url)
    if parts.scheme or parts.netloc or not parts.path or parts.path.startswith(("/", "#")):
        return url

    content_root = CONTENT_DIR.resolve()
    candidate = (source_dir / unquote(parts.path)).resolve()
    try:
        rel_asset = candidate.relative_to(content_root)
    except ValueError:
        return url

    if not candidate.is_file() or candidate.suffix.lower() == ".md" or any(p.startswith(".") for p in rel_asset.parts):
        return url

    encoded_path = "/" + quote(rel_asset.as_posix(), safe="/")
    suffix = f"?{parts.query}" if parts.query else ""
    if parts.fragment:
        suffix += f"#{parts.fragment}"
    return encoded_path + suffix


def _rewrite_relative_asset_urls(html: str, source_dir: Path) -> str:
    return re.sub(
        r'(<(?:img|source|video|audio)\b[^>]*?\bsrc=")([^"]+)(")',
        lambda m: f"{m.group(1)}{_resolve_content_asset_url(m.group(2), source_dir)}{m.group(3)}",
        html,
        flags=re.IGNORECASE,
    )


def parse_markdown(body: str, source_dir: Path | None = None) -> Tuple[str, List[Dict[str, Any]]]:
    html = md_parser.render(body)
    if source_dir is not None:
        html = _rewrite_relative_asset_urls(html, source_dir)
    headings = []
    used_slugs: Dict[str, int] = {}

    def _replace_heading(match: re.Match) -> str:
        level = int(match.group(1))
        inner = match.group(2)
        title = re.sub(r'<.*?>', '', inner).strip()
        base_slug = re.sub(r'[^\w\s-]', '', title.lower()).replace(' ', '-').strip('-') or 'section'
        count = used_slugs.get(base_slug, 0)
        used_slugs[base_slug] = count + 1
        slug = base_slug if count == 0 else f"{base_slug}-{count}"
        headings.append({"level": level, "title": title, "slug": slug})
        return f'<h{level} id="{slug}">{inner}</h{level}>'

    html = re.sub(r'<h([1-6])>(.*?)</h\1>', _replace_heading, html, flags=re.DOTALL)
    return html, headings

def build_search_index(content_dir: Path, projects_data: List[Dict[str, Any]] | None = None) -> List[Dict[str, str]]:
    docs: List[Dict[str, str]] = []
    active_projects = projects_data if projects_data is not None else PROJECTS_DATA
    if content_dir.exists():
        for md_file in sorted(content_dir.rglob("*.md")):
            if any(part.startswith(".") for part in md_file.relative_to(content_dir).parts):
                continue
            text = md_file.read_text(encoding="utf-8")
            fm, body = extract_frontmatter(text)
            if bool(fm.get("draft", False)):
                continue
            rel_str = str(md_file.relative_to(content_dir).with_suffix("")).replace("\\", "/")
            plain = re.sub(r'[#*`>\[\]()_~]', ' ', body)
            plain = re.sub(r'\s+', ' ', plain).strip()
            docs.append({
                "title": str(fm.get("title") or md_file.stem),
                "url": "/" + quote(rel_str, safe="/"),
                "kind": rel_str.split("/")[0] if "/" in rel_str else "article",
                "status": str(fm.get("status") or "").strip(),
                "content": plain,
            })

    for category in active_projects:
        for project in category["array"]:
            tech_str = " ".join(project.get("tech", []))
            docs.append({
                "title": project["name"],
                "url": "/stuff",
                "kind": "project",
                "status": str(project.get("status") or "").strip(),
                "content": f"{category['type']} — {project['desc']} Tech: {tech_str}".strip(),
            })

    project_names = ", ".join(p["name"] for cat in active_projects for p in cat.get("array", []))
    docs.append({
        "title": "Home — Madhu Satyakumar",
        "url": "/",
        "kind": "page",
        "content": f"Software Developer, CS undergrad at Amrita Vishwa Vidyapeetham Amaravati. Scalable backends, full-stack web apps, applied AI, Edge AI, computer vision, featured projects {project_names}.",
    })
    docs.append({
        "title": "About",
        "url": "/about",
        "kind": "page",
        "content": "About Madhu Satyakumar, CS undergrad at Amrita Vishwa Vidyapeetham Amaravati (2025–2029), software developer and freelance engineer.",
    })
    docs.append({
        "title": "Writing",
        "url": "/writing",
        "kind": "page",
        "content": "All writing, research notes, academia posts, and journal entries by Madhu Satyakumar.",
    })
    docs.append({
        "title": "Timeline",
        "url": "/timeline",
        "kind": "page",
        "content": "GitHub activity timeline for madhusatyakumarkatta and contribution stats.",
    })
    docs.append({
        "title": "Projects",
        "url": "/stuff",
        "kind": "page",
        "content": f"Projects and open-source repositories built by Madhu Satyakumar: {project_names}.",
    })
    return docs


def run_search(query: str, docs: List[Dict[str, str]]) -> List[Dict[str, Any]]:
    q = query.strip()
    if not q:
        return []
    lower_q = q.lower()
    tokens = [t for t in lower_q.split() if t]
    matches: List[Tuple[int, Dict[str, Any]]] = []

    for doc in docs:
        title = doc.get("title", "")
        content = doc.get("content", "")
        lower_title = title.lower()
        lower_content = content.lower()
        combined = f"{lower_title} {lower_content}"

        title_idx = lower_title.find(lower_q)
        body_idx = lower_content.find(lower_q)
        has_all_tokens = all(tok in combined for tok in tokens)
        if title_idx == -1 and body_idx == -1 and not has_all_tokens:
            continue

        score = 0
        if title_idx != -1:
            score += 100
        if body_idx != -1:
            score += 50

        anchor_idx = body_idx
        if anchor_idx == -1 and tokens:
            first_hits = [lower_content.find(tok) for tok in tokens if lower_content.find(tok) != -1]
            anchor_idx = min(first_hits) if first_hits else 0

        start = max(0, anchor_idx - 80)
        end = min(len(content), anchor_idx + max(len(q), 20) + 120)
        snippet = content[start:end].strip()
        if start > 0:
            snippet = "..." + snippet
        if end < len(content):
            snippet = snippet + "..."

        matches.append((
            score,
            {
                "title": title,
                "url": doc.get("url", "/"),
                "kind": doc.get("kind", "article"),
                "contexts": [{"url": doc.get("url", "/"), "context": snippet}],
            },
        ))

    matches.sort(key=lambda pair: -pair[0])
    return [item for _, item in matches]

async def index(request):
    posts = collect_posts(CONTENT_DIR)
    gh_data = get_live_github_data()
    flat_projects = gh_data.get("projects") or []
    tl_events, tl_stats = gh_data["events"], gh_data["stats"]
    template = jinja_env.get_template("index.html")
    html = template.render(
        path="/",
        posts=posts,
        post_groups=group_posts_by_year(posts),
        sections=get_sections(CONTENT_DIR),
        projects=flat_projects,
        timeline=tl_events,
        timeline_stats=tl_stats,
    )
    return HTMLResponse(html)

async def timeline_page(request):
    tl_events, tl_stats = get_live_timeline()
    template = jinja_env.get_template("timeline.html")
    return HTMLResponse(template.render(
        path="/timeline",
        timeline=tl_events,
        timeline_groups=group_timeline_by_year(tl_events),
        stats=tl_stats,
    ))

async def about_page(request):
    template = jinja_env.get_template("about.html")
    return HTMLResponse(template.render(path="/about"))

async def writing_page(request):
    posts = collect_posts(CONTENT_DIR)
    template = jinja_env.get_template("listing.html")
    return HTMLResponse(template.render(
        path="/writing",
        title="writing",
        segments=[{"name": "writing", "href": "/writing"}],
        groups=group_posts_by_year(posts),
        total=len(posts),
        subtitle="all articles, notes, and journal entries.",
    ))

async def section_page(request):
    sec = request.url.path.strip("/")
    posts = collect_posts(CONTENT_DIR, section=sec)
    template = jinja_env.get_template("listing.html")
    subtitles = {
        "academia": "technical writeups, builds, and papers.",
        "journal": "build logs, hackathons, and notes.",
    }
    return HTMLResponse(template.render(
        path=f"/{sec}",
        title=sec,
        segments=[{"name": sec, "href": f"/{sec}"}],
        groups=group_posts_by_year(posts),
        total=len(posts),
        subtitle=subtitles.get(sec, f"entries in {sec}/"),
    ))

async def projects(request):
    template = jinja_env.get_template("projects.html")
    html = template.render(
        path="/stuff",
        canonical_url=f"{SITE_URL}/stuff",
        projects=get_live_projects_data(),
    )
    return HTMLResponse(html)

async def robots_txt(request):
    return Response(build_robots_txt(), media_type="text/plain")

async def sitemap_xml(request):
    return Response(build_sitemap_xml(CONTENT_DIR), media_type="application/xml")

async def resume(request):
    return RedirectResponse(url="/static/pdfs/resume.pdf")

async def search_page(request):
    query = request.query_params.get("q", "").strip()
    docs = build_search_index(CONTENT_DIR, get_live_projects_data()) if query else []
    results = run_search(query, docs) if query else []
    template = jinja_env.get_template("search.html")
    html = template.render(
        path="/search",
        query=query,
        has_query=bool(query),
        results=results,
    )
    return HTMLResponse(html)

async def view_markdown(request):
    rel_path = request.path_params["path"]
    if "\x00" in rel_path or ".." in rel_path or "\\" in rel_path:
        template = jinja_env.get_template("404.html")
        return HTMLResponse(template.render(path=request.url.path), status_code=404)
    candidates = [
        CONTENT_DIR / f"{rel_path}.md",
        CONTENT_DIR / rel_path / "index.md",
        CONTENT_DIR / rel_path,
        CONTENT_DIR / f"{rel_path.replace('-', ' ')}.md",
        CONTENT_DIR / rel_path.replace('-', ' ') / "index.md",
        CONTENT_DIR / f"{rel_path.replace(' ', '-')}.md",
        CONTENT_DIR / rel_path.replace(' ', '-') / "index.md",
    ]
    content_root = CONTENT_DIR.resolve()
    md_file = None
    for cand in candidates:
        if not cand.is_file():
            continue
        try:
            resolved = cand.resolve()
            rel_cand = resolved.relative_to(content_root)
        except ValueError:
            continue
        if any(part.startswith(".") for part in rel_cand.parts):
            continue
        md_file = resolved
        break

    if not md_file:
        template = jinja_env.get_template("404.html")
        return HTMLResponse(template.render(path=request.url.path), status_code=404)

    if md_file.suffix.lower() != ".md":
        return FileResponse(md_file)

    text = md_file.read_text(encoding="utf-8")
    fm, body = extract_frontmatter(text)
    content_html, headings = parse_markdown(body, source_dir=md_file.parent)

    rel_parts = rel_path.strip("/").split("/")
    section = rel_parts[0] if len(rel_parts) > 1 else ""
    slug = rel_parts[-1]
    date_str, date_iso = _format_date(fm.get("date"))
    segments = []
    if section:
        segments.append({"name": section, "href": f"/{section}"})
    segments.append({"name": slug, "href": f"/{rel_path.strip('/')}"})

    context = {
        **fm,
        "content": content_html,
        "headings": headings,
        "file_path": rel_path.strip("/"),
        "path": request.url.path,
        "section": section,
        "slug": slug,
        "segments": segments,
        "minimize_href": f"/?openPost={rel_path.strip('/')}",
        "title": fm.get("title") or md_file.stem,
        "meta_description": fm.get("description") or make_excerpt(body),
        "date": date_str,
        "date_iso": date_iso,
        "draft": bool(fm.get("draft", False)),
    }
    template = jinja_env.get_template("view.html")
    html = template.render(**context)
    return HTMLResponse(html)

async def search_index(request):
    return JSONResponse(build_search_index(CONTENT_DIR, get_live_projects_data()))

async def health_check(request):
    return JSONResponse({"status": "ok", "author": "Madhu Satyakumar"})

class NoCacheStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-store, must-revalidate"
        return response

class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), interest-cohort=()")
        response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; "
            "font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net data:; "
            "img-src 'self' data:; "
            "connect-src 'self'; "
            "object-src 'none'; "
            "base-uri 'self'; "
            "form-action 'self'; "
            "frame-ancestors 'self'",
        )
        return response

routes = [
    Route("/", endpoint=index),
    Route("/about", endpoint=about_page),
    Route("/writing", endpoint=writing_page),
    Route("/academia", endpoint=section_page),
    Route("/journal", endpoint=section_page),
    Route("/timeline", endpoint=timeline_page),
    Route("/stuff", endpoint=projects),
    Route("/projects", endpoint=projects),
    Route("/resume", endpoint=resume),
    Route("/search", endpoint=search_page),
    Route("/search-index.json", endpoint=search_index),
    Route("/robots.txt", endpoint=robots_txt),
    Route("/sitemap.xml", endpoint=sitemap_xml),
    Route("/health", endpoint=health_check),
    Mount("/static", app=NoCacheStaticFiles(directory=str(STATIC_DIR)), name="static"),
    Route("/{path:path}", endpoint=view_markdown)
]

app = Starlette(routes=routes, middleware=[Middleware(SecurityHeadersMiddleware)])

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8080))
    print(f"Server starting on http://127.0.0.1:{port}")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")

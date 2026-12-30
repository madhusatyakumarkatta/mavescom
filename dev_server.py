import os
import re
import json
import yaml
import hmac
import hashlib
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
VISIONBOARD_FILE = BASE_DIR / "visionboard.json"

DEFAULT_VISIONBOARD: Dict[str, Any] = {
    "layout": "free",
    "nextId": 6,
    "cards": [
        {
            "id": 1,
            "kind": "quote",
            "label": "01 // NORTH STAR",
            "tone": "bone",
            "span": 6,
            "x": 24,
            "y": 28,
            "w": 460,
            "h": 220,
            "z": 2,
            "title": "SHIP SYSTEMS THAT OUTLIVE THE HYPE.",
            "body": "SUB-100MS LATENCY · CLEAN ARCHITECTURE · ZERO BLOAT",
        },
        {
            "id": 2,
            "kind": "goals",
            "label": "02 // 2026 TARGETS",
            "tone": "ember",
            "span": 6,
            "x": 520,
            "y": 28,
            "w": 430,
            "h": 250,
            "z": 3,
            "title": "EXECUTION QUEUE",
            "tasks": [
                {"text": "SHIP EDGE-AI FALL DETECTION PIPELINE", "done": False},
                {"text": "SCALE NIRIKSH & TEMP IN PRODUCTION", "done": False},
                {"text": "REBUILD MAVESCOM IN FOUNDRY DARK", "done": True},
            ],
        },
        {
            "id": 3,
            "kind": "note",
            "label": "03 // PRINCIPLE",
            "tone": "dark",
            "span": 4,
            "x": 24,
            "y": 282,
            "w": 315,
            "h": 190,
            "z": 1,
            "title": "FIRST PRINCIPLES",
            "body": "SOLVE REAL BOTTLENECKS. KEEP INTERFACES SHARP, CODE MODULAR, AND EVERY BENCHMARK MEASURABLE.",
        },
        {
            "id": 4,
            "kind": "note",
            "label": "04 // RESEARCH LANE",
            "tone": "dark",
            "span": 4,
            "x": 368,
            "y": 308,
            "w": 310,
            "h": 185,
            "z": 4,
            "title": "APPLIED VISION + BACKENDS",
            "body": "BRIDGING DISTRIBUTED APIS WITH REAL-TIME COMPUTER VISION & MULTILINGUAL RETRIEVAL.",
        },
        {
            "id": 5,
            "kind": "quote",
            "label": "05 // MANTRA",
            "tone": "dark",
            "span": 4,
            "x": 702,
            "y": 308,
            "w": 252,
            "h": 185,
            "z": 5,
            "title": "BUILD DAILY.",
            "body": "AMRITA CSE // 2025–2029",
        },
    ],
    "threads": [
        {"id": "t1", "from": 1, "to": 2, "color": "ember"},
        {"id": "t2", "from": 1, "to": 3, "color": "ember"},
        {"id": "t3", "from": 2, "to": 4, "color": "ember"},
        {"id": "t4", "from": 4, "to": 5, "color": "bone"},
    ],
}

def load_visionboard_data() -> Dict[str, Any]:
    if VISIONBOARD_FILE.is_file():
        try:
            data = json.loads(VISIONBOARD_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("cards"), list) and data["cards"]:
                if not isinstance(data.get("threads"), list):
                    data["threads"] = []
                return data
        except Exception:
            pass
    return json.loads(json.dumps(DEFAULT_VISIONBOARD))

def is_local_owner(request) -> bool:
    client_host = request.client.host if request.client else ""
    req_host = (request.headers.get("host") or "").split(":")[0].lower()
    is_loopback = client_host in ("127.0.0.1", "::1", "localhost")
    is_local_hdr = req_host in ("127.0.0.1", "localhost", "[::1]")
    return is_loopback and is_local_hdr and ("x-forwarded-for" not in request.headers)

VISIONBOARD_PASS_SHA256 = os.environ.get(
    "VISIONBOARD_PASS_SHA256",
    "8e704a78f4e44e67746d847e1ed73dcf64c6cdb73567552fea927ac74f75afad",
)
MAX_VISIONBOARD_BYTES = 2 * 1024 * 1024
_RASTER_DATA_URI_RE = re.compile(r"^data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$")
_LOCAL_ASSET_RE = re.compile(r"^/static/[A-Za-z0-9._/\-]+$")

def verify_unlock_header(request) -> bool:
    raw = (request.headers.get("x-vb-unlock") or "").strip().lower()
    if not raw or len(raw) > 128:
        return False
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return hmac.compare_digest(digest, VISIONBOARD_PASS_SHA256)

def is_local_same_origin(request) -> bool:
    for hdr in ("origin", "referer"):
        val = (request.headers.get(hdr) or "").strip()
        if not val:
            continue
        parsed = urlsplit(val)
        host = (parsed.hostname or "").lower()
        if parsed.scheme not in ("http", "https") or host not in ("127.0.0.1", "localhost", "::1"):
            return False
    return True

def _safe_img_src(src: Any) -> str:
    if not isinstance(src, str):
        return ""
    s = src.strip()
    if len(s) > 1_500_000:
        return ""
    if _RASTER_DATA_URI_RE.match(s):
        return s
    if _LOCAL_ASSET_RE.match(s) and ".." not in s:
        return s
    return ""

def sanitize_visionboard_payload(payload: Any) -> Dict[str, Any] | None:
    if not isinstance(payload, dict) or not isinstance(payload.get("cards"), list):
        return None
    layout = payload.get("layout", "free")
    if layout not in ("free", "grid"):
        layout = "free"
    try:
        next_id = max(1, min(100_000, int(payload.get("nextId", 1))))
    except (TypeError, ValueError):
        next_id = 1

    clean_cards: List[Dict[str, Any]] = []
    valid_ids = set()
    for raw in payload["cards"][:60]:
        if not isinstance(raw, dict):
            continue
        try:
            cid = max(1, min(100_000, int(raw.get("id", 0))))
        except (TypeError, ValueError):
            continue
        kind = raw.get("kind", "note")
        if kind not in ("note", "goals", "quote", "image"):
            kind = "note"
        tone = raw.get("tone", "dark")
        if tone not in ("dark", "ember", "bone"):
            tone = "dark"
        try:
            span = int(raw.get("span", 4))
        except (TypeError, ValueError):
            span = 4
        if span not in (4, 6, 8, 12):
            span = 4

        def _num(key: str, default: int, lo: int, hi: int) -> int:
            try:
                return max(lo, min(hi, int(round(float(raw.get(key, default))))))
            except (TypeError, ValueError):
                return default

        card: Dict[str, Any] = {
            "id": cid,
            "kind": kind,
            "label": str(raw.get("label") or "PIN")[:80],
            "tone": tone,
            "span": span,
            "x": _num("x", 24, 0, 2400),
            "y": _num("y", 28, 0, 4000),
            "w": _num("w", 320, 180, 1400),
            "h": _num("h", 190, 100, 1200),
            "z": _num("z", 1, 1, 10000),
        }
        if "title" in raw and raw["title"] is not None:
            card["title"] = str(raw["title"])[:240]
        if "body" in raw and raw["body"] is not None:
            card["body"] = str(raw["body"])[:600]
        if kind == "goals":
            raw_tasks = raw.get("tasks") if isinstance(raw.get("tasks"), list) else []
            card["tasks"] = [
                {
                    "text": str(t.get("text") or "NEW TARGET")[:200],
                    "done": bool(t.get("done", False)),
                }
                for t in raw_tasks[:30]
                if isinstance(t, dict)
            ]
        elif kind == "image":
            card["src"] = _safe_img_src(raw.get("src", ""))

        clean_cards.append(card)
        valid_ids.add(cid)

    clean_threads: List[Dict[str, Any]] = []
    raw_threads = payload.get("threads") if isinstance(payload.get("threads"), list) else []
    for raw_t in raw_threads[:120]:
        if not isinstance(raw_t, dict):
            continue
        try:
            src_id = int(raw_t.get("from", 0))
            dst_id = int(raw_t.get("to", 0))
        except (TypeError, ValueError):
            continue
        if src_id == dst_id or src_id not in valid_ids or dst_id not in valid_ids:
            continue
        color = raw_t.get("color", "ember")
        if color not in ("ember", "bone"):
            color = "ember"
        clean_threads.append({
            "id": str(raw_t.get("id") or f"t_{src_id}_{dst_id}")[:64],
            "from": src_id,
            "to": dst_id,
            "color": color,
        })

    return {
        "layout": layout,
        "nextId": next_id,
        "cards": clean_cards,
        "threads": clean_threads,
    }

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
                "desc": "Personal digital archive, writing workbench, and editable visionboard built with Starlette, Jinja2, Tailwind CSS, and static generation for Vercel.",
                "tech": ["javascript", "python", "tailwindcss"],
                "link": "https://github.com/madhusatyakumarkatta/mavescom"
            },
            {
                "name": "ystack",
                "desc": "Work-in-progress project listed as under-progress on GitHub.",
                "tech": [],
                "status": "in progress",
                "link": "https://github.com/madhusatyakumarkatta/ystack"
            }
        ]
    }
]

def build_file_tree(base_path: Path, rel_path: Path = Path(""), depth: int = 0) -> List[Dict[str, Any]]:
    full_path = base_path / rel_path
    nodes = []
    if not full_path.exists():
        return nodes

    for entry in full_path.iterdir():
        if entry.name.startswith("."):
            continue
        rel = rel_path / entry.name
        path_str = str(rel).replace("\\", "/")

        if entry.is_dir():
            children = build_file_tree(base_path, rel, depth + 1)
            nodes.append({
                "name": entry.name,
                "path": path_str,
                "is_dir": True,
                "depth": depth,
                "children": children
            })
        elif entry.suffix.lower() == ".md":
            name = entry.stem
            is_draft = False
            status = ""
            try:
                content = entry.read_text(encoding="utf-8")
                if content.startswith("---"):
                    parts = content.split("---", 2)
                    if len(parts) >= 3:
                        fm = yaml.safe_load(parts[1])
                        if isinstance(fm, dict):
                            name = str(fm.get("title") or name)
                            is_draft = bool(fm.get("draft", False))
                            status = str(fm.get("status") or "").strip()
            except Exception:
                pass

            if not is_draft:
                trimmed = path_str[:-3] if path_str.endswith(".md") else path_str
                nodes.append({
                    "name": name,
                    "path": trimmed,
                    "is_dir": False,
                    "depth": depth,
                    "status": status,
                    "children": []
                })

    if depth == 0:
        project_total = sum(len(cat.get("array", [])) for cat in PROJECTS_DATA)
        nodes.append({
            "name": "projects",
            "path": "stuff",
            "href": "/stuff",
            "count": project_total,
            "is_dir": False,
            "depth": 0,
            "children": []
        })

    SECTION_ORDER = {
        "projects": 1,
        "academia": 2,
        "journal": 3,
    }
    nodes.sort(key=lambda x: (
        SECTION_ORDER.get(x["name"].lower(), 99),
        not x["is_dir"],
        x["name"].lower()
    ))
    return nodes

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

def build_search_index(content_dir: Path) -> List[Dict[str, str]]:
    docs: List[Dict[str, str]] = []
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
                "kind": "article",
                "content": plain,
            })

    for category in PROJECTS_DATA:
        for project in category["array"]:
            tech_str = " ".join(project.get("tech", []))
            docs.append({
                "title": project["name"],
                "url": "/stuff",
                "kind": "project",
                "content": f"{category['type']} — {project['desc']} Tech: {tech_str}".strip(),
            })

    docs.append({
        "title": "Home — Madhu Satyakumar",
        "url": "/",
        "kind": "page",
        "content": "Software Developer, CS undergrad at Amrita Vishwa Vidyapeetham Amaravati. Scalable backends, full-stack web apps, applied AI, Edge AI, computer vision, featured projects BYTEMINDS Niriksh Kriti.",
    })
    docs.append({
        "title": "Projects",
        "url": "/stuff",
        "kind": "page",
        "content": "Projects and ventures built by Madhu Satyakumar: goblin, Kriti, temp, Niriksh (BYTEMINDS), mavescom, and ystack.",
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
    tree = build_file_tree(CONTENT_DIR)
    template = jinja_env.get_template("index.html")
    html = template.render(
        file_tree=tree,
        path="/",
        vb_data=load_visionboard_data(),
    )
    return HTMLResponse(html)

async def get_visionboard(request):
    return JSONResponse(load_visionboard_data())

async def save_visionboard(request):
    if not is_local_owner(request) or not is_local_same_origin(request) or not verify_unlock_header(request):
        return JSONResponse({"error": "Locked: secret unlock required."}, status_code=403)
    try:
        cl = int(request.headers.get("content-length") or 0)
        if cl > MAX_VISIONBOARD_BYTES:
            return JSONResponse({"error": "Payload too large."}, status_code=413)
    except ValueError:
        return JSONResponse({"error": "Invalid Content-Length."}, status_code=400)
    raw_body = await request.body()
    if len(raw_body) > MAX_VISIONBOARD_BYTES:
        return JSONResponse({"error": "Payload too large."}, status_code=413)
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        return JSONResponse({"error": "Invalid JSON body."}, status_code=400)
    sanitized = sanitize_visionboard_payload(payload)
    if not sanitized or not sanitized["cards"]:
        return JSONResponse({"error": "Invalid visionboard payload."}, status_code=400)
    VISIONBOARD_FILE.write_text(json.dumps(sanitized, indent=2), encoding="utf-8")
    return JSONResponse({"status": "saved"})

async def projects(request):
    tree = build_file_tree(CONTENT_DIR)
    template = jinja_env.get_template("projects.html")
    html = template.render(file_tree=tree, path="/stuff", projects=PROJECTS_DATA)
    return HTMLResponse(html)

async def resume(request):
    return RedirectResponse(url="/static/pdfs/resume.pdf")

async def search_page(request):
    tree = build_file_tree(CONTENT_DIR)
    query = request.query_params.get("q", "").strip()
    docs = build_search_index(CONTENT_DIR) if query else []
    results = run_search(query, docs) if query else []
    template = jinja_env.get_template("search.html")
    html = template.render(
        file_tree=tree,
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
        tree = build_file_tree(CONTENT_DIR)
        return HTMLResponse(template.render(file_tree=tree, path=request.url.path), status_code=404)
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
        tree = build_file_tree(CONTENT_DIR)
        return HTMLResponse(template.render(file_tree=tree, path=request.url.path), status_code=404)

    if md_file.suffix.lower() != ".md":
        return FileResponse(md_file)

    text = md_file.read_text(encoding="utf-8")
    fm, body = extract_frontmatter(text)
    content_html, headings = parse_markdown(body, source_dir=md_file.parent)
    tree = build_file_tree(CONTENT_DIR)

    context = {
        **fm,
        "file_tree": tree,
        "content": content_html,
        "headings": headings,
        "file_path": rel_path,
        "path": request.url.path,
        "title": fm.get("title") or md_file.stem,
        "draft": bool(fm.get("draft", False)),
    }
    template = jinja_env.get_template("view.html")
    html = template.render(**context)
    return HTMLResponse(html)

async def search_index(request):
    return JSONResponse(build_search_index(CONTENT_DIR))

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
        response.headers.setdefault("X-Frame-Options", "DENY")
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
            "frame-ancestors 'none'",
        )
        return response

routes = [
    Route("/", endpoint=index),
    Route("/api/visionboard", endpoint=get_visionboard, methods=["GET"]),
    Route("/api/visionboard", endpoint=save_visionboard, methods=["POST"]),
    Route("/stuff", endpoint=projects),
    Route("/resume", endpoint=resume),
    Route("/search", endpoint=search_page),
    Route("/search-index.json", endpoint=search_index),
    Route("/health", endpoint=health_check),
    Mount("/static", app=NoCacheStaticFiles(directory=str(STATIC_DIR)), name="static"),
    Route("/{path:path}", endpoint=view_markdown)
]

app = Starlette(routes=routes, middleware=[Middleware(SecurityHeadersMiddleware)])

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8080))
    print(f"Server starting on http://127.0.0.1:{port}")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")

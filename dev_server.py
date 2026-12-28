import os
import re
import json
import yaml
from pathlib import Path
from typing import List, Dict, Any, Tuple
from urllib.parse import quote, unquote, urlsplit
import jinja2
from markdown_it import MarkdownIt
from starlette.applications import Starlette
from starlette.responses import HTMLResponse, RedirectResponse, JSONResponse, Response, FileResponse
from starlette.routing import Route, Mount
from starlette.staticfiles import StaticFiles
import uvicorn

BASE_DIR = Path(__file__).resolve().parent
CONTENT_DIR = BASE_DIR / "content"
STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "templates"

md_parser = MarkdownIt("commonmark", {"html": True})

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
        "type": "Ventures & Flagship",
        "array": [
            {
                "name": "Niriksh",
                "desc": "A domain-specific semantic search engine helping civil engineers, contractors, and MSMEs query Indian BIS/IS standards with automated compliance checks and tender specification generation.",
                "tech": ["next.js", "python", "search algorithms"],
                "link": "https://github.com/mannank77/BYTEMINDS",
                "image": "/static/images/niriksh.jpg"
            },
            {
                "name": "doing",
                "desc": "A productivity-focused technology venture architected to help users take action rather than overthink, featuring sub-100ms workflow interactions and schema-driven state synchronization.",
                "tech": ["next.js", "typescript", "postgresql"],
                "link": "https://github.com/madhusatyakumarkatta/doing"
            }
        ]
    },
    {
        "type": "AI, Systems & Mobile",
        "array": [
            {
                "name": "Kriti",
                "desc": "Minimalist, open-source Android music player engineered to eliminate latency and telemetry bloat with custom audio decoding and low-power background playback.",
                "tech": ["android", "kotlin", "java", "exoplayer"],
                "link": "https://github.com/madhusatyakumarkatta/kriti"
            },
            {
                "name": "BrailleVision",
                "desc": "Hardware-accelerated computer vision pipeline decoding tactile Braille in real time via topological dot matrix alignment and reactive JavaFX transcription.",
                "tech": ["java", "javafx", "opencv", "vision"],
                "link": "https://github.com/madhusatyakumarkatta/Braillevision"
            }
        ]
    },
    {
        "type": "Web & Ephemeral Tools",
        "array": [
            {
                "name": "temp",
                "desc": "Account-free online clipboard for temporary text and file sharing with 8-character access codes, server-enforced UTC expiry, and automatic storage cleanup.",
                "tech": ["next.js", "typescript", "drizzle orm", "supabase"],
                "link": "https://github.com/madhusatyakumarkatta/temp",
                "image": "/static/images/temp.png"
            },
            {
                "name": "Campus Compass",
                "desc": "All-in-one student companion unifying interactive campus maps, academic timetables, hostel logistics, and club directories.",
                "tech": ["next.js", "typescript", "tailwind"],
                "link": "https://github.com/madhusatyakumarkatta/amritaa-campuscompassfreshers"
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
            try:
                content = entry.read_text(encoding="utf-8")
                if content.startswith("---"):
                    parts = content.split("---", 2)
                    if len(parts) >= 3:
                        fm = yaml.safe_load(parts[1])
                        if isinstance(fm, dict):
                            name = str(fm.get("title") or name)
                            is_draft = bool(fm.get("draft", False))
            except Exception:
                pass

            if not is_draft:
                trimmed = path_str[:-3] if path_str.endswith(".md") else path_str
                nodes.append({
                    "name": name,
                    "path": trimmed,
                    "is_dir": False,
                    "depth": depth,
                    "children": []
                })

    SECTION_ORDER = {
        "academia": 1,
        "acardemia": 1,
        "life ig": 2,
        "research": 10,
        "tech ig": 11,
        "blog": 20,
        "journal": 22,
    }
    nodes.sort(key=lambda x: (
        not x["is_dir"],
        SECTION_ORDER.get(x["name"].lower(), 99),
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
        "content": "Projects and ventures built by Madhu Satyakumar: Niriksh (BYTEMINDS), Kriti, and temp.",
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
    html = template.render(file_tree=tree, path="/")
    return HTMLResponse(html)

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
    candidates = [
        CONTENT_DIR / f"{rel_path}.md",
        CONTENT_DIR / rel_path / "index.md",
        CONTENT_DIR / rel_path,
        CONTENT_DIR / "academia" / f"{rel_path}.md",
        CONTENT_DIR / "life ig" / f"{rel_path}.md",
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

routes = [
    Route("/", endpoint=index),
    Route("/stuff", endpoint=projects),
    Route("/resume", endpoint=resume),
    Route("/search", endpoint=search_page),
    Route("/search-index.json", endpoint=search_index),
    Route("/health", endpoint=health_check),
    Mount("/static", app=StaticFiles(directory=str(STATIC_DIR)), name="static"),
    Route("/{path:path}", endpoint=view_markdown)
]

app = Starlette(routes=routes)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8080))
    print(f"Server starting on http://127.0.0.1:{port}")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")

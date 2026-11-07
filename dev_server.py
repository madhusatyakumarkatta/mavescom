import os
import re
import json
import yaml
from pathlib import Path
from typing import List, Dict, Any, Tuple
import jinja2
from markdown_it import MarkdownIt
from starlette.applications import Starlette
from starlette.responses import HTMLResponse, RedirectResponse, JSONResponse, Response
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

def format_score(value):
    try:
        f = float(value)
        return f"{int(f)}" if f.is_integer() else f"{round(f, 1)}"
    except Exception:
        return str(value)

jinja_env.filters["default"] = tera_default
jinja_env.filters["format_score"] = format_score
jinja_env.filters["json_encode"] = json.dumps

PROJECTS_DATA = [
    {
        "type": "Ventures & Flagship",
        "array": [
            {
                "name": "doing",
                "desc": "A productivity-focused technology venture designed around helping users take action rather than overthink. Responsible for product ideation, technical system design, schema modeling, and state synchronization.",
                "tech": ["typescript", "next.js", "tailwind", "postgresql"],
                "link": "https://github.com/madhusatyakumarkatta/doing"
            },
            {
                "name": "Campus Compass",
                "desc": "An all-in-one smart student companion platform unifying interactive campus maps, academic schedules, hostel logistics, and student services for university onboarding.",
                "tech": ["typescript", "next.js", "tailwind", "rest api"],
                "link": "https://github.com/madhusatyakumarkatta/amritaa-campuscompassfreshers"
            },
            {
                "name": "BrailleVision",
                "desc": "An intelligent assistive technology pipeline leveraging hardware-accelerated computer vision and topological pattern recognition to decode tactile Braille matrixes in real-time.",
                "tech": ["java", "javafx", "opencv", "computer vision"],
                "link": "https://github.com/madhusatyakumarkatta/Braillevision"
            },
            {
                "name": "BYTEMINDS",
                "desc": "A domain-specific semantic search engine helping civil engineers, contractors, and MSMEs query Indian BIS/IS standards with automated compliance checks and tender specification generation.",
                "tech": ["next.js", "python", "search algorithms"],
                "link": "https://github.com/mannank77/BYTEMINDS"
            }
        ]
    },
    {
        "type": "AI, Systems & Mobile",
        "array": [
            {
                "name": "Edge-AI Fall Detection",
                "desc": "Lightweight edge-AI fall detection pipeline combining human pose estimation, motion dynamics, temporal reasoning, and occlusion recovery for real-time CPU inference.",
                "tech": ["python", "opencv", "pose estimation", "edge ai"],
                "link": "https://github.com/madhusatyakumarkatta"
            },
            {
                "name": "Kriti",
                "desc": "Minimalist, open-source Android music player engineered to eliminate latency and telemetry bloat with custom audio decoding and low-power background playback.",
                "tech": ["android", "kotlin", "java", "exoplayer"],
                "link": "https://github.com/madhusatyakumarkatta/kriti"
            },
            {
                "name": "CafeMeAme",
                "desc": "Modern web application built for a commercial cafe, featuring dynamic menu browsing, category filtering, responsive UI micro-interactions, and client caching.",
                "tech": ["react", "next.js", "tailwind", "javascript"],
                "link": "https://github.com/madhusatyakumarkatta/CafeMeAme"
            }
        ]
    },
    {
        "type": "Hackathons & Community",
        "array": [
            {
                "name": "ManoMitra",
                "desc": "SIH Hackathon 2025: Early screening platform for identifying potential indicators of Autism, ADHD, and neurodevelopmental disorders, featuring an intuitive milestone tracker for parents.",
                "tech": ["ai/ml", "healthcare", "web"],
                "link": "https://github.com/madhusatyakumarkatta"
            },
            {
                "name": "HACKxAmrita",
                "desc": "Co-organized the university flagship hackathon, mentored participant teams on system design and debugging, and reviewed architectures.",
                "tech": ["mentorship", "hackathon", "leadership"],
                "link": "https://github.com/madhusatyakumarkatta"
            }
        ]
    },
    {
        "type": "Upcoming Projects",
        "array": [
            {
                "name": "Mave – AI Desktop Companion",
                "desc": "Lightweight AI desktop companion designed to make AI accessible without app-switching. Summoned via mouse gestures to quickly search, capture ideas, save notes, and organize personal knowledge.",
                "tech": ["ai", "desktop", "knowledge graph"],
                "link": "https://github.com/madhusatyakumarkatta"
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
                            name = fm.get("title", name)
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
        "art": 21,
        "journal": 22,
    }
    nodes.sort(key=lambda x: (
        not x["is_dir"],
        SECTION_ORDER.get(x["name"].lower(), 99),
        x["name"].lower()
    ))
    return nodes

def get_artworks():
    art_dir = STATIC_DIR / "images" / "art"
    if not art_dir.exists():
        return []
    res = []
    for f in sorted(art_dir.iterdir()):
        if f.suffix.lower() in [".webp", ".png", ".jpg", ".jpeg", ".gif", ".avif"]:
            stem = f.stem
            alt = re.sub(r"^\d+[-_]?", "", stem).replace("-", " ")
            res.append({
                "src": f"/static/images/art/{f.name}",
                "alt": alt,
                "placeholder": f"/static/images/art/{f.name}"
            })
    return res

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

def parse_markdown(body: str) -> Tuple[str, List[Dict[str, Any]]]:
    html = md_parser.render(body)
    headings = []
    for match in re.finditer(r'<h([1-6])>(.*?)</h\1>', html):
        level = int(match.group(1))
        title = re.sub(r'<.*?>', '', match.group(2)).strip()
        slug = re.sub(r'[^\w\s-]', '', title.lower()).replace(' ', '-')
        headings.append({"level": level, "title": title, "slug": slug})
    return html, headings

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

async def arts(request):
    tree = build_file_tree(CONTENT_DIR)
    template = jinja_env.get_template("art.html")
    html = template.render(file_tree=tree, path="/art", artworks=get_artworks())
    return HTMLResponse(html)

async def resume(request):
    return RedirectResponse(url="/static/pdfs/resume.pdf")

async def search_page(request):
    tree = build_file_tree(CONTENT_DIR)
    query = request.query_params.get("q", "")
    template = jinja_env.get_template("search.html")
    html = template.render(file_tree=tree, path="/search", query=query)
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
    md_file = None
    for cand in candidates:
        if cand.is_file():
            md_file = cand
            break

    if not md_file:
        template = jinja_env.get_template("404.html")
        tree = build_file_tree(CONTENT_DIR)
        return HTMLResponse(template.render(file_tree=tree, path=request.url.path), status_code=404)

    text = md_file.read_text(encoding="utf-8")
    fm, body = extract_frontmatter(text)
    content_html, headings = parse_markdown(body)
    tree = build_file_tree(CONTENT_DIR)

    context = {
        "file_tree": tree,
        "content": content_html,
        "headings": headings,
        "file_path": rel_path,
        "path": request.url.path,
        "title": fm.get("title", md_file.stem),
        "draft": fm.get("draft", False),
        **fm
    }
    template = jinja_env.get_template("view.html")
    html = template.render(**context)
    return HTMLResponse(html)

async def health_check(request):
    return JSONResponse({"status": "ok", "author": "Madhu Satyakumar"})

routes = [
    Route("/", endpoint=index),
    Route("/stuff", endpoint=projects),
    Route("/art", endpoint=arts),
    Route("/resume", endpoint=resume),
    Route("/search", endpoint=search_page),
    Route("/health", endpoint=health_check),
    Mount("/static", app=StaticFiles(directory=str(STATIC_DIR)), name="static"),
    Route("/{path:path}", endpoint=view_markdown)
]

app = Starlette(routes=routes)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8080))
    print(f"Server starting on http://127.0.0.1:{port}")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")

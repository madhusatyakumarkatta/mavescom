import os
import shutil
from pathlib import Path
from dev_server import (
    BASE_DIR,
    CONTENT_DIR,
    STATIC_DIR,
    jinja_env,
    build_file_tree,
    get_artworks,
    PROJECTS_DATA,
    extract_frontmatter,
    parse_markdown
)

def build():
    dist = BASE_DIR / "dist"
    if dist.exists():
        shutil.rmtree(dist)
    dist.mkdir(parents=True)

    # 1. Copy static files
    shutil.copytree(STATIC_DIR, dist / "static")

    # 2. Build file tree
    tree = build_file_tree(CONTENT_DIR)

    # 3. Render / (Home)
    index_tpl = jinja_env.get_template("index.html")
    (dist / "index.html").write_text(index_tpl.render(file_tree=tree, path="/"), encoding="utf-8")

    # 4. Render /stuff (Projects)
    stuff_dir = dist / "stuff"
    stuff_dir.mkdir(parents=True, exist_ok=True)
    projects_tpl = jinja_env.get_template("projects.html")
    (stuff_dir / "index.html").write_text(projects_tpl.render(file_tree=tree, path="/stuff", projects=PROJECTS_DATA), encoding="utf-8")

    # 5. Render /art (Gallery)
    art_dir = dist / "art"
    art_dir.mkdir(parents=True, exist_ok=True)
    art_tpl = jinja_env.get_template("art.html")
    (art_dir / "index.html").write_text(art_tpl.render(file_tree=tree, path="/art", artworks=get_artworks()), encoding="utf-8")

    # 6. Render /search
    search_dir = dist / "search"
    search_dir.mkdir(parents=True, exist_ok=True)
    search_tpl = jinja_env.get_template("search.html")
    (search_dir / "index.html").write_text(search_tpl.render(file_tree=tree, path="/search", query=""), encoding="utf-8")

    # 7. Render 404
    not_found_tpl = jinja_env.get_template("404.html")
    (dist / "404.html").write_text(not_found_tpl.render(file_tree=tree, path="/404"), encoding="utf-8")

    # 8. Setup /resume redirect
    resume_dir = dist / "resume"
    resume_dir.mkdir(parents=True, exist_ok=True)
    (resume_dir / "index.html").write_text(
        '<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0; url=/static/pdfs/resume.pdf"><script>window.location.href="/static/pdfs/resume.pdf";</script></head><body>Redirecting to resume...</body></html>',
        encoding="utf-8"
    )

    # 9. Render all markdown files in content/
    view_tpl = jinja_env.get_template("view.html")
    for md_file in CONTENT_DIR.rglob("*.md"):
        rel_path = md_file.relative_to(CONTENT_DIR)
        rel_str = str(rel_path.with_suffix("")).replace("\\", "/")
        text = md_file.read_text(encoding="utf-8")
        fm, body = extract_frontmatter(text)
        content_html, headings = parse_markdown(body)
        context = {
            "file_tree": tree,
            "content": content_html,
            "headings": headings,
            "file_path": rel_str,
            "path": f"/{rel_str}",
            "title": fm.get("title", md_file.stem),
            "draft": fm.get("draft", False),
            **fm
        }
        out_page_dir = dist / rel_str
        out_page_dir.mkdir(parents=True, exist_ok=True)
        (out_page_dir / "index.html").write_text(view_tpl.render(**context), encoding="utf-8")

    print(f"Static site successfully built to: {dist}")

if __name__ == "__main__":
    build()

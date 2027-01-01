import json
import os
import shutil
from pathlib import Path
from dev_server import (
    BASE_DIR,
    CONTENT_DIR,
    STATIC_DIR,
    jinja_env,
    build_search_index,
    collect_posts,
    group_posts_by_year,
    get_sections,
    enrich_projects,
    _format_date,
    make_excerpt,
    build_sitemap_xml,
    build_robots_txt,
    SITE_URL,
    PROJECTS_DATA,
    TIMELINE_DATA,
    TIMELINE_STATS,
    group_timeline_by_year,
    extract_frontmatter,
    parse_markdown,
)
from fetch_github_timeline import load_timeline_file, refresh_timeline_file

def build():
    dist = BASE_DIR / "dist"
    if dist.exists():
        shutil.rmtree(dist, ignore_errors=True)
    dist.mkdir(parents=True, exist_ok=True)

    # 1. Copy static files (ignoring desktop.ini and dotfiles)
    shutil.copytree(
        STATIC_DIR,
        dist / "static",
        dirs_exist_ok=True,
        ignore=shutil.ignore_patterns("desktop.ini", ".*"),
    )

    # 2. Collect content
    posts = collect_posts(CONTENT_DIR)
    post_groups = group_posts_by_year(posts)
    sections = get_sections(CONTENT_DIR)
    enriched_projects = enrich_projects(PROJECTS_DATA)
    flat_projects = [p for cat in enriched_projects for p in cat["array"]]

    # Auto-refresh GitHub timeline & public projects on build (falls back to timeline.json / defaults if offline)
    tl_data = None
    if os.environ.get("TIMELINE_AUTO_FETCH", "1") != "0":
        tl_data, tl_changed = refresh_timeline_file()
        if tl_changed:
            print("GitHub timeline & projects refreshed from live data.")
    if tl_data is None:
        tl_data = load_timeline_file() or {
            "events": TIMELINE_DATA,
            "stats": TIMELINE_STATS,
            "projects": flat_projects,
        }
    tl_events = tl_data["events"]
    tl_stats = tl_data["stats"]
    if "projects" in tl_data:
        flat_projects = tl_data["projects"]
        enriched_projects = [{"type": "Public Repositories", "array": flat_projects}]

    # 3. Render / (Desktop homepage)
    index_tpl = jinja_env.get_template("index.html")
    (dist / "index.html").write_text(
        index_tpl.render(
            path="/",
            posts=posts,
            post_groups=post_groups,
            sections=sections,
            projects=flat_projects,
            timeline=tl_events,
            timeline_stats=tl_stats,
        ),
        encoding="utf-8",
    )

    # 3b. Render /timeline
    tl_dir = dist / "timeline"
    tl_dir.mkdir(parents=True, exist_ok=True)
    (tl_dir / "index.html").write_text(
        jinja_env.get_template("timeline.html").render(
            path="/timeline",
            timeline=tl_events,
            timeline_groups=group_timeline_by_year(tl_events),
            stats=tl_stats,
        ),
        encoding="utf-8",
    )

    # 4. Render /about
    about_dir = dist / "about"
    about_dir.mkdir(parents=True, exist_ok=True)
    (about_dir / "index.html").write_text(
        jinja_env.get_template("about.html").render(path="/about"),
        encoding="utf-8",
    )

    # 5. Render /writing and section index pages (/academia, /journal)
    listing_tpl = jinja_env.get_template("listing.html")
    writing_dir = dist / "writing"
    writing_dir.mkdir(parents=True, exist_ok=True)
    (writing_dir / "index.html").write_text(
        listing_tpl.render(
            path="/writing",
            title="writing",
            segments=[{"name": "writing", "href": "/writing"}],
            groups=post_groups,
            total=len(posts),
            subtitle="all articles, notes, and journal entries.",
        ),
        encoding="utf-8",
    )
    section_subtitles = {
        "academia": "technical writeups, builds, and papers.",
        "journal": "build logs, hackathons, and notes.",
    }
    for sec in sections:
        sec_posts = collect_posts(CONTENT_DIR, section=sec)
        sec_dir = dist / sec
        sec_dir.mkdir(parents=True, exist_ok=True)
        (sec_dir / "index.html").write_text(
            listing_tpl.render(
                path=f"/{sec}",
                title=sec,
                segments=[{"name": sec, "href": f"/{sec}"}],
                groups=group_posts_by_year(sec_posts),
                total=len(sec_posts),
                subtitle=section_subtitles.get(sec, f"entries in {sec}/"),
            ),
            encoding="utf-8",
        )

    # 6. Render /stuff and /projects alias (canonical points to /stuff)
    projects_tpl = jinja_env.get_template("projects.html")
    projects_html = projects_tpl.render(
        path="/stuff",
        canonical_url=f"{SITE_URL}/stuff",
        projects=enriched_projects,
    )
    for route_name in ("stuff", "projects"):
        out_d = dist / route_name
        out_d.mkdir(parents=True, exist_ok=True)
        (out_d / "index.html").write_text(projects_html, encoding="utf-8")

    # 7. Render /search, /search-index.json, /robots.txt, /sitemap.xml
    search_dir = dist / "search"
    search_dir.mkdir(parents=True, exist_ok=True)
    search_tpl = jinja_env.get_template("search.html")
    (search_dir / "index.html").write_text(search_tpl.render(path="/search", query=""), encoding="utf-8")
    (dist / "search-index.json").write_text(
        json.dumps(build_search_index(CONTENT_DIR, enriched_projects)),
        encoding="utf-8",
    )
    (dist / "robots.txt").write_text(build_robots_txt(), encoding="utf-8")
    (dist / "sitemap.xml").write_text(build_sitemap_xml(CONTENT_DIR), encoding="utf-8")

    # 9. Render 404
    not_found_tpl = jinja_env.get_template("404.html")
    (dist / "404.html").write_text(not_found_tpl.render(path="/404"), encoding="utf-8")

    # 10. Setup /resume redirect
    resume_dir = dist / "resume"
    resume_dir.mkdir(parents=True, exist_ok=True)
    (resume_dir / "index.html").write_text(
        '<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0; url=/static/pdfs/resume.pdf"><script>window.location.href="/static/pdfs/resume.pdf";</script></head><body>Redirecting to resume...</body></html>',
        encoding="utf-8"
    )

    # 11. Copy non-markdown assets from content/ and render all markdown files
    for asset in CONTENT_DIR.rglob("*"):
        if not asset.is_file() or asset.suffix.lower() == ".md":
            continue
        rel_asset = asset.relative_to(CONTENT_DIR)
        if any(part.startswith(".") for part in rel_asset.parts):
            continue
        dest_asset = dist / rel_asset
        dest_asset.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(asset, dest_asset)

    view_tpl = jinja_env.get_template("view.html")
    for md_file in CONTENT_DIR.rglob("*.md"):
        rel_path = md_file.relative_to(CONTENT_DIR)
        rel_str = str(rel_path.with_suffix("")).replace("\\", "/")
        parts = rel_str.split("/")
        section = parts[0] if len(parts) > 1 else ""
        slug = parts[-1]
        text = md_file.read_text(encoding="utf-8")
        fm, body = extract_frontmatter(text)
        date_str, date_iso = _format_date(fm.get("date"))
        content_html, headings = parse_markdown(body, source_dir=md_file.parent)
        segments = []
        if section:
            segments.append({"name": section, "href": f"/{section}"})
        segments.append({"name": slug, "href": f"/{rel_str}"})
        context = {
            **fm,
            "content": content_html,
            "headings": headings,
            "file_path": rel_str,
            "path": f"/{rel_str}",
            "section": section,
            "slug": slug,
            "segments": segments,
            "minimize_href": f"/?openPost={rel_str}",
            "title": fm.get("title") or md_file.stem,
            "meta_description": fm.get("description") or make_excerpt(body),
            "date": date_str,
            "date_iso": date_iso,
            "draft": bool(fm.get("draft", False)),
        }
        out_page_dir = dist / rel_str
        out_page_dir.mkdir(parents=True, exist_ok=True)
        (out_page_dir / "index.html").write_text(view_tpl.render(**context), encoding="utf-8")

    print(f"Static site successfully built to: {dist}")

if __name__ == "__main__":
    build()

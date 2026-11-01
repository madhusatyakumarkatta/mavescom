# Madhu Satyakumar — Personal Portfolio & Digital Garden

A minimalist, high-performance personal portfolio and digital garden website.

## Project Structure
- `content/`: Markdown articles and notes organized by section (`blog`, `journal`, `art`, `research`)
- `templates/`: HTML templates for layout and pages (`base.html`, `index.html`, `projects.html`, `art.html`, `search.html`, `view.html`, `404.html`)
- `static/`: Static assets (`static/style.css`, `static/explorer.js`, `static/images/me.png`, `static/pdfs/resume.pdf`, `static/images/art/`)
- `dev_server.py`: Local Python development server (`http://127.0.0.1:8080`)
- `build.py`: Static site builder that compiles the site into `dist/`
- `vercel.json`: Instant configuration for Vercel deployment

---

## 🚀 Running Locally

```bash
python dev_server.py
```
Open **[http://127.0.0.1:8080](http://127.0.0.1:8080)** in your browser.

---

## ⚡ Deploying to Vercel

1. Push this repository to GitHub.
2. Go to [Vercel](https://vercel.com/) and click **Add New Project**.
3. Import this repository.
4. Vercel will automatically detect `vercel.json`, install dependencies from `requirements.txt`, run `python build.py`, and deploy your static site to Vercel's global CDN!

---

## 🛠️ Static Build (Manual)

To build the static HTML site locally to `dist/`:
```bash
python build.py
```
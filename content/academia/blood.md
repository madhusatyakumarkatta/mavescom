---
title: Blood, Goblin and Blood Browser
date: 2026-12-31
author: Madhu Satyakumar
draft: false
---


I didn't stop at reading the [`anomalyco/blood`](https://github.com/anomalyco/blood) README — I ported my own Python CLI tool, **goblin** (an AI-powered GitHub Project, Plugin & Skill Finder with an SSRF-safe URL scraper), into Blood `0.0.28` on the [`red-goblin` branch](https://github.com/madhusatyakumarkatta/goblin/tree/red-goblin/goblin-blood) inside WSL Ubuntu, just to see what writing a real networked program in a pre-alpha language actually feels like. And right alongside that, [`context-dot-dev/blood-browser`](https://github.com/context-dot-dev/blood-browser) shipped an entire Chromium-free headless browser written from scratch in the same language. This post walks through what Blood is trying to do, what changed when I translated 2,079 lines of Python into 3,759 lines of Blood, and what the published Blood Browser numbers look like against headless Chrome.

**First, what is Blood trying to solve?**

![Blood homepage showing its pitch, pre-alpha warning, agent setup prompt, and 28,183 GitHub stars](/static/images/blood-homepage.jpg)

Most systems languages hand you a familiar trade: take a garbage collector and live with the memory overhead, or manage ownership manually and spend half your afternoon negotiating lifetime annotations (`'a`) with the borrow checker. Blood bets on a third option — compile-time ownership checks with no garbage collector and no lifetime parameters, paired with typed effects built straight into function signatures.

Think of typed effects like a breaker panel bolted onto every function. Instead of finding out at runtime (or three mock layers deep in a test) that some helper quietly reads disk, hits the clock, and calls an API, the function lists what it touches in its signature. The compiler resolves those services statically, and tests flip the breakers straight to in-memory fakes.

**What writing a real port (`goblin-blood`) actually looked like.**

The Python side of `goblin` is **2,079 lines** across seven files (`goblin.py`, `goblin_art.py`, `config.py`, `llm.py`, `scraper.py`, `github_finder.py`, `agent.py`), leaning on `httpx`, `lxml`, `rich`, and `Pillow`. The Blood port in `goblin-blood/` came out to **3,759 lines** across eight `.blood` files — roughly **1.8x** as many lines:

- `main.blood` (124 lines) — host capability wiring (`provide`), CLI & REPL dispatch
- `art.blood` (85 lines) — ANSI Shadow `GOBLIN` banner & box renderer
- `config.blood` (283 lines) — `.env` parser, URL parser, HTTPS/loopback validation, bounds clamping
- `llm.blood` (470 lines) — `<think>` & fenced JSON extractor + NVIDIA NIM, Gemini, OpenAI, and Ollama adapters
- `scraper.blood` (681 lines) — IPv4/IPv6 SSRF guard, per-hop redirects, `robots.txt`, pure-Blood HTML parser, Firecrawl adapter
- `github_finder.blood` (1,070 lines) — GitHub REST search, README/artifact inspection, curation, Markdown export, `/prompt` generator
- `agent.blood` (403 lines) — multi-step scraping loop, `--same-domain` guard, CLI arg parser
- `repl.blood` (643 lines) — interactive REPL and slash commands (`/find`, `/prompt`, `/scrape`, `/save`, etc.)

That **1.8x** expansion isn't bloat for its own sake — it's mostly the cost of replacing Python libraries with pure-Blood code, explicit `needs` / `fails` effect signatures, `@derive(std.Json, Show, Eq)` types, and inline `test "..."` blocks sitting right next to the modules they test. Even the dependency manifest makes capabilities explicit. Here's the actual `goblin-blood/package.blood`:

```rust
Package {
    name: "goblin"
    version: "0.1.0"
    entry: "goblin.main"
    deps: [
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "tls", source: .Blood, caps: [.Fs] }
    ]
    grants: [
        Grant { via: ["http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

I genuinely like that manifest. If a dependency wants network or filesystem access, it has to say so up front (five pinned dependencies total in `package.lock`: `http`, `tls`, `tls.io`, `schedule`, and transitive deps).

**Wiring capabilities at the entry point.**

Every side effect bubbles up until `main()` wires concrete providers with `provide { ... }`. Here's the tail of `goblin-blood/src/main.blood`:

```rust
pub fn main() {
    let fetch_cfg = http.ClientFetchConfig {
        allow_http: true,
        allow_private_ips: false,
    }
    // Note: Blood 0.0.28 provides `tls.Unaudited` as its pure-Blood TLS 1.3 layer (unaudited; pre-alpha).
    provide { std.sys.Host, http.DnsLookup, tls.Unaudited, http.ClientFetch(fetch_cfg) } {
        let args = std.os.args()
        run_with_args(args)
    }
}
```

A few small syntax details jumped out while porting from Python and Rust instincts:

- **No semicolons, no `let mut`, no `impl` blocks.** `let` bindings are mutable by default, and methods use `pub fn Type.method(...)` dot-syntax.
- **Swapping effects for tests is clean.** Pure helpers are tested directly, and I/O functions swap in `std.sys.MemFs` or `http.Client.Stub` without monkey-patching globals.
- **Verification results in WSL Ubuntu (`Blood 0.0.28`):** `blood check` returns `ok: check`, `blood test` runs **`16 passed, 0 failed`**, and `blood run -- --help` exits `0`.
- **One subtle snag worth noting:** `main.blood` keeps `allow_private_ips: false` at the HTTP client layer by default, so if you actually need `--allow-private` for authorized local testing (like a local Ollama instance), you still have to flip that flag in `main.blood` too.

![Running blood run inside goblin-blood in WSL Ubuntu, showing the green ANSI Shadow GOBLIN banner and REPL prompt](/static/images/goblin-blood-repl.png)

*(Yes, the right-hand borders of that green status box drifted off into the void on the first run — peak "got it compiling first, aligning ANSI widths later" energy.)*

All of `goblin`'s security safeguards survived the port intact: API keys only go in HTTP headers, non-loopback LLM endpoints require `https://`, `scraper.blood` blocks private/loopback/link-local/metadata/IPv4-mapped IPv6 (`::ffff:*`) addresses with a 5-redirect per-hop cap and 2 MB body limit, Firecrawl forces `allow_private: false`, and `/save` refuses `.env*` and `.git` paths.

**And Blood itself? Fast feedback, blunt caveats.**

Outside my port, the core language repo highlights a few wild numbers. Its self-hosting compiler is aggressively incremental: `blood check` reuses prior results, and `blood test` skips tests whose inputs can't have changed. On Blood's own **3.6 million lines**, the README reports checking a one-line change to a compiler function took about **0.2 seconds**. It also compiles to WebAssembly, where their benchmark module comes out **25% to 27% smaller than the Rust version** after gzip compression.

Beyond `http` and `tls`, Blood ships first-party packages for `ui`, `tui`, `sql` (pure-Blood SQLite + PostgreSQL), `grpc`, `jsonrpc`, `otel`, `regex`, compression (`deflate`, `gzip`, `zstd`, `lz4`, `xz`, `snappy`, `zip`, `tar`), property-based testing with automatic shrinking, model checking (`verify`), structured concurrency (`race`), and `@derive` codegen — plus an agent skill at `skills/blood/SKILL.md`.

At the same time, pre-alpha means pre-alpha:

- **No backward compatibility before 1.0.** (`blood rewrite --to X.Y.Z` helps migrate across versions.)
- **Known gaps in the ownership checker**, documented openly in `.github/SECURITY.md` — so "memory safety without lifetimes" is the direction, not a finished formal proof.
- **Cryptography and TLS:** `goblin-blood` wires pure-Blood `tls.Unaudited`, which is strictly for experiments and tests. For real apps, Blood points you to `crypto.awslc` and `tls.awslc` (thin, separately unaudited wrappers around audited AWS-LC + Argon2, enabled with `allow_ffi: true`).
- **Windows is experimental**, which is why I verified `goblin-blood` inside WSL Ubuntu instead of native PowerShell.

**Now look at Blood Browser.**

Writing a 3,759-line CLI tool in Blood is one thing. [Context.dev](https://github.com/context-dot-dev/blood-browser) went much further: they built **Blood Browser**, a headless browser written from scratch in Blood with no Chromium inside — its own HTML parser, CSS layout engine, painter, JavaScript interpreter, and an automatic native JS JIT tier on supported Linux x86-64 hosts (`BLOOD_JS_JIT=0` opts out).

I haven't run their benchmark suite on my own machine, so every figure below is straight from the `blood-browser` README comparing against `chrome-headless-shell` 151 (they're explicit that the gap is biggest on light pages, shrinks on heavy sites, and Chrome wins some):

- **Size on disk:** **26 MB** vs **273 MB** — **10x less**.
- **Memory to crawl 933 pages:** **29 MB** vs **1,011 MB** — **34x less**.
- **Time to crawl 933 pages:** **3.8 s** vs **14.5 s** — **3.8x faster**.
- **CPU time for that crawl:** **1.3 s** vs **21.2 s** — **16x less**.
- **100 runs of a Puppeteer script:** **0.58 s** vs **4.4 s** — **7.6x faster**.
- **Launch to picture (small page):** **20 ms** vs **144 ms** — **7x faster**.
- **HTML from 240 real pages:** **8.6 pages/s** vs **4.7 pages/s** — **1.8x faster**.

**29 MB** to crawl 933 pages while Chromium ate **1,011 MB** and **16x** more CPU time. We've normalized a lot of overhead because Chromium renders the entire messy modern web — like firing up a 747 just to check whether a page has a heading and three paragraphs.

Better yet, they didn't invent a weird new SDK. `blood-browser` exposes the protocols everyone already targets:

- **CLI** (`html`, `markdown`, `links`, `extract`, `eval`, `screenshot`, `pdf`)
- **HTTP API** (`/v1/html`)
- **CDP** (`blood-browser serve --cdp`) for Playwright and Puppeteer
- **WebDriver** (`blood-browser serve --webdriver`) for Selenium
- **MCP** (`blood-browser mcp`) for Claude Code, Codex, Cursor, and VS Code

So trying it against an existing Playwright script is one line:

```js
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
```

Or zero install via `npx`:

```sh
npx -y @context-dot-dev/blood-browser@latest html example.com
```

And the caveats are just as blunt: no audio/video playback, bot blockers still block it (it identifies itself honestly), very heavy web apps can be slow, Windows x64 is an experimental sequential CLI only (use WSL or Docker for servers/MCP/worker pool), and **it hasn't had a security audit yet** — don't open untrusted pages on a machine with secrets.

**Reflections.**

Porting `goblin` taught me two things pretty quickly. First, typed effects and capability manifests stop feeling academic the instant you write a scraper that juggles DNS, HTTP, TLS, env vars, and filesystem writes — having `package.blood` and `provide { ... }` spell out every boundary is weirdly calming. Second, writing the port took 3,759 lines instead of 2,079, mostly because a young ecosystem makes you carry more yourself (and I definitely wouldn't ship `tls.Unaudited` against untrusted production traffic yet ¯\\\_(ツ)\_/¯).

Put `goblin-blood` next to `blood-browser` and the broader trend is hard to miss. Most languages wait years before someone trusts them with a serious networked artifact. Blood is still pre-alpha with known ownership-checker gaps, and it already has a working 26 MB headless browser with a JS JIT, CDP, WebDriver, and MCP server — plus my own SSRF-guarded CLI scraper running inside WSL. I suspect Chrome stays king for interactive browsing and anti-bot-heavy apps for a long time. But for the huge slice of automation where an agent just needs to grab a page, run light JS, and hand back clean Markdown or JSON, shipping 273 MB and burning a gigabyte of RAM is going to look pretty silly if a 26 MB binary keeps holding up.

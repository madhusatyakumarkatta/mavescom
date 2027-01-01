(function () {
    "use strict";

    // 1. Theme toggle (persisted in localStorage)
    function applyTheme(theme) {
        const next = theme === "light" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        try {
            localStorage.setItem("theme", next);
        } catch (e) {}
        document.querySelectorAll("[data-theme-toggle]").forEach(function (btn) {
            const sun = btn.querySelector("[data-icon-sun]");
            const moon = btn.querySelector("[data-icon-moon]");
            if (sun && moon) {
                sun.style.display = next === "dark" ? "block" : "none";
                moon.style.display = next === "light" ? "block" : "none";
            }
            btn.setAttribute(
                "aria-label",
                next === "dark" ? "Switch to light mode" : "Switch to dark mode"
            );
            btn.setAttribute(
                "title",
                next === "dark" ? "Switch to light mode" : "Switch to dark mode"
            );
        });
    }

    const currentTheme = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(currentTheme);

    document.addEventListener("click", function (event) {
        const btn = event.target.closest("[data-theme-toggle]");
        if (!btn) return;
        const curr = document.documentElement.getAttribute("data-theme") || "dark";
        applyTheme(curr === "dark" ? "light" : "dark");
    });

    // 2. Live menubar clock
    function updateClock() {
        const el = document.getElementById("menubar-clock");
        if (!el) return;
        const now = new Date();
        const opts = { weekday: "short", hour: "numeric", minute: "2-digit" };
        el.textContent = now.toLocaleTimeString(undefined, opts).replace(",", "");
    }
    updateClock();
    setInterval(updateClock, 15000);

    // 3. Lightbox for markdown images
    const lightbox = document.getElementById("image-lightbox");
    const lightboxImg = document.getElementById("image-lightbox-img");
    const lightboxClose = document.getElementById("image-lightbox-close");

    function closeLightbox() {
        if (!lightbox) return;
        lightbox.classList.remove("open");
        lightbox.setAttribute("aria-hidden", "true");
        if (lightboxImg) lightboxImg.src = "";
    }

    document.addEventListener("click", function (event) {
        const img = event.target.closest(".markdown-content img, img[data-lightbox]");
        if (!img || !lightbox || !lightboxImg) return;
        lightboxImg.src = img.currentSrc || img.src;
        lightboxImg.alt = img.alt || "";
        lightbox.classList.add("open");
        lightbox.setAttribute("aria-hidden", "false");
    });

    if (lightbox) {
        lightbox.addEventListener("click", function (event) {
            if (event.target === lightbox) closeLightbox();
        });
    }
    if (lightboxClose) {
        lightboxClose.addEventListener("click", closeLightbox);
    }

    // 4. Copy buttons on code blocks (and wrap plain pre blocks cleanly)
    document.querySelectorAll(".markdown-content pre").forEach(function (pre) {
        if (pre.closest(".code-block")) return;
        const wrapper = document.createElement("div");
        wrapper.className = "code-block";
        const codeEl = pre.querySelector("code");
        let lang = "text";
        if (codeEl) {
            const match = codeEl.className.match(/language-([a-zA-Z0-9_+-]+)/);
            if (match) lang = match[1];
        }
        const header = document.createElement("div");
        header.className = "code-header";
        const label = document.createElement("span");
        label.textContent = lang;
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "copy-button";
        copyBtn.textContent = "copy";
        copyBtn.addEventListener("click", async function () {
            try {
                await navigator.clipboard.writeText(pre.textContent || "");
                copyBtn.textContent = "copied";
                setTimeout(function () {
                    copyBtn.textContent = "copy";
                }, 1400);
            } catch (e) {
                copyBtn.textContent = "failed";
            }
        });
        header.appendChild(label);
        header.appendChild(copyBtn);
        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.appendChild(header);
        wrapper.appendChild(pre);
    });

    // 5. Command Palette (Cmd/Ctrl+K)
    const paletteBackdrop = document.getElementById("os-palette-backdrop");
    const paletteInput = document.getElementById("os-palette-input");
    const paletteList = document.getElementById("os-palette-list");
    let paletteIndex = 0;
    let paletteItems = [];
    let cachedSearchDocs = null;
    let lastFocusedBeforePalette = null;

    const staticPaletteItems = [
        { title: "home", url: "/", meta: "page" },
        { title: "about", url: "/about", meta: "page" },
        { title: "writing", url: "/writing", meta: "folder" },
        { title: "academia", url: "/academia", meta: "folder" },
        { title: "journal", url: "/journal", meta: "folder" },
        { title: "projects", url: "/stuff", meta: "folder" },
        { title: "timeline", url: "/timeline", meta: "page" },
        { title: "search", url: "/search", meta: "page" },
        { title: "resume.pdf", url: "/static/pdfs/resume.pdf", meta: "file", external: true },
        { title: "github", url: "https://github.com/madhusatyakumarkatta", meta: "link", external: true },
        { title: "linkedin", url: "https://linkedin.com/in/madhusatyakumarkatta", meta: "link", external: true },
        {
            title: "toggle theme",
            action: function () {
                const curr = document.documentElement.getAttribute("data-theme") || "dark";
                applyTheme(curr === "dark" ? "light" : "dark");
            },
            meta: "action",
        },
    ];

    async function ensureSearchDocs() {
        if (cachedSearchDocs) return cachedSearchDocs;
        try {
            const res = await fetch("/search-index.json");
            if (res.ok) cachedSearchDocs = await res.json();
        } catch (e) {}
        return cachedSearchDocs || [];
    }

    function renderPalette(query) {
        if (!paletteList) return;
        const q = (query || "").trim().toLowerCase();
        const combined = staticPaletteItems.slice();
        const seen = new Set(combined.map(function (i) { return i.url || i.title; }));
        (cachedSearchDocs || []).forEach(function (doc) {
            if (!doc.url || seen.has(doc.url)) return;
            if (doc.kind === "page") return;
            seen.add(doc.url);
            combined.push({
                title: doc.title,
                url: doc.url,
                meta: doc.status ? doc.status : doc.kind || "article",
                searchText: (doc.title + " " + (doc.content || "")).toLowerCase(),
            });
        });

        paletteItems = q
            ? combined.filter(function (item) {
                  const hay = item.searchText || (item.title + " " + item.meta).toLowerCase();
                  return hay.includes(q);
              })
            : combined;

        if (paletteIndex >= paletteItems.length) paletteIndex = 0;
        paletteList.replaceChildren();

        if (paletteItems.length === 0) {
            const empty = document.createElement("div");
            empty.className = "px-3 py-6 text-center font-mono text-xs text-[var(--gray)]";
            empty.textContent = "no matching results.";
            paletteList.appendChild(empty);
            return;
        }

        paletteItems.slice(0, 24).forEach(function (item, idx) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.setAttribute("role", "option");
            btn.setAttribute("aria-selected", idx === paletteIndex ? "true" : "false");
            btn.className = "os-palette-item" + (idx === paletteIndex ? " is-selected" : "");
            const left = document.createElement("span");
            left.className = "truncate";
            left.textContent = item.title;
            const right = document.createElement("span");
            right.className = "os-palette-item-meta";
            right.textContent = item.meta;
            btn.appendChild(left);
            btn.appendChild(right);
            btn.addEventListener("mouseenter", function () {
                paletteIndex = idx;
                paletteList.querySelectorAll(".os-palette-item").forEach(function (el, i) {
                    el.classList.toggle("is-selected", i === idx);
                });
            });
            btn.addEventListener("click", function () {
                activatePaletteItem(item);
            });
            paletteList.appendChild(btn);
        });
    }

    function activatePaletteItem(item) {
        closePalette();
        if (!item) return;
        if (typeof item.action === "function") {
            item.action();
            return;
        }
        if (item.external) {
            window.open(item.url, "_blank", "noopener,noreferrer");
            return;
        }
        if (window.__osOpenWindow && window.innerWidth >= 1024 && item.url !== "/" && item.url !== "/search") {
            window.__osOpenWindow(item.url, item.title);
            return;
        }
        window.location.href = item.url;
    }

    async function openPalette() {
        if (!paletteBackdrop || !paletteInput) return;
        lastFocusedBeforePalette = document.activeElement;
        paletteBackdrop.hidden = false;
        paletteIndex = 0;
        paletteInput.value = "";
        renderPalette("");
        paletteInput.focus();
        await ensureSearchDocs();
        renderPalette(paletteInput.value);
    }

    function closePalette() {
        if (!paletteBackdrop || paletteBackdrop.hidden) return;
        paletteBackdrop.hidden = true;
        if (lastFocusedBeforePalette && typeof lastFocusedBeforePalette.focus === "function") {
            lastFocusedBeforePalette.focus();
            lastFocusedBeforePalette = null;
        }
    }

    document.addEventListener("click", function (event) {
        if (event.target.closest("[data-open-palette]")) {
            event.preventDefault();
            openPalette();
        }
    });

    if (paletteBackdrop) {
        paletteBackdrop.addEventListener("click", function (event) {
            if (event.target === paletteBackdrop) closePalette();
        });
    }

    if (paletteInput) {
        paletteInput.addEventListener("input", function () {
            paletteIndex = 0;
            renderPalette(paletteInput.value);
        });
        paletteInput.addEventListener("keydown", function (event) {
            const shown = paletteItems.slice(0, 24);
            if (event.key === "ArrowDown") {
                event.preventDefault();
                if (shown.length) {
                    paletteIndex = (paletteIndex + 1) % shown.length;
                    renderPalette(paletteInput.value);
                }
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                if (shown.length) {
                    paletteIndex = (paletteIndex - 1 + shown.length) % shown.length;
                    renderPalette(paletteInput.value);
                }
            } else if (event.key === "Enter") {
                event.preventDefault();
                if (shown[paletteIndex]) activatePaletteItem(shown[paletteIndex]);
            }
        });
    }

    document.addEventListener("keydown", function (event) {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
            event.preventDefault();
            if (paletteBackdrop && paletteBackdrop.hidden) openPalette();
            else closePalette();
        } else if (event.key === "Escape") {
            closePalette();
            closeLightbox();
        } else if (event.key === "Tab" && paletteBackdrop && !paletteBackdrop.hidden) {
            const focusables = paletteBackdrop.querySelectorAll("button, a[href], input");
            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
    });

    // 6. Desktop floating window manager (only on homepage where #desktop-windows exists)
    const winLayer = document.getElementById("desktop-windows");
    if (winLayer) {
        let zTop = 41;
        let openCount = 0;
        const openWindows = new Map();

        function focusWindow(win) {
            winLayer.querySelectorAll(".os-win").forEach(function (el) {
                el.classList.remove("is-focused");
            });
            win.style.zIndex = String(++zTop);
            win.classList.add("is-focused");
        }

        function embedUrl(rawUrl) {
            try {
                const u = new URL(rawUrl, window.location.origin);
                return u.pathname + u.search + u.hash;
            } catch (e) {
                return rawUrl;
            }
        }

        function openWindow(href, title) {
            const url = embedUrl(href);
            if (openWindows.has(url)) {
                focusWindow(openWindows.get(url));
                return;
            }

            const win = document.createElement("section");
            win.className = "os-win";
            const offset = (openCount % 6) * 28;
            openCount += 1;
            const w = Math.min(840, window.innerWidth - 96);
            const h = Math.min(600, window.innerHeight - 110);
            const left = Math.max(24, Math.min(window.innerWidth - w - 24, 120 + offset));
            const top = Math.max(56, Math.min(window.innerHeight - h - 24, 68 + offset));
            win.style.width = w + "px";
            win.style.height = h + "px";
            win.style.left = left + "px";
            win.style.top = top + "px";

            const bar = document.createElement("div");
            bar.className = "os-win-bar";

            const label = document.createElement("div");
            label.className = "os-win-title";
            label.appendChild(document.createTextNode("~"));
            if (url !== "/") {
                label.appendChild(document.createTextNode(" / "));
                const strong = document.createElement("strong");
                strong.textContent = title || url.replace(/^\/+/, "");
                label.appendChild(strong);
            }

            const actions = document.createElement("div");
            actions.className = "flex items-center gap-1 shrink-0";

            const popBtn = document.createElement("a");
            popBtn.href = url;
            popBtn.className = "os-window-btn";
            popBtn.title = "Open full page";
            popBtn.setAttribute("aria-label", "Open full page");
            popBtn.textContent = "↗";

            const maxBtn = document.createElement("button");
            maxBtn.type = "button";
            maxBtn.className = "os-window-btn";
            maxBtn.title = "Maximize";
            maxBtn.setAttribute("aria-label", "Maximize window");
            maxBtn.textContent = "□";
            maxBtn.addEventListener("click", function (e) {
                e.stopPropagation();
                win.classList.toggle("is-maximized");
            });

            const closeBtn = document.createElement("button");
            closeBtn.type = "button";
            closeBtn.className = "os-window-btn";
            closeBtn.title = "Close";
            closeBtn.setAttribute("aria-label", "Close window");
            closeBtn.textContent = "✕";
            closeBtn.addEventListener("click", function (e) {
                e.stopPropagation();
                openWindows.delete(url);
                win.remove();
            });

            actions.appendChild(popBtn);
            actions.appendChild(maxBtn);
            actions.appendChild(closeBtn);
            bar.appendChild(label);
            bar.appendChild(actions);

            const body = document.createElement("div");
            body.className = "os-win-body";
            const frame = document.createElement("iframe");
            frame.className = "os-win-frame";
            frame.src = url;
            frame.title = title || url;
            frame.addEventListener("load", function () {
                try {
                    const doc = frame.contentDocument;
                    if (!doc) return;
                    const theme = document.documentElement.getAttribute("data-theme") || "dark";
                    doc.documentElement.setAttribute("data-theme", theme);
                    // Sync theme inside open window iframes when toggled
                    const tb = doc.querySelector(".os-window-toolbar");
                    if (tb) tb.style.display = "none";
                } catch (e) {}
            });
            body.appendChild(frame);

            win.appendChild(bar);
            win.appendChild(body);
            win.addEventListener("mousedown", function () {
                focusWindow(win);
            });

            // Dragging
            let drag = null;
            bar.addEventListener("mousedown", function (e) {
                if (e.target.closest("button, a") || win.classList.contains("is-maximized")) return;
                e.preventDefault();
                focusWindow(win);
                drag = {
                    startX: e.clientX,
                    startY: e.clientY,
                    origLeft: win.offsetLeft,
                    origTop: win.offsetTop,
                };
                frame.style.pointerEvents = "none";
            });
            document.addEventListener("mousemove", function (e) {
                if (!drag) return;
                const nextLeft = Math.max(-win.offsetWidth + 80, Math.min(window.innerWidth - 80, drag.origLeft + (e.clientX - drag.startX)));
                const nextTop = Math.max(40, Math.min(window.innerHeight - 40, drag.origTop + (e.clientY - drag.startY)));
                win.style.left = nextLeft + "px";
                win.style.top = nextTop + "px";
            });
            document.addEventListener("mouseup", function () {
                if (!drag) return;
                drag = null;
                frame.style.pointerEvents = "";
            });

            winLayer.appendChild(win);
            openWindows.set(url, win);
            focusWindow(win);
        }

        // Propagate theme changes into open window iframes
        const themeObserver = new MutationObserver(function () {
            const theme = document.documentElement.getAttribute("data-theme") || "dark";
            winLayer.querySelectorAll("iframe.os-win-frame").forEach(function (frame) {
                try {
                    if (frame.contentDocument) {
                        frame.contentDocument.documentElement.setAttribute("data-theme", theme);
                    }
                } catch (e) {}
            });
        });
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

        window.__osOpenWindow = openWindow;

        document.addEventListener("click", function (event) {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            const link = event.target.closest("[data-windows] a[href], a[data-windows][href]");
            if (!link) return;
            if (link.target === "_blank") return;
            const href = link.getAttribute("href");
            if (!href || !href.startsWith("/") || href.startsWith("/static/")) return;
            if (window.innerWidth < 1024) return; // On mobile/tablet, navigate normally
            event.preventDefault();
            const title = link.getAttribute("data-win-title") || link.textContent.trim();
            openWindow(href, title);
        });

        // Support /?openPost=academia/blood (from minimize button on article pages)
        const params = new URLSearchParams(window.location.search);
        const openPost = params.get("openPost");
        if (openPost && /^[a-zA-Z0-9/_-]+$/.test(openPost) && window.innerWidth >= 1024) {
            openWindow("/" + openPost.replace(/^\/+/, ""), openPost);
        }
    }
})();

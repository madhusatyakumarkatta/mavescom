/**
 * Foundry Flexible Visionboard — Pins & Threads Model
 * Supports spatial freeform drag/resize & snapped bento grid, physical push-pin
 * tacks on every card, live elastic SVG threads connecting pins, inline editing,
 * checklists, tone cycling, and image pinning persisted in localStorage.
 */
(function () {
    "use strict";

    function initVisionboard() {
        const root = document.getElementById("visionboard-section");
        const stage = document.getElementById("vb-stage");
        const layoutBtn = document.getElementById("vb-layout-toggle");
        const linkBtn = document.getElementById("vb-link-toggle");
        const addNoteBtn = document.getElementById("vb-add-note");
        const addGoalBtn = document.getElementById("vb-add-goal");
        const addQuoteBtn = document.getElementById("vb-add-quote");
        const addImageBtn = document.getElementById("vb-add-image");
        const imageInput = document.getElementById("vb-image-input");
        const resetBtn = document.getElementById("vb-reset");
        const countLabel = document.getElementById("vb-status");
        const hintLabel = document.getElementById("vb-hint");

        if (!root || !stage) return;

        const STORAGE_KEY = "mavescom_visionboard_v2";

        function defaultState() {
            return {
                layout: "free",
                nextId: 6,
                cards: [
                    {
                        id: 1,
                        kind: "quote",
                        label: "01 // NORTH STAR",
                        tone: "bone",
                        span: 6,
                        x: 24,
                        y: 28,
                        w: 460,
                        h: 220,
                        z: 2,
                        title: "SHIP SYSTEMS THAT OUTLIVE THE HYPE.",
                        body: "SUB-100MS LATENCY · CLEAN ARCHITECTURE · ZERO BLOAT"
                    },
                    {
                        id: 2,
                        kind: "goals",
                        label: "02 // 2026 TARGETS",
                        tone: "ember",
                        span: 6,
                        x: 520,
                        y: 28,
                        w: 430,
                        h: 250,
                        z: 3,
                        title: "EXECUTION QUEUE",
                        tasks: [
                            { text: "SHIP EDGE-AI FALL DETECTION PIPELINE", done: false },
                            { text: "SCALE NIRIKSH & TEMP IN PRODUCTION", done: false },
                            { text: "REBUILD MAVESCOM IN FOUNDRY DARK", done: true }
                        ]
                    },
                    {
                        id: 3,
                        kind: "note",
                        label: "03 // PRINCIPLE",
                        tone: "dark",
                        span: 4,
                        x: 24,
                        y: 282,
                        w: 315,
                        h: 190,
                        z: 1,
                        title: "FIRST PRINCIPLES",
                        body: "SOLVE REAL BOTTLENECKS. KEEP INTERFACES SHARP, CODE MODULAR, AND EVERY BENCHMARK MEASURABLE."
                    },
                    {
                        id: 4,
                        kind: "note",
                        label: "04 // RESEARCH LANE",
                        tone: "dark",
                        span: 4,
                        x: 368,
                        y: 308,
                        w: 310,
                        h: 185,
                        z: 4,
                        title: "APPLIED VISION + BACKENDS",
                        body: "BRIDGING DISTRIBUTED APIS WITH REAL-TIME COMPUTER VISION & MULTILINGUAL RETRIEVAL."
                    },
                    {
                        id: 5,
                        kind: "quote",
                        label: "05 // MANTRA",
                        tone: "dark",
                        span: 4,
                        x: 702,
                        y: 308,
                        w: 252,
                        h: 185,
                        z: 5,
                        title: "BUILD DAILY.",
                        body: "AMRITA CSE // 2025–2029"
                    }
                ],
                threads: [
                    { id: "t1", from: 1, to: 2, color: "ember" },
                    { id: "t2", from: 1, to: 3, color: "ember" },
                    { id: "t3", from: 2, to: 4, color: "ember" },
                    { id: "t4", from: 4, to: 5, color: "bone" }
                ]
            };
        }

        function loadState() {
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                if (!raw) return defaultState();
                const parsed = JSON.parse(raw);
                if (!parsed || !Array.isArray(parsed.cards) || parsed.cards.length === 0) {
                    return defaultState();
                }
                if (!Array.isArray(parsed.threads)) parsed.threads = [];
                return parsed;
            } catch {
                return defaultState();
            }
        }

        let state = loadState();
        let topZ = state.cards.reduce((m, c) => Math.max(m, c.z || 1), 5);
        let linkingMode = false;
        let linkingFrom = null;
        let pointerStageX = 0;
        let pointerStageY = 0;

        // Persistent SVG layer for threads
        const svgNS = "http://www.w3.org/2000/svg";
        const svgLayer = document.createElementNS(svgNS, "svg");
        svgLayer.id = "vb-threads";
        svgLayer.setAttribute("class", "vb-threads");
        svgLayer.setAttribute("aria-hidden", "true");

        function saveState() {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            } catch {}
            updateStatus();
        }

        function updateStatus() {
            if (countLabel) {
                const p = String(state.cards.length).padStart(2, "0");
                const t = String(state.threads.length).padStart(2, "0");
                countLabel.textContent = `${p} PINS · ${t} THREADS // ${state.layout.toUpperCase()} MODE`;
            }
            if (layoutBtn) {
                layoutBtn.textContent = state.layout === "free" ? "[ MODE: FREE ]" : "[ MODE: GRID ]";
            }
            if (linkBtn) {
                linkBtn.classList.toggle("is-active", linkingMode || linkingFrom !== null);
                if (linkingFrom !== null) {
                    linkBtn.textContent = "PICK TARGET PIN...";
                } else if (linkingMode) {
                    linkBtn.textContent = "PICK SOURCE PIN...";
                } else {
                    linkBtn.textContent = "+ THREAD";
                }
            }
            if (hintLabel) {
                if (linkingFrom !== null) {
                    hintLabel.textContent = "CLICK ANOTHER PIN TO CONNECT THREAD (OR CLICK AGAIN / ESC TO CANCEL)";
                } else if (linkingMode) {
                    hintLabel.textContent = "CLICK ANY PIN TACK TO START A THREAD";
                } else {
                    hintLabel.textContent = "CLICK PINS TO THREAD · CLICK THREAD TO CUT · DRAG HEADERS · ⌟ RESIZE";
                }
            }
        }

        function isFreeDesktop() {
            return state.layout === "free" && window.innerWidth >= 1024;
        }

        function syncStageHeight() {
            if (!isFreeDesktop()) {
                stage.style.minHeight = "";
                return;
            }
            let maxBottom = 520;
            for (const c of state.cards) {
                const bottom = (c.y || 0) + (c.h || 200) + 28;
                if (bottom > maxBottom) maxBottom = bottom;
            }
            stage.style.minHeight = maxBottom + "px";
        }

        function bringToFront(card, el) {
            topZ += 1;
            card.z = topZ;
            if (el) el.style.zIndex = String(topZ);
        }

        function toggleThread(fromId, toId) {
            if (!fromId || !toId || fromId === toId) return;
            const existingIdx = state.threads.findIndex(
                (th) => (th.from === fromId && th.to === toId) || (th.from === toId && th.to === fromId)
            );
            if (existingIdx !== -1) {
                state.threads.splice(existingIdx, 1);
            } else {
                state.threads.push({
                    id: "t" + Date.now() + "_" + Math.floor(Math.random() * 999),
                    from: fromId,
                    to: toId,
                    color: "ember"
                });
            }
            saveState();
            drawThreads();
        }

        function removeThread(threadId) {
            state.threads = state.threads.filter((t) => t.id !== threadId);
            saveState();
            drawThreads();
        }

        function handlePinClick(cardId) {
            if (linkingFrom === null) {
                linkingFrom = cardId;
                linkingMode = true;
                updatePinHighlight();
                updateStatus();
                drawThreads();
            } else if (linkingFrom === cardId) {
                linkingFrom = null;
                linkingMode = false;
                updatePinHighlight();
                updateStatus();
                drawThreads();
            } else {
                const src = linkingFrom;
                linkingFrom = null;
                linkingMode = false;
                toggleThread(src, cardId);
                updatePinHighlight();
                updateStatus();
            }
        }

        function updatePinHighlight() {
            stage.querySelectorAll(".vb-card").forEach((cardEl) => {
                const id = Number(cardEl.dataset.id);
                const pin = cardEl.querySelector(".vb-pin");
                const isSource = linkingFrom === id;
                cardEl.classList.toggle("is-link-source", isSource);
                cardEl.classList.toggle("is-link-candidate", linkingFrom !== null && !isSource);
                if (pin) pin.classList.toggle("is-active", isSource);
            });
        }

        function getPinPosition(cardId) {
            const cardEl = stage.querySelector(`.vb-card[data-id="${cardId}"]`);
            if (!cardEl) return null;
            // Pin sits centered horizontally at top edge of the card
            return {
                x: cardEl.offsetLeft + cardEl.offsetWidth * 0.5,
                y: cardEl.offsetTop
            };
        }

        function buildSagPath(x1, y1, x2, y2) {
            const dist = Math.hypot(x2 - x1, y2 - y1);
            const sag = Math.min(48, Math.max(10, dist * 0.14));
            const cx = (x1 + x2) * 0.5;
            const cy = (y1 + y2) * 0.5 + sag;
            return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        }

        function drawThreads() {
            svgLayer.replaceChildren();

            for (const th of state.threads) {
                const p1 = getPinPosition(th.from);
                const p2 = getPinPosition(th.to);
                if (!p1 || !p2) continue;

                const d = buildSagPath(p1.x, p1.y, p2.x, p2.y);

                const group = document.createElementNS(svgNS, "g");
                group.setAttribute("class", "vb-thread-group");
                group.dataset.color = th.color || "ember";

                // Visible taut/weighted string
                const line = document.createElementNS(svgNS, "path");
                line.setAttribute("d", d);
                line.setAttribute("class", "vb-thread-line");

                // Wide invisible hit target so clicking a string cuts it easily
                const hit = document.createElementNS(svgNS, "path");
                hit.setAttribute("d", d);
                hit.setAttribute("class", "vb-thread-hit");
                hit.addEventListener("click", (e) => {
                    e.stopPropagation();
                    removeThread(th.id);
                });

                const title = document.createElementNS(svgNS, "title");
                title.textContent = "Click thread to cut";
                hit.appendChild(title);

                group.append(line, hit);
                svgLayer.appendChild(group);
            }

            // Live elastic preview string when picking target pin
            if (linkingFrom !== null) {
                const src = getPinPosition(linkingFrom);
                if (src) {
                    const preview = document.createElementNS(svgNS, "path");
                    preview.setAttribute("d", buildSagPath(src.x, src.y, pointerStageX || src.x, pointerStageY || src.y));
                    preview.setAttribute("class", "vb-thread-preview");
                    svgLayer.appendChild(preview);
                }
            }
        }

        function cycleTone(card) {
            const tones = ["dark", "ember", "bone"];
            card.tone = tones[(tones.indexOf(card.tone || "dark") + 1) % tones.length];
            saveState();
            render();
        }

        function cycleSpan(card) {
            const spans = [4, 6, 8, 12];
            const idx = spans.indexOf(card.span || 4);
            card.span = spans[(idx + 1) % spans.length];
            if (isFreeDesktop()) {
                const stageW = stage.clientWidth || 960;
                const targetW = Math.round((stageW - 48) * (card.span / 12));
                card.w = Math.max(240, Math.min(stageW - 32, targetW));
            }
            saveState();
            render();
        }

        function removeCard(id) {
            state.cards = state.cards.filter((c) => c.id !== id);
            state.threads = state.threads.filter((th) => th.from !== id && th.to !== id);
            if (linkingFrom === id) {
                linkingFrom = null;
                linkingMode = false;
            }
            saveState();
            render();
        }

        function createCardEl(card) {
            const el = document.createElement("article");
            el.className = "vb-card";
            el.dataset.id = String(card.id);
            el.dataset.tone = card.tone || "dark";
            el.dataset.span = String(card.span || 4);

            if (isFreeDesktop()) {
                const stageW = stage.clientWidth || 960;
                const safeW = Math.min(card.w || 320, Math.max(240, stageW - 32));
                const safeX = Math.max(12, Math.min(card.x ?? 24, Math.max(12, stageW - safeW - 12)));
                const safeY = Math.max(16, card.y ?? 28);
                el.style.left = safeX + "px";
                el.style.top = safeY + "px";
                el.style.width = safeW + "px";
                el.style.minHeight = (card.h || 190) + "px";
                el.style.zIndex = String(card.z || 1);
            }

            // Physical push-pin tack at top-center
            const pin = document.createElement("button");
            pin.type = "button";
            pin.className = "vb-pin";
            pin.title = "Pin / connect thread";
            pin.setAttribute("aria-label", "Connect thread from " + (card.label || "pin"));
            pin.addEventListener("pointerdown", (e) => e.stopPropagation());
            pin.addEventListener("click", (e) => {
                e.stopPropagation();
                handlePinClick(card.id);
            });
            el.appendChild(pin);

            // Header bar (drag handle in FREE mode)
            const header = document.createElement("div");
            header.className = "vb-card-head";
            header.setAttribute("data-vb-drag", "true");

            const labelEl = document.createElement("span");
            labelEl.className = "vb-card-label";
            labelEl.contentEditable = "true";
            labelEl.spellcheck = false;
            labelEl.textContent = card.label || "PIN";
            labelEl.addEventListener("input", () => {
                card.label = labelEl.textContent.trim().toUpperCase() || "PIN";
                saveState();
            });
            labelEl.addEventListener("pointerdown", (e) => e.stopPropagation());

            const actions = document.createElement("div");
            actions.className = "vb-card-actions";
            actions.addEventListener("pointerdown", (e) => e.stopPropagation());

            const linkIconBtn = document.createElement("button");
            linkIconBtn.type = "button";
            linkIconBtn.title = "Thread to another pin";
            linkIconBtn.textContent = "⌖";
            linkIconBtn.addEventListener("click", () => handlePinClick(card.id));

            const toneBtn = document.createElement("button");
            toneBtn.type = "button";
            toneBtn.title = "Cycle card tone";
            toneBtn.textContent = "◐";
            toneBtn.addEventListener("click", () => cycleTone(card));

            const spanBtn = document.createElement("button");
            spanBtn.type = "button";
            spanBtn.title = "Resize card width";
            spanBtn.textContent = "↔";
            spanBtn.addEventListener("click", () => cycleSpan(card));

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.title = "Remove pin";
            delBtn.textContent = "×";
            delBtn.addEventListener("click", () => removeCard(card.id));

            actions.append(linkIconBtn, toneBtn, spanBtn, delBtn);
            header.append(labelEl, actions);
            el.appendChild(header);

            // Body content by card kind
            const bodyWrap = document.createElement("div");
            bodyWrap.className = "vb-card-body";

            if (card.kind === "quote") {
                const title = document.createElement("div");
                title.className = "vb-quote-title basement-heading";
                title.contentEditable = "true";
                title.spellcheck = false;
                title.textContent = card.title || "VISION STATEMENT.";
                title.addEventListener("input", () => {
                    card.title = title.textContent;
                    saveState();
                });

                const sub = document.createElement("div");
                sub.className = "vb-quote-sub";
                sub.contentEditable = "true";
                sub.spellcheck = false;
                sub.textContent = card.body || "MILESTONE // 2026";
                sub.addEventListener("input", () => {
                    card.body = sub.textContent;
                    saveState();
                });

                bodyWrap.append(title, sub);
            } else if (card.kind === "goals") {
                const title = document.createElement("div");
                title.className = "vb-note-title";
                title.contentEditable = "true";
                title.spellcheck = false;
                title.textContent = card.title || "TARGET QUEUE";
                title.addEventListener("input", () => {
                    card.title = title.textContent;
                    saveState();
                });

                const list = document.createElement("div");
                list.className = "vb-task-list";
                const tasks = Array.isArray(card.tasks) ? card.tasks : [];
                card.tasks = tasks;

                tasks.forEach((task, idx) => {
                    const row = document.createElement("div");
                    row.className = "vb-task-row" + (task.done ? " is-done" : "");

                    const chk = document.createElement("button");
                    chk.type = "button";
                    chk.className = "vb-task-check";
                    chk.textContent = task.done ? "[×]" : "[ ]";
                    chk.addEventListener("click", () => {
                        task.done = !task.done;
                        saveState();
                        render();
                    });

                    const txt = document.createElement("span");
                    txt.className = "vb-task-text";
                    txt.contentEditable = "true";
                    txt.spellcheck = false;
                    txt.textContent = task.text || "NEW TARGET";
                    txt.addEventListener("input", () => {
                        task.text = txt.textContent;
                        saveState();
                    });

                    const rm = document.createElement("button");
                    rm.type = "button";
                    rm.className = "vb-task-rm";
                    rm.title = "Delete item";
                    rm.textContent = "−";
                    rm.addEventListener("click", () => {
                        tasks.splice(idx, 1);
                        saveState();
                        render();
                    });

                    row.append(chk, txt, rm);
                    list.appendChild(row);
                });

                const addItemBtn = document.createElement("button");
                addItemBtn.type = "button";
                addItemBtn.className = "vb-add-task";
                addItemBtn.textContent = "+ ADD TARGET";
                addItemBtn.addEventListener("click", () => {
                    tasks.push({ text: "NEW MILESTONE", done: false });
                    saveState();
                    render();
                });

                bodyWrap.append(title, list, addItemBtn);
            } else if (card.kind === "image") {
                const imgBox = document.createElement("div");
                imgBox.className = "vb-img-frame";
                const img = document.createElement("img");
                img.src = card.src || "";
                img.alt = card.body || "Visionboard pin";
                img.draggable = false;
                imgBox.appendChild(img);

                const cap = document.createElement("div");
                cap.className = "vb-note-body mt-2.5";
                cap.contentEditable = "true";
                cap.spellcheck = false;
                cap.textContent = card.body || "VISUAL REFERENCE";
                cap.addEventListener("input", () => {
                    card.body = cap.textContent;
                    saveState();
                });

                bodyWrap.append(imgBox, cap);
            } else {
                const title = document.createElement("div");
                title.className = "vb-note-title";
                title.contentEditable = "true";
                title.spellcheck = false;
                title.textContent = card.title || "NOTE TITLE";
                title.addEventListener("input", () => {
                    card.title = title.textContent;
                    saveState();
                });

                const text = document.createElement("div");
                text.className = "vb-note-body";
                text.contentEditable = "true";
                text.spellcheck = false;
                text.textContent = card.body || "TYPE YOUR NOTE HERE...";
                text.addEventListener("input", () => {
                    card.body = text.textContent;
                    saveState();
                });

                bodyWrap.append(title, text);
            }

            el.appendChild(bodyWrap);

            // Resize handle for FREE mode
            const resizeHandle = document.createElement("div");
            resizeHandle.className = "vb-resize-handle";
            resizeHandle.title = "Drag to resize";
            resizeHandle.innerHTML = "⌟";
            el.appendChild(resizeHandle);

            // Clicking a card while linking selects it as target pin
            el.addEventListener("click", (e) => {
                if (linkingFrom !== null && linkingFrom !== card.id && !e.target.isContentEditable) {
                    handlePinClick(card.id);
                }
            });

            el.addEventListener("pointerdown", () => {
                if (isFreeDesktop()) bringToFront(card, el);
            });

            header.addEventListener("pointerdown", (e) => {
                if (!isFreeDesktop()) return;
                if (e.target.closest("button") || e.target.isContentEditable) return;
                e.preventDefault();
                bringToFront(card, el);
                const startX = e.clientX;
                const startY = e.clientY;
                const origX = el.offsetLeft;
                const origY = el.offsetTop;
                const stageW = stage.clientWidth;

                const onMove = (ev) => {
                    const nx = Math.max(8, Math.min(stageW - el.offsetWidth - 8, origX + (ev.clientX - startX)));
                    const ny = Math.max(14, origY + (ev.clientY - startY));
                    card.x = Math.round(nx);
                    card.y = Math.round(ny);
                    el.style.left = card.x + "px";
                    el.style.top = card.y + "px";
                    syncStageHeight();
                    drawThreads();
                };

                const onUp = () => {
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                    saveState();
                };

                window.addEventListener("pointermove", onMove);
                window.addEventListener("pointerup", onUp);
            });

            resizeHandle.addEventListener("pointerdown", (e) => {
                if (!isFreeDesktop()) return;
                e.preventDefault();
                e.stopPropagation();
                bringToFront(card, el);
                const startX = e.clientX;
                const startY = e.clientY;
                const origW = el.offsetWidth;
                const origH = el.offsetHeight;
                const maxW = Math.max(240, stage.clientWidth - el.offsetLeft - 12);

                const onMove = (ev) => {
                    const nw = Math.max(220, Math.min(maxW, origW + (ev.clientX - startX)));
                    const nh = Math.max(140, origH + (ev.clientY - startY));
                    card.w = Math.round(nw);
                    card.h = Math.round(nh);
                    el.style.width = card.w + "px";
                    el.style.minHeight = card.h + "px";
                    syncStageHeight();
                    drawThreads();
                };

                const onUp = () => {
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                    saveState();
                };

                window.addEventListener("pointermove", onMove);
                window.addEventListener("pointerup", onUp);
            });

            return el;
        }

        function render() {
            stage.setAttribute("data-layout", isFreeDesktop() ? "free" : "grid");
            stage.replaceChildren(svgLayer);
            for (const card of state.cards) {
                stage.appendChild(createCardEl(card));
            }
            syncStageHeight();
            updatePinHighlight();
            updateStatus();
            requestAnimationFrame(drawThreads);
        }

        function addCard(kind, extra = {}) {
            const id = state.nextId++;
            const num = String(state.cards.length + 1).padStart(2, "0");
            const stageW = stage.clientWidth || 900;
            const offset = (state.cards.length % 5) * 26;
            topZ += 1;

            const prevCard = state.cards[state.cards.length - 1];
            const base = {
                id,
                kind,
                label: `${num} // ${kind.toUpperCase()}`,
                tone: kind === "quote" ? "ember" : "dark",
                span: kind === "quote" ? 6 : 4,
                x: Math.min(Math.max(24, stageW - 360), 36 + offset),
                y: 36 + offset,
                w: kind === "quote" ? 420 : 320,
                h: kind === "image" ? 260 : 195,
                z: topZ,
                ...extra
            };

            state.cards.push(base);
            if (prevCard) {
                state.threads.push({
                    id: "t" + Date.now() + "_" + id,
                    from: prevCard.id,
                    to: id,
                    color: "ember"
                });
            }
            saveState();
            render();
        }

        function compressImageFile(file, cb) {
            if (!file || !file.type.startsWith("image/")) return;
            const reader = new FileReader();
            reader.onload = () => {
                const img = new Image();
                img.onload = () => {
                    const maxSide = 680;
                    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                    const c = document.createElement("canvas");
                    c.width = Math.max(1, Math.round(img.width * scale));
                    c.height = Math.max(1, Math.round(img.height * scale));
                    const ctx = c.getContext("2d");
                    ctx.drawImage(img, 0, 0, c.width, c.height);
                    cb(c.toDataURL("image/jpeg", 0.84), file.name.replace(/\.[^.]+$/, "").toUpperCase());
                };
                img.src = reader.result;
            };
            reader.readAsDataURL(file);
        }

        stage.addEventListener("pointermove", (e) => {
            if (linkingFrom === null) return;
            const rect = stage.getBoundingClientRect();
            pointerStageX = e.clientX - rect.left;
            pointerStageY = e.clientY - rect.top;
            drawThreads();
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && (linkingMode || linkingFrom !== null)) {
                linkingMode = false;
                linkingFrom = null;
                updatePinHighlight();
                updateStatus();
                drawThreads();
            }
        });

        if (layoutBtn) {
            layoutBtn.addEventListener("click", () => {
                state.layout = state.layout === "free" ? "grid" : "free";
                saveState();
                render();
            });
        }

        if (linkBtn) {
            linkBtn.addEventListener("click", () => {
                if (linkingMode || linkingFrom !== null) {
                    linkingMode = false;
                    linkingFrom = null;
                } else {
                    linkingMode = true;
                }
                updatePinHighlight();
                updateStatus();
                drawThreads();
            });
        }

        if (addNoteBtn) {
            addNoteBtn.addEventListener("click", () => {
                addCard("note", {
                    title: "NEW IDEA",
                    body: "CLICK TO EDIT THIS VISIONBOARD NOTE."
                });
            });
        }

        if (addGoalBtn) {
            addGoalBtn.addEventListener("click", () => {
                addCard("goals", {
                    title: "SPRINT CHECKLIST",
                    tasks: [
                        { text: "DEFINE ARCHITECTURE", done: false },
                        { text: "BENCHMARK & SHIP", done: false }
                    ]
                });
            });
        }

        if (addQuoteBtn) {
            addQuoteBtn.addEventListener("click", () => {
                addCard("quote", {
                    title: "MAKE THINGS PEOPLE NEED.",
                    body: "2026 // MAVESCOM"
                });
            });
        }

        if (addImageBtn && imageInput) {
            addImageBtn.addEventListener("click", () => imageInput.click());
            imageInput.addEventListener("change", () => {
                const file = imageInput.files && imageInput.files[0];
                compressImageFile(file, (dataUrl, name) => {
                    addCard("image", {
                        label: "PIN // IMAGE",
                        src: dataUrl,
                        body: name || "VISUAL PIN"
                    });
                });
                imageInput.value = "";
            });
        }

        if (resetBtn) {
            resetBtn.addEventListener("click", () => {
                state = defaultState();
                topZ = 5;
                linkingMode = false;
                linkingFrom = null;
                saveState();
                render();
            });
        }

        stage.addEventListener("dragover", (e) => {
            e.preventDefault();
            stage.classList.add("is-dragover");
        });

        stage.addEventListener("dragleave", () => {
            stage.classList.remove("is-dragover");
        });

        stage.addEventListener("drop", (e) => {
            e.preventDefault();
            stage.classList.remove("is-dragover");
            const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            compressImageFile(file, (dataUrl, name) => {
                const rect = stage.getBoundingClientRect();
                addCard("image", {
                    label: "PIN // IMAGE",
                    src: dataUrl,
                    body: name || "VISUAL PIN",
                    x: Math.max(16, Math.round(e.clientX - rect.left - 160)),
                    y: Math.max(16, Math.round(e.clientY - rect.top - 90))
                });
            });
        });

        let resizeTimer = null;
        window.addEventListener("resize", () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(render, 120);
        });

        render();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initVisionboard);
    } else {
        initVisionboard();
    }
})();

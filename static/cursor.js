(function () {
    "use strict";

    if (typeof window === "undefined" || typeof document === "undefined") return;

    const STORAGE_KEY = "mavescom_cursor_mode";
    const MODES = ["ring", "reticle", "native"];

    function initFoundryCursor() {
        const hud = document.getElementById("cursor-hud");
        const layer = document.getElementById("foundry-cursor-layer");
        const dotEl = document.getElementById("fc-dot");
        const ringEl = document.getElementById("fc-ring");
        const reticleEl = document.getElementById("fc-reticle");
        const coordEl = document.getElementById("fc-coords");

        if (!hud || !layer || !dotEl || !ringEl || !reticleEl || !coordEl) return;

        const isFinePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
        if (!isFinePointer) {
            hud.style.display = "none";
            return;
        }

        let mode = "ring";
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved && MODES.includes(saved)) mode = saved;
        } catch {}

        let mouseX = -200;
        let mouseY = -200;
        let ringX = -200;
        let ringY = -200;
        let pointerInside = false;
        let hoveringInteractive = false;
        let hoverTag = "";
        let isPressed = false;
        let rafId = null;

        const buttons = hud.querySelectorAll("[data-cursor-mode]");

        function updateButtons() {
            buttons.forEach((btn) => {
                const active = btn.getAttribute("data-cursor-mode") === mode;
                btn.classList.toggle("is-active", active);
                btn.setAttribute("aria-pressed", active ? "true" : "false");
            });
        }

        function applyModeState() {
            const customActive = mode !== "native";
            document.documentElement.classList.toggle("has-custom-cursor", customActive && pointerInside);
            layer.classList.toggle("is-visible", customActive && pointerInside);
            layer.setAttribute("data-mode", mode);
            updateButtons();
            if (customActive && pointerInside) {
                syncImmediate();
                if (mode === "ring") ensureRingRaf();
            }
        }

        function setMode(nextMode) {
            if (!MODES.includes(nextMode)) return;
            mode = nextMode;
            try {
                localStorage.setItem(STORAGE_KEY, mode);
            } catch {}
            applyModeState();
        }

        function resolveInteractive(target) {
            if (!target || typeof target.closest !== "function") return null;
            return target.closest("a, button, input, textarea, select, [role='button'], .folder-label, #foundry-hero-stage");
        }

        function syncImmediate() {
            if (!pointerInside || mode === "native") return;
            if (mode === "ring") {
                const dotScale = isPressed ? 0.75 : hoveringInteractive ? 1.35 : 1;
                dotEl.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) translate(-50%, -50%) scale(${dotScale})`;
                dotEl.classList.toggle("is-hover", hoveringInteractive);
            } else if (mode === "reticle") {
                const retScale = isPressed ? 0.85 : hoveringInteractive ? 1.2 : 1;
                reticleEl.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) translate(-50%, -50%) scale(${retScale})`;
                reticleEl.classList.toggle("is-hover", hoveringInteractive);
                const ox = mouseX + 16 + 150 > window.innerWidth ? -145 : 16;
                const oy = mouseY + 16 + 24 > window.innerHeight ? -26 : 14;
                coordEl.style.transform = `translate3d(${mouseX + ox}px, ${mouseY + oy}px, 0)`;
                coordEl.classList.toggle("is-hover", hoveringInteractive);
            }
        }

        function renderRing() {
            rafId = null;
            if (!pointerInside || mode !== "ring") return;

            ringX += (mouseX - ringX) * 0.28;
            ringY += (mouseY - ringY) * 0.28;

            const ringScale = isPressed ? 0.82 : hoveringInteractive ? 1.5 : 1;
            ringEl.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%) scale(${ringScale})`;
            ringEl.classList.toggle("is-hover", hoveringInteractive);

            if (Math.abs(mouseX - ringX) > 0.2 || Math.abs(mouseY - ringY) > 0.2) {
                rafId = requestAnimationFrame(renderRing);
            } else {
                ringX = mouseX;
                ringY = mouseY;
                ringEl.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%) scale(${ringScale})`;
            }
        }

        function ensureRingRaf() {
            if (!rafId && mode === "ring" && pointerInside) {
                rafId = requestAnimationFrame(renderRing);
            }
        }

        document.addEventListener("mousemove", (e) => {
            mouseX = e.clientX;
            mouseY = e.clientY;
            if (!pointerInside) {
                pointerInside = true;
                ringX = mouseX;
                ringY = mouseY;
                applyModeState();
            }

            const hit = resolveInteractive(e.target);
            hoveringInteractive = Boolean(hit);
            if (hit) {
                if (hit.id === "foundry-hero-stage") hoverTag = "DRAG";
                else if (hit.matches("input, textarea")) hoverTag = "EDIT";
                else hoverTag = "OPEN";
            } else {
                hoverTag = "";
            }

            if (mode === "reticle") {
                const xStr = String(Math.max(0, Math.round(mouseX))).padStart(4, "0");
                const yStr = String(Math.max(0, Math.round(mouseY))).padStart(4, "0");
                coordEl.textContent = hoverTag ? `[${hoverTag}] ${xStr}:${yStr}` : `X:${xStr} Y:${yStr}`;
            }

            syncImmediate();
            ensureRingRaf();
        }, { passive: true });

        document.addEventListener("mouseleave", () => {
            pointerInside = false;
            isPressed = false;
            applyModeState();
        });

        window.addEventListener("blur", () => {
            pointerInside = false;
            isPressed = false;
            applyModeState();
        });

        document.addEventListener("mousedown", () => {
            isPressed = true;
            syncImmediate();
            ensureRingRaf();
        });

        document.addEventListener("mouseup", () => {
            isPressed = false;
            syncImmediate();
            ensureRingRaf();
        });

        buttons.forEach((btn) => {
            btn.addEventListener("click", () => {
                setMode(btn.getAttribute("data-cursor-mode"));
            });
        });

        document.addEventListener("keydown", (e) => {
            if (
                e.key.toLowerCase() === "c" &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey &&
                !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") &&
                !document.activeElement?.isContentEditable
            ) {
                const next = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
                setMode(next);
            }
        });

        applyModeState();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initFoundryCursor);
    } else {
        initFoundryCursor();
    }
})();

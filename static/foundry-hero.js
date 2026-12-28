/**
 * Foundry Bayer-Dithered Image Hero
 * Renders /static/images/me.png (or any dropped/selected image) through a
 * live WebGL 8x8 ordered Bayer dither shader in Ember Orange (#ff4d00) that
 * dissolves seamlessly into #080808 along all edges.
 */
(function () {
    "use strict";

    function initFoundryHero() {
        const container = document.getElementById("foundry-hero-stage");
        const canvas = document.getElementById("foundry-hero-canvas");
        const fileInput = document.getElementById("foundry-hero-file");
        const uploadBtn = document.getElementById("foundry-hero-upload");
        const resetBtn = document.getElementById("foundry-hero-reset");
        if (!container || !canvas) return;

        const DEFAULT_SRC = "/static/images/portrait.jpg";
        const offscreen = document.createElement("canvas");
        const octx = offscreen.getContext("2d", { willReadFrequently: false });

        let width = 0;
        let height = 0;
        let dpr = 1;
        let offW = 420;
        let offH = 340;

        let targetMouseX = 0.0;
        let targetMouseY = 0.0;
        let mouseX = 0.0;
        let mouseY = 0.0;
        let dragOffsetX = 0.0;
        let dragOffsetY = 0.0;
        let isDragging = false;
        let isHovering = false;
        let dragStartX = 0;
        let dragStartY = 0;

        let sourceImg = null;
        let imgReady = false;
        let customObjectUrl = null;

        const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        // WebGL1 Bayer dithering pipeline; falls back cleanly to Canvas2D if unavailable.
        const gl = canvas.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: false });
        let glState = null;

        function setupWebGL() {
            if (!gl) return null;

            const vsSource = [
                "attribute vec2 aPos;",
                "varying vec2 vUv;",
                "void main() {",
                "  vUv = aPos * 0.5 + 0.5;",
                "  gl_Position = vec4(aPos, 0.0, 1.0);",
                "}"
            ].join("\n");

            const fsSource = [
                "precision highp float;",
                "uniform sampler2D uTex;",
                "uniform vec2 uResolution;",
                "uniform float uPixelSize;",
                "uniform vec2 uLight;",
                "varying vec2 vUv;",
                "",
                "float bayer2(vec2 p) {",
                "  float x = mod(floor(p.x), 2.0);",
                "  float y = mod(floor(p.y), 2.0);",
                "  return (1.0 - x) * y * 3.0 + x * (1.0 - y) * 2.0 + x * y;",
                "}",
                "",
                "float bayer8(vec2 p) {",
                "  return (16.0 * bayer2(p) + 4.0 * bayer2(floor(p * 0.5)) + bayer2(floor(p * 0.25)) + 0.5) / 64.0;",
                "}",
                "",
                "void main() {",
                "  vec2 cell = floor(gl_FragCoord.xy / uPixelSize);",
                "  vec2 sampleUv = ((cell + 0.5) * uPixelSize) / uResolution;",
                "  sampleUv.y = 1.0 - sampleUv.y;",
                "  vec3 texRgb = texture2D(uTex, clamp(sampleUv, 0.0, 1.0)).rgb;",
                "  float lum = dot(texRgb, vec3(0.299, 0.587, 0.114));",
                "",
                "  // High-contrast halftone curve for mirror selfie (pops skin, glasses & hand against wall)",
                "  lum = clamp((lum - 0.10) * 1.45, 0.0, 1.0);",
                "  lum = pow(lum, 0.78);",
                "  float lightBoost = 1.0 + (1.0 - smoothstep(0.0, 0.85, length(vUv - (0.5 + uLight * 0.22)))) * 0.18;",
                "  lum = clamp(lum * lightBoost, 0.0, 1.0);",
                "",
                "  // Dissolve smoothly through Bayer dither along outer 13% edges into #080808",
                "  vec2 centered = vUv * 2.0 - 1.0;",
                "  float edgeX = smoothstep(0.01, 0.13, vUv.x) * smoothstep(0.99, 0.87, vUv.x);",
                "  float edgeY = smoothstep(0.01, 0.13, vUv.y) * smoothstep(0.99, 0.87, vUv.y);",
                "  float radial = 1.0 - smoothstep(0.70, 1.38, length(centered)) * 0.35;",
                "  lum = clamp(lum * edgeX * edgeY * radial, 0.0, 1.0);",
                "",
                "  float threshold = bayer8(cell);",
                "  float on = step(threshold, lum);",
                "",
                "  vec3 ember = vec3(1.0, 0.30196, 0.0);",
                "  vec3 ground = vec3(0.03137, 0.03137, 0.03137);",
                "  gl_FragColor = vec4(mix(ground, ember, on), 1.0);",
                "}"
            ].join("\n");

            function compile(type, src) {
                const shader = gl.createShader(type);
                gl.shaderSource(shader, src);
                gl.compileShader(shader);
                if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
                return shader;
            }

            const vs = compile(gl.VERTEX_SHADER, vsSource);
            const fs = compile(gl.FRAGMENT_SHADER, fsSource);
            if (!vs || !fs) return null;

            const prog = gl.createProgram();
            gl.attachShader(prog, vs);
            gl.attachShader(prog, fs);
            gl.linkProgram(prog);
            if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;

            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

            const aPos = gl.getAttribLocation(prog, "aPos");
            gl.enableVertexAttribArray(aPos);
            gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

            return {
                prog,
                tex,
                uTex: gl.getUniformLocation(prog, "uTex"),
                uResolution: gl.getUniformLocation(prog, "uResolution"),
                uPixelSize: gl.getUniformLocation(prog, "uPixelSize"),
                uLight: gl.getUniformLocation(prog, "uLight")
            };
        }

        glState = setupWebGL();

        function loadImageSrc(src, isCustom) {
            const img = new Image();
            img.onload = () => {
                sourceImg = img;
                imgReady = true;
                if (resetBtn) {
                    resetBtn.classList.toggle("hidden", !isCustom);
                }
                renderImageToOffscreen();
                drawOutput();
            };
            img.src = src;
        }

        function handleFile(file) {
            if (!file || !file.type.startsWith("image/")) return;
            if (customObjectUrl) {
                URL.revokeObjectURL(customObjectUrl);
            }
            customObjectUrl = URL.createObjectURL(file);
            loadImageSrc(customObjectUrl, true);
        }

        function resize() {
            const rect = container.getBoundingClientRect();
            width = Math.max(320, Math.floor(rect.width));
            height = Math.max(240, Math.floor(rect.height));
            dpr = Math.min(window.devicePixelRatio || 1, 2);

            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);

            const scale = 0.6;
            offW = Math.max(280, Math.floor(width * scale));
            offH = Math.max(220, Math.floor(height * scale));
            offscreen.width = offW;
            offscreen.height = offH;

            if (gl && glState) {
                gl.viewport(0, 0, canvas.width, canvas.height);
            }
            renderImageToOffscreen();
        }

        function renderImageToOffscreen() {
            octx.fillStyle = "#080808";
            octx.fillRect(0, 0, offW, offH);
            if (!imgReady || !sourceImg) return;

            // Cover crop biased toward the upper-middle portrait framing (hair, glasses, hand)
            const iw = sourceImg.naturalWidth || sourceImg.width;
            const ih = sourceImg.naturalHeight || sourceImg.height;
            if (!iw || !ih) return;

            const zoom = 1.0;
            const ratio = Math.max(offW / iw, offH / ih) * zoom;
            const dw = iw * ratio;
            const dh = ih * ratio;
            const panX = mouseX * -10 + dragOffsetX * 0.45;
            const panY = mouseY * -8 + dragOffsetY * 0.45;
            const dx = (offW - dw) * 0.5 + panX;
            const dy = (offH - dh) * 0.42 + panY;

            octx.drawImage(sourceImg, dx, dy, dw, dh);
        }

        function drawWebGL() {
            const s = glState;
            gl.useProgram(s.prog);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, s.tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, offscreen);

            gl.uniform1i(s.uTex, 0);
            gl.uniform2f(s.uResolution, canvas.width, canvas.height);
            gl.uniform1f(s.uPixelSize, Math.max(2.0, Math.round(2.4 * dpr)));
            gl.uniform2f(s.uLight, mouseX, -mouseY);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        function drawFallback2D() {
            const ctx2 = canvas.getContext("2d");
            if (!ctx2) return;
            const imgData = octx.getImageData(0, 0, offW, offH);
            const data = imgData.data;
            const bayer4 = [
                0, 8, 2, 10,
                12, 4, 14, 6,
                3, 11, 1, 9,
                15, 7, 13, 5
            ];
            for (let y = 0; y < offH; y++) {
                const row = (y & 3) * 4;
                const vy = y / offH;
                const ey = Math.min(1, Math.min(vy, 1 - vy) / 0.18);
                for (let x = 0; x < offW; x++) {
                    const idx = (y * offW + x) * 4;
                    const vx = x / offW;
                    const ex = Math.min(1, Math.min(vx, 1 - vx) / 0.18);
                    const lum = ((0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255) * ex * ey;
                    const thresh = (bayer4[row + (x & 3)] + 0.5) / 16;
                    if (lum > thresh) {
                        data[idx] = 255;
                        data[idx + 1] = 77;
                        data[idx + 2] = 0;
                    } else {
                        data[idx] = 8;
                        data[idx + 1] = 8;
                        data[idx + 2] = 8;
                    }
                    data[idx + 3] = 255;
                }
            }
            octx.putImageData(imgData, 0, 0);
            ctx2.imageSmoothingEnabled = false;
            ctx2.drawImage(offscreen, 0, 0, canvas.width, canvas.height);
        }

        function drawOutput() {
            if (glState) drawWebGL();
            else drawFallback2D();
        }

        let rafId = null;
        function scheduleMotion() {
            if (rafId || reducedMotion) return;
            rafId = requestAnimationFrame(stepMotion);
        }

        function stepMotion() {
            rafId = null;
            mouseX += (targetMouseX - mouseX) * 0.14;
            mouseY += (targetMouseY - mouseY) * 0.14;
            if (!isDragging) {
                dragOffsetX *= 0.9;
                dragOffsetY *= 0.9;
            }
            renderImageToOffscreen();
            drawOutput();

            const moving =
                isHovering ||
                isDragging ||
                Math.abs(targetMouseX - mouseX) > 0.005 ||
                Math.abs(targetMouseY - mouseY) > 0.005 ||
                Math.abs(dragOffsetX) > 0.1 ||
                Math.abs(dragOffsetY) > 0.1;

            if (moving) {
                scheduleMotion();
            }
        }

        container.addEventListener("pointermove", (e) => {
            isHovering = true;
            const rect = container.getBoundingClientRect();
            targetMouseX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            targetMouseY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
            if (isDragging) {
                dragOffsetX = Math.max(-40, Math.min(40, (e.clientX - dragStartX) * 0.25));
                dragOffsetY = Math.max(-30, Math.min(30, (e.clientY - dragStartY) * 0.25));
            }
            scheduleMotion();
        });

        container.addEventListener("pointerleave", () => {
            isHovering = false;
            targetMouseX = 0;
            targetMouseY = 0;
            isDragging = false;
            scheduleMotion();
        });

        container.addEventListener("pointerdown", (e) => {
            if (e.target.closest("button")) return;
            isDragging = true;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
            scheduleMotion();
        });

        window.addEventListener("pointerup", () => {
            if (isDragging) {
                isDragging = false;
                scheduleMotion();
            }
        });

        // Drag-and-drop or file picker to swap image into the Bayer canvas
        container.addEventListener("dragover", (e) => {
            e.preventDefault();
            container.classList.add("ring-1", "ring-[#ff4d00]");
        });

        container.addEventListener("dragleave", () => {
            container.classList.remove("ring-1", "ring-[#ff4d00]");
        });

        container.addEventListener("drop", (e) => {
            e.preventDefault();
            container.classList.remove("ring-1", "ring-[#ff4d00]");
            const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            handleFile(file);
        });

        if (uploadBtn && fileInput) {
            uploadBtn.addEventListener("click", () => fileInput.click());
            fileInput.addEventListener("change", () => {
                if (fileInput.files && fileInput.files[0]) {
                    handleFile(fileInput.files[0]);
                }
            });
        }

        if (resetBtn) {
            resetBtn.addEventListener("click", () => {
                if (customObjectUrl) {
                    URL.revokeObjectURL(customObjectUrl);
                    customObjectUrl = null;
                }
                if (fileInput) fileInput.value = "";
                loadImageSrc(DEFAULT_SRC, false);
            });
        }

        window.addEventListener("resize", () => {
            resize();
            drawOutput();
        });

        resize();
        drawOutput();
        loadImageSrc(DEFAULT_SRC, false);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initFoundryHero);
    } else {
        initFoundryHero();
    }
})();

/**
 * Foundry Wide 3D Bayer-Dithered "mavescom" Sculpture Banner
 * Pre-renders lowercase Basement Grotesque glyphs spelling "mavescom" left-to-right
 * with 3D depth extrusions shaded by an 8x8 ordered Bayer matrix in #ff4d00.
 */
(function () {
    "use strict";

    function initFoundryBanner() {
        const container = document.getElementById("foundry-banner-stage");
        const canvas = document.getElementById("foundry-banner-canvas");
        if (!container || !canvas) return;

        // Left-to-right overlapping sculptural "mavescom" wordmark
        const glyphs = [
            { ch: "m", nx: 0.14, ny: 0.50, size: 0.86, rot: -0.09, depth: 54, z: 0.72, par: 14, lum: 0.96 },
            { ch: "a", nx: 0.255, ny: 0.46, size: 0.88, rot: 0.07, depth: 56, z: 0.82, par: 17, lum: 0.98 },
            { ch: "v", nx: 0.36, ny: 0.53, size: 0.86, rot: -0.08, depth: 54, z: 0.76, par: 19, lum: 0.96 },
            { ch: "e", nx: 0.465, ny: 0.47, size: 0.90, rot: 0.06, depth: 58, z: 0.92, par: 22, lum: 1.00 },
            { ch: "s", nx: 0.568, ny: 0.52, size: 0.88, rot: -0.07, depth: 56, z: 0.86, par: 24, lum: 0.98 },
            { ch: "c", nx: 0.668, ny: 0.46, size: 0.88, rot: 0.08, depth: 56, z: 0.80, par: 22, lum: 0.97 },
            { ch: "o", nx: 0.77, ny: 0.51, size: 0.90, rot: -0.05, depth: 58, z: 0.95, par: 19, lum: 1.00 },
            { ch: "m", nx: 0.875, ny: 0.48, size: 0.86, rot: 0.07, depth: 54, z: 0.88, par: 16, lum: 0.97 }
        ];

        const offscreen = document.createElement("canvas");
        const octx = offscreen.getContext("2d", { willReadFrequently: false });

        let width = 0;
        let height = 0;
        let dpr = 1;
        let offW = 540;
        let offH = 220;
        let minDim = 220;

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

        let fontLoaded = false;
        let sprites = [];
        let bannerRect = { left: 0, top: 0, width: 1, height: 1 };
        const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        const measCanvas = document.createElement("canvas");
        const mctx = measCanvas.getContext("2d");

        function buildSprites() {
            const fontFace = fontLoaded
                ? '"Basement Grotesque", "Arial Black", sans-serif'
                : '"Arial Black", Impact, sans-serif';

            sprites = glyphs.map((g) => {
                const fontSize = Math.round(minDim * g.size);
                const pad = Math.max(8, Math.ceil(fontSize * 0.20));
                const fontSpec = "900 " + fontSize + "px " + fontFace;
                mctx.font = fontSpec;
                const tm = mctx.measureText(g.ch);
                const boxW = Math.ceil(Math.max(tm.width, fontSize * 0.65) + pad * 2);
                const boxH = Math.ceil(fontSize * 0.95 + pad * 2);
                const cx = boxW * 0.5;
                const cy = boxH * 0.5;

                // Dark separation halo under extrusion
                const shadowCanvas = document.createElement("canvas");
                shadowCanvas.width = boxW;
                shadowCanvas.height = boxH;
                const sctx = shadowCanvas.getContext("2d");
                sctx.font = fontSpec;
                sctx.textAlign = "center";
                sctx.textBaseline = "middle";
                sctx.shadowColor = "rgba(0, 0, 0, 0.98)";
                sctx.shadowBlur = Math.max(6, Math.round(fontSize * 0.11));
                sctx.fillStyle = "#000000";
                sctx.fillText(g.ch, cx, cy);

                // Extrusion body layer
                const sliceCanvas = document.createElement("canvas");
                sliceCanvas.width = boxW;
                sliceCanvas.height = boxH;
                const lctx = sliceCanvas.getContext("2d");
                lctx.font = fontSpec;
                lctx.textAlign = "center";
                lctx.textBaseline = "middle";
                const midV = Math.max(40, Math.min(185, Math.round(0.58 * 255 * g.z)));
                lctx.fillStyle = "rgb(" + midV + "," + midV + "," + midV + ")";
                lctx.fillText(g.ch, cx, cy);

                // Lit front cap with directional highlight & sharp rim
                const faceCanvas = document.createElement("canvas");
                faceCanvas.width = boxW;
                faceCanvas.height = boxH;
                const fctx = faceCanvas.getContext("2d");
                fctx.font = fontSpec;
                fctx.textAlign = "center";
                fctx.textBaseline = "middle";
                const half = fontSize * 0.48;
                const grad = fctx.createLinearGradient(cx - half, cy - half, cx + half, cy + half);
                const hi = Math.round(Math.min(1, g.lum) * 255);
                const lo = Math.round(Math.max(0.74, g.lum - 0.16) * 255);
                grad.addColorStop(0, "rgb(" + hi + "," + hi + "," + hi + ")");
                grad.addColorStop(0.68, "rgb(" + Math.round((hi + lo) * 0.52) + "," + Math.round((hi + lo) * 0.52) + "," + Math.round((hi + lo) * 0.52) + ")");
                grad.addColorStop(1, "rgb(" + lo + "," + lo + "," + lo + ")");
                fctx.fillStyle = grad;
                fctx.fillText(g.ch, cx, cy);
                fctx.lineWidth = Math.max(1.4, fontSize * 0.015);
                fctx.strokeStyle = "rgba(0, 0, 0, 0.72)";
                fctx.strokeText(g.ch, cx, cy);

                return { halfW: cx, halfH: cy, shadowCanvas, sliceCanvas, faceCanvas };
            });
        }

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
                "  float lum = texture2D(uTex, clamp(sampleUv, 0.0, 1.0)).r;",
                "",
                "  // Gentle edge dissolve into #080808 while keeping full mavescom legible",
                "  float edgeX = smoothstep(0.0, 0.07, vUv.x) * smoothstep(1.0, 0.93, vUv.x);",
                "  float edgeY = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);",
                "  lum = clamp(lum * edgeX * edgeY, 0.0, 1.0);",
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
                uPixelSize: gl.getUniformLocation(prog, "uPixelSize")
            };
        }

        glState = setupWebGL();

        // Precompute back-to-front order by z and slice opacity table once
        const glyphOrder = glyphs.map((g, idx) => ({ g, idx })).sort((a, b) => a.g.z - b.g.z).map((item) => item.idx);
        const slices = 8;
        const sliceAlphas = new Array(slices);
        for (let s = 0; s < slices; s++) {
            sliceAlphas[s] = 0.16 + Math.pow(s / slices, 1.35) * 0.72;
        }

        function refreshRect() {
            const rect = container.getBoundingClientRect();
            bannerRect = {
                left: rect.left,
                top: rect.top,
                width: Math.max(1, rect.width),
                height: Math.max(1, rect.height)
            };
            return rect;
        }

        function resize() {
            const rect = refreshRect();
            width = Math.max(320, Math.floor(rect.width));
            height = Math.max(200, Math.floor(rect.height));
            dpr = Math.min(window.devicePixelRatio || 1, 2);

            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);

            const scale = 0.45;
            offW = Math.min(500, Math.max(300, Math.floor(width * scale)));
            offH = Math.min(200, Math.max(140, Math.floor(height * scale)));
            offscreen.width = offW;
            offscreen.height = offH;
            minDim = Math.min(offH * 1.15, offW * 0.22);

            buildSprites();
            if (gl && glState) {
                gl.viewport(0, 0, canvas.width, canvas.height);
            }
        }

        function renderHeightmap() {
            octx.setTransform(1, 0, 0, 1, 0, 0);
            octx.globalAlpha = 1;
            octx.fillStyle = "#000000";
            octx.fillRect(0, 0, offW, offH);

            // Consistent sculptural extrusion angle biased downward-right + interactive mouse tilt
            const dirX = 0.42 + mouseX * 0.75;
            const dirY = 0.52 + mouseY * 0.75;

            for (let k = 0; k < glyphOrder.length; k++) {
                const i = glyphOrder[k];
                const g = glyphs[i];
                const sp = sprites[i];
                if (!sp) continue;

                const px = g.nx * offW + (mouseX * g.par) + dragOffsetX * (0.25 + g.z * 0.45);
                const py = g.ny * offH + (mouseY * g.par * 0.65) + dragOffsetY * (0.25 + g.z * 0.45);
                const driftRot = g.rot + mouseX * 0.04 * g.z;
                const cos = Math.cos(driftRot);
                const sin = Math.sin(driftRot);

                const extLen = (g.depth * minDim) / 210;
                const ex = -dirX * extLen;
                const ey = -dirY * extLen;

                // Occlusion shadow behind back extrusion
                octx.setTransform(cos, sin, -sin, cos, px + ex * 1.05, py + ey * 1.05);
                octx.globalAlpha = 1;
                octx.drawImage(sp.shadowCanvas, -sp.halfW, -sp.halfH);

                // Layered 3D extrusion body
                for (let s = 0; s < slices; s++) {
                    const invT = 1 - s / slices;
                    octx.setTransform(cos, sin, -sin, cos, px + ex * invT, py + ey * invT);
                    octx.globalAlpha = sliceAlphas[s];
                    octx.drawImage(sp.sliceCanvas, -sp.halfW, -sp.halfH);
                }

                // Bright orange front face
                octx.setTransform(cos, sin, -sin, cos, px, py);
                octx.globalAlpha = 1;
                octx.drawImage(sp.faceCanvas, -sp.halfW, -sp.halfH);
            }
            octx.setTransform(1, 0, 0, 1, 0, 0);
        }

        function drawWebGL() {
            const s = glState;
            gl.useProgram(s.prog);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, s.tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, offscreen);

            gl.uniform1i(s.uTex, 0);
            gl.uniform2f(s.uResolution, canvas.width, canvas.height);
            gl.uniform1f(s.uPixelSize, Math.max(2.0, Math.round(2.3 * dpr)));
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
                const ey = Math.min(1, Math.min(vy, 1 - vy) / 0.14);
                for (let x = 0; x < offW; x++) {
                    const idx = (y * offW + x) * 4;
                    const vx = x / offW;
                    const ex = Math.min(1, Math.min(vx, 1 - vx) / 0.07);
                    const lum = (data[idx] / 255) * ex * ey;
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

        let rafId = null;
        let lastRender = 0;

        function scheduleMotion() {
            if (rafId || reducedMotion) return;
            rafId = requestAnimationFrame(stepMotion);
        }

        function renderFrame() {
            renderHeightmap();
            if (glState) {
                drawWebGL();
            } else {
                drawFallback2D();
            }
        }

        function stepMotion(now) {
            rafId = null;

            if (!isDragging && now - lastRender < 24) {
                scheduleMotion();
                return;
            }
            lastRender = now;

            mouseX += (targetMouseX - mouseX) * 0.16;
            mouseY += (targetMouseY - mouseY) * 0.16;
            if (!isDragging) {
                dragOffsetX *= 0.88;
                dragOffsetY *= 0.88;
            }

            renderFrame();

            const moving =
                isDragging ||
                Math.abs(targetMouseX - mouseX) > 0.005 ||
                Math.abs(targetMouseY - mouseY) > 0.005 ||
                Math.abs(dragOffsetX) > 0.1 ||
                Math.abs(dragOffsetY) > 0.1;

            if (moving) {
                scheduleMotion();
            }
        }

        container.addEventListener("pointerenter", () => {
            refreshRect();
        });

        container.addEventListener("pointermove", (e) => {
            isHovering = true;
            targetMouseX = ((e.clientX - bannerRect.left) / bannerRect.width) * 2 - 1;
            targetMouseY = ((e.clientY - bannerRect.top) / bannerRect.height) * 2 - 1;
            if (isDragging) {
                dragOffsetX = Math.max(-45, Math.min(45, (e.clientX - dragStartX) * 0.25));
                dragOffsetY = Math.max(-35, Math.min(35, (e.clientY - dragStartY) * 0.25));
            }
            scheduleMotion();
        }, { passive: true });

        container.addEventListener("pointerleave", () => {
            isHovering = false;
            targetMouseX = 0;
            targetMouseY = 0;
            isDragging = false;
            scheduleMotion();
        });

        container.addEventListener("pointerdown", (e) => {
            refreshRect();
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

        window.addEventListener("scroll", refreshRect, { passive: true });

        window.addEventListener("resize", () => {
            resize();
            renderFrame();
        });

        resize();
        renderFrame();

        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => {
                fontLoaded = true;
                buildSprites();
                renderFrame();
            });
        } else {
            fontLoaded = true;
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initFoundryBanner);
    } else {
        initFoundryBanner();
    }
})();

document.addEventListener('DOMContentLoaded', function () {
    document.documentElement.setAttribute('data-theme', 'dark');

    document.addEventListener('click', function (event) {
        const folderLabel = event.target.closest('.folder-label');
        if (folderLabel) {
            const clickedLink = event.target.closest('a');
            if (clickedLink && clickedLink.getAttribute('href') && clickedLink.getAttribute('href') !== '#') {
                return;
            }

            const directory = folderLabel.closest('.directory');
            if (directory) {
                const folderContents = directory.querySelector(':scope > .folder-contents') || directory.querySelector('.folder-contents');
                const toggleIcon = folderLabel.querySelector('.toggle-icon');

                if (folderContents) {
                    const isHidden = folderContents.classList.contains('hidden');
                    if (isHidden) {
                        // Collapse sibling folders so only the clicked section stays open
                        const parentList = directory.parentElement;
                        if (parentList) {
                            parentList.querySelectorAll(':scope > .directory').forEach((sib) => {
                                if (sib === directory) return;
                                const sibContents = sib.querySelector(':scope > .folder-contents');
                                const sibIcon = sib.querySelector(':scope > .folder-label .toggle-icon');
                                if (sibContents) {
                                    sibContents.classList.remove('block');
                                    sibContents.classList.add('hidden');
                                }
                                if (sibIcon) {
                                    sibIcon.classList.remove('ph-caret-down');
                                    sibIcon.classList.add('ph-caret-right');
                                }
                            });
                        }

                        folderContents.classList.remove('hidden');
                        folderContents.classList.add('block');
                        if (toggleIcon) {
                            toggleIcon.classList.remove('ph-caret-right');
                            toggleIcon.classList.add('ph-caret-down');
                        }
                    } else {
                        folderContents.classList.remove('block');
                        folderContents.classList.add('hidden');
                        if (toggleIcon) {
                            toggleIcon.classList.remove('ph-caret-down');
                            toggleIcon.classList.add('ph-caret-right');
                        }
                    }
                }
            }
            return;
        }

        const presetBtn = event.target.closest('.demo-preset');
        if (presetBtn) {
            const demoInput = document.getElementById('demo-input');
            if (demoInput && presetBtn.dataset.text) {
                demoInput.value = presetBtn.dataset.text;
                resizeDemoTextarea();
            }
        }
    });

    // Interactive Basement Specimen Lab sliders
    const demoInput = document.getElementById('demo-input');
    const demoSize = document.getElementById('demo-size');
    const demoTracking = document.getElementById('demo-tracking');
    const demoLeading = document.getElementById('demo-leading');
    const demoReadout = document.getElementById('demo-readout');
    const demoSizeVal = document.getElementById('demo-size-val');
    const demoTrackingVal = document.getElementById('demo-tracking-val');
    const demoLeadingVal = document.getElementById('demo-leading-val');

    function resizeDemoTextarea() {
        if (!demoInput) return;
        demoInput.style.height = 'auto';
        demoInput.style.height = demoInput.scrollHeight + 'px';
    }

    function syncDemoStyles() {
        if (!demoInput || !demoSize || !demoTracking || !demoLeading) return;
        const s = demoSize.value;
        const t = demoTracking.value;
        const l = demoLeading.value;
        demoInput.style.fontSize = s + 'px';
        demoInput.style.letterSpacing = t + 'px';
        demoInput.style.lineHeight = l + '%';
        if (demoSizeVal) demoSizeVal.textContent = s + 'PX';
        if (demoTrackingVal) demoTrackingVal.textContent = t + 'px';
        if (demoLeadingVal) demoLeadingVal.textContent = l + '%';
        if (demoReadout) demoReadout.textContent = `S: ${s}PX | T: ${t}px | L: ${l}%`;
        resizeDemoTextarea();
    }

    if (demoInput && demoSize && demoTracking && demoLeading) {
        if (window.innerWidth < 768) {
            demoSize.value = '38';
        }
        [demoSize, demoTracking, demoLeading].forEach((slider) => {
            slider.addEventListener('input', syncDemoStyles);
        });
        demoInput.addEventListener('input', resizeDemoTextarea);
        window.addEventListener('resize', resizeDemoTextarea);
        syncDemoStyles();
    }

    const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
    const sidebar = document.getElementById('sidebar');
    const sidebarOverlay = document.getElementById('sidebar-overlay');

    if (mobileMenuToggle && sidebar && sidebarOverlay) {
        mobileMenuToggle.addEventListener('click', function () {
            sidebar.classList.toggle('open');
            sidebarOverlay.classList.toggle('open');
        });

        sidebarOverlay.addEventListener('click', function () {
            sidebar.classList.remove('open');
            sidebarOverlay.classList.remove('open');
        });
    }

    function expandToCurrentFile() {
        const currentPath = decodeURIComponent(window.location.pathname).replace(/\/+$/, '') || '/';

        document.querySelectorAll('.nav-tag').forEach((link) => {
            const href = decodeURIComponent(link.getAttribute('href') || '').replace(/\/+$/, '') || '/';
            if (href === currentPath) {
                link.classList.add('is-active');
            } else {
                link.classList.remove('is-active');
            }
        });

        const fileLinks = document.querySelectorAll('.file-link');
        const activeFileLink = Array.from(fileLinks).find((link) => {
            const href = decodeURIComponent(link.getAttribute('href') || '').replace(/\/+$/, '') || '/';
            return href === currentPath;
        });

        if (activeFileLink) {
            fileLinks.forEach((link) => {
                link.classList.remove('font-bold', 'is-active');
            });

            activeFileLink.classList.add('font-bold', 'is-active');

            let parentDirectory = activeFileLink.closest('.directory');
            while (parentDirectory) {
                const folderContents = parentDirectory.querySelector(':scope > .folder-contents') || parentDirectory.querySelector('.folder-contents');
                const toggleIcon = parentDirectory.querySelector(':scope > .folder-label .toggle-icon') || parentDirectory.querySelector('.toggle-icon');

                if (folderContents) {
                    folderContents.classList.remove('hidden');
                    folderContents.classList.add('block');
                }
                if (toggleIcon) {
                    toggleIcon.classList.remove('ph-caret-right');
                    toggleIcon.classList.add('ph-caret-down');
                }

                parentDirectory = parentDirectory.parentElement.closest('.directory');
            }
        }
    }

    expandToCurrentFile();

    const lightbox = document.getElementById('image-lightbox');
    const lightboxImg = document.getElementById('image-lightbox-img');
    const lightboxClose = document.getElementById('image-lightbox-close');

    if (lightbox && lightboxImg) {
        const openLightbox = (img) => {
            lightboxImg.src = img.currentSrc || img.src;
            lightboxImg.alt = img.alt || '';
            lightbox.classList.add('open');
            lightbox.setAttribute('aria-hidden', 'false');
        };

        const closeLightbox = () => {
            lightbox.classList.remove('open');
            lightbox.setAttribute('aria-hidden', 'true');
            lightboxImg.removeAttribute('src');
        };

        document.addEventListener('click', function (event) {
            const img = event.target.closest('img[data-lightbox], .markdown-content img');
            if (img && !img.closest('a')) {
                openLightbox(img);
            }
        });

        lightbox.addEventListener('click', function (event) {
            if (event.target === lightbox) {
                closeLightbox();
            }
        });

        if (lightboxClose) {
            lightboxClose.addEventListener('click', closeLightbox);
        }

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && lightbox.classList.contains('open')) {
                closeLightbox();
            }
        });
    }

    const headerSearchInput = document.getElementById('header-search-input');
    if (headerSearchInput) {
        document.addEventListener('keydown', function (event) {
            if (
                event.key === '/' &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.altKey &&
                !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') &&
                !document.activeElement?.isContentEditable
            ) {
                event.preventDefault();
                headerSearchInput.focus();
                headerSearchInput.select();
            }
        });
    }
});

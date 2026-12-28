document.addEventListener('DOMContentLoaded', function () {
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
        }
    });

    function setupThemeToggle(toggleElementId) {
        const themeToggleBtn = document.getElementById(toggleElementId);
        if (themeToggleBtn) {
            const htmlElement = document.documentElement;
            
            const savedTheme = localStorage.getItem('theme') || 'dark';
            htmlElement.setAttribute('data-theme', savedTheme);
            updateThemeUI(savedTheme, themeToggleBtn);
            
            themeToggleBtn.addEventListener('click', function () {
                const currentTheme = htmlElement.getAttribute('data-theme');
                const newTheme = currentTheme === 'light' ? 'dark' : 'light';
                
                htmlElement.setAttribute('data-theme', newTheme);
                localStorage.setItem('theme', newTheme);
                
                ['theme-toggle', 'mobile-theme-toggle'].forEach(id => {
                    const btn = document.getElementById(id);
                    if (btn) updateThemeUI(newTheme, btn);
                });
            });
        }
    }
    
    function updateThemeUI(theme, toggleBtn) {
        if (theme === 'dark') {
            toggleBtn.classList.remove('ph-moon-stars');
            toggleBtn.classList.add('ph-sun');
        } else {
            toggleBtn.classList.remove('ph-sun');
            toggleBtn.classList.add('ph-moon-stars');
        }
    }
    
    setupThemeToggle('theme-toggle');
    setupThemeToggle('mobile-theme-toggle');
    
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
        const fileLinks = document.querySelectorAll('.file-link');
        
        const activeFileLink = Array.from(fileLinks).find(link => {
            const href = decodeURIComponent(link.getAttribute('href') || '').replace(/\/+$/, '') || '/';
            return href === currentPath;
        });
        
        if (activeFileLink) {
            fileLinks.forEach(link => {
                link.classList.remove('font-bold');
            });
            
            activeFileLink.classList.add('font-bold');
            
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
});
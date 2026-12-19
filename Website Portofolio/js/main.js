(() => {
  'use strict';

  const body = document.body;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const navbar = document.getElementById('navbar');
  const updateNavbar = () => navbar.classList.toggle('scrolled', window.scrollY > 20);
  updateNavbar();
  window.addEventListener('scroll', updateNavbar, { passive: true });

  const navToggle = document.getElementById('nav-toggle');
  const navMenu = document.getElementById('nav-menu');
  const setMenu = (open) => {
    navMenu.classList.toggle('open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    navToggle.querySelector('use').setAttribute('href', open ? '#i-close' : '#i-menu');
  };
  navToggle.addEventListener('click', () => setMenu(!navMenu.classList.contains('open')));
  navMenu.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setMenu(false)));
  window.addEventListener('resize', () => {
    if (window.innerWidth > 820 && navMenu.classList.contains('open')) setMenu(false);
  });

  const navLinks = Array.from(document.querySelectorAll('.nav-link'));
  const sections = Array.from(document.querySelectorAll('main section[id]'));
  if ('IntersectionObserver' in window) {
    const navObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          navLinks.forEach((link) => link.classList.toggle('active', link.getAttribute('href') === '#' + entry.target.id));
        }
      });
    }, { rootMargin: '-35% 0px -55% 0px' });
    sections.forEach((section) => navObserver.observe(section));
  }

  const revealItems = Array.from(document.querySelectorAll('.reveal'));
  let revealObserver = null;
  if (reducedMotion || !('IntersectionObserver' in window)) {
    revealItems.forEach((item) => item.classList.add('in'));
  } else {
    revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
    revealItems.forEach((item) => revealObserver.observe(item));
  }

  const observeReveals = (items) => {
    items.forEach((item) => {
      if (reducedMotion || !revealObserver) item.classList.add('in');
      else revealObserver.observe(item);
    });
  };

  const modal = document.getElementById('project-modal');
  const modalPanel = modal.querySelector('.modal-panel');
  const modalContent = document.getElementById('modal-content');
  let lastFocused = null;

  const closeModal = () => {
    if (!modal.classList.contains('is-open')) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    body.style.overflow = '';
    modalContent.innerHTML = '';
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  };

  modal.querySelectorAll('[data-modal-close]').forEach((element) => {
    element.addEventListener('click', closeModal);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (modal.classList.contains('is-open')) closeModal();
      else if (navMenu.classList.contains('open')) setMenu(false);
      return;
    }
    if (event.key !== 'Tab' || !modal.classList.contains('is-open')) return;
    const focusable = Array.from(modalPanel.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter((element) => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const toast = document.getElementById('toast');
  let toastTimer = null;
  const showToast = (message) => {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  };

  document.querySelectorAll('a[href="#"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showToast('Placeholder link. Add a URL in index.html');
    });
  });

  document.querySelectorAll('.copy-btn').forEach((button) => {
    button.addEventListener('click', async () => {
      const email = button.dataset.email || '';
      let copied = false;
      try {
        if (!navigator.clipboard || !window.isSecureContext) throw new Error('Clipboard API unavailable');
        await navigator.clipboard.writeText(email);
        copied = true;
      } catch (error) {
        const helper = document.createElement('textarea');
        helper.value = email;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        helper.style.pointerEvents = 'none';
        document.body.appendChild(helper);
        helper.select();
        try {
          copied = document.execCommand('copy');
        } catch (fallbackError) {
          copied = false;
        }
        helper.remove();
      }

      if (!copied) {
        showToast('Could not copy. Please copy the email manually.');
        return;
      }

      showToast('Email copied to clipboard!');
      const label = button.querySelector('span');
      const original = label ? label.textContent : '';
      button.classList.add('copied');
      if (label) label.textContent = 'Copied';
      setTimeout(() => {
        button.classList.remove('copied');
        if (label) label.textContent = original;
      }, 2200);
    });
  });

  const contactForm = document.getElementById('contact-form');
  if (contactForm) {
    contactForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const formData = new FormData(contactForm);
      const name = String(formData.get('name') || '').trim();
      const email = String(formData.get('email') || '').trim();
      const goal = String(formData.get('goal') || '').trim();
      const message = String(formData.get('message') || '').trim();
      const feedback = document.getElementById('contact-form-feedback');
      const submitButton = contactForm.querySelector('button[type="submit"]');
      const accessKey = window.portfolioContactConfig && window.portfolioContactConfig.web3FormsAccessKey;

      if (!name || !email || !goal || !message) {
        if (feedback) feedback.textContent = 'Please complete every field before submitting.';
        return;
      }

      if (!accessKey) {
        if (feedback) feedback.textContent = 'Email form is not configured. Please contact me by email instead.';
        console.error('Web3Forms access key is missing from the built site.');
        return;
      }

      const originalButtonText = submitButton ? submitButton.textContent : '';
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Sending...';
      }
      if (feedback) feedback.textContent = '';

      try {
        const response = await fetch('https://api.web3forms.com/submit', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({
            access_key: accessKey,
            subject: `Portfolio inquiry: ${goal}`,
            from_name: name,
            email,
            message: `Goal: ${goal}\n\n${message}`
          })
        });
        const result = await response.json();

        if (!response.ok || !result.success) {
          const reason = result.message || 'The email service rejected the message.';
          console.error('Web3Forms submission failed:', reason);
          if (feedback) feedback.textContent = `Message was not sent: ${reason}`;
          return;
        }

        contactForm.reset();
        if (feedback) feedback.textContent = 'Message sent successfully. Thank you for reaching out.';
      } catch (error) {
        console.error('Could not submit the contact form:', error);
        if (feedback) {
          feedback.textContent = 'Could not reach the email service. Please try again or contact me by email.';
        }
      } finally {
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.textContent = originalButtonText;
        }
      }
    });
  }

  const projectsGrid = document.getElementById('projects-grid');
  const projectFilterBar = document.getElementById('project-filters');
  const projectState = { projects: [], visibleProjects: [] };
  let activeProjectFilter = 'all';
  const excludedSlugs = new Set(['shooterr-eahhhh', 'last-chance', 'spacejam', 'sokoban-atp']);

  const projectSlug = (project) => {
    const raw = String((project && (project.slug || project.url)) || '').trim().replace(/\/+$/, '');
    if (!raw) return '';
    try {
      return new URL(raw).pathname.split('/').filter(Boolean).pop().toLowerCase();
    } catch (error) {
      return raw.split('/').filter(Boolean).pop().toLowerCase();
    }
  };
  const fallbackDescription = 'Playable build and details available on itch.io.';

  const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });

  const safeUrl = (value) => {
    const url = String(value == null ? '' : value).trim();
    return /^(https?:\/\/|mailto:|tel:|\/|\.\/|\.\.\/|assets\/downloads\/)/i.test(url) ? url : '';
  };

  const platformLabels = {
    p_windows: 'Windows',
    p_osx: 'macOS',
    p_linux: 'Linux',
    p_android: 'Android',
    p_ios: 'iOS',
    p_html: 'Web',
    p_flash: 'Flash',
  };

  const badgeLabels = {
    p_html: 'Web',
    p_flash: 'Web',
    p_windows: 'PC',
    p_osx: 'Mac',
    p_linux: 'Linux',
    p_android: 'Android',
    p_ios: 'iOS',
  };

  const getPlatforms = (project) => {
    const traits = Array.isArray(project.platforms) ? project.platforms : [];
    const labels = [];
    traits.forEach((trait) => {
      const label = platformLabels[trait];
      if (label && !labels.includes(label)) labels.push(label);
    });
    return labels;
  };

  const getPlatformBadge = (project) => {
    const traits = Array.isArray(project.platforms) ? project.platforms : [];
    const order = ['p_html', 'p_flash', 'p_windows', 'p_osx', 'p_linux', 'p_android', 'p_ios'];
    const labels = [];
    order.forEach((trait) => {
      const label = badgeLabels[trait];
      if (traits.includes(trait) && label && !labels.includes(label)) labels.push(label);
    });
    return labels.join(' / ') || 'Web';
  };

  const getInitials = (title) => {
    const parts = String(title || '').replace(/[^A-Za-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  };

  const getMetaTags = (project) => {
    const tags = [];
    const add = (label, value) => {
      const text = String(value == null ? '' : value).trim();
      if (text) tags.push({ label, value: text });
    };
    add('Engine', project.engine);
    add('Role', project.role);
    add('Genre', project.genre);
    return tags;
  };


  const parseDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const getDateLabel = (value) => {
    const date = parseDate(value);
    if (!date) return '';
    try {
      return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
    } catch (error) {
      return String(date.getFullYear());
    }
  };

  const getCover = (project) => safeUrl(project.coverUrl || project.logo || '');

  const getScreenshots = (project) => {
    if (!Array.isArray(project.screenshots)) return [];
    return project.screenshots.map((item) => {
      if (typeof item === 'string') return safeUrl(item);
      if (item && typeof item === 'object') return safeUrl(item.url || item.src || item.image);
      return '';
    }).filter(Boolean);
  };

  const getDownloads = (project) => {
    const downloads = [];
    const seenUrls = new Set();
    const addDownload = (label, platform, size, url) => {
      const platformName = String(platform || '').trim().toLowerCase();
      if (platformName !== 'p_windows' && !platformName.includes('windows')) return;
      if (/^(mailto:|tel:)/i.test(String(url || '').trim())) return;
      const safeDownloadUrl = safeUrl(url);
      if (!safeDownloadUrl || seenUrls.has(safeDownloadUrl)) return;
      seenUrls.add(safeDownloadUrl);
      downloads.push({
        label: String(label || 'Download'),
        url: safeDownloadUrl,
        size: Number(size) || 0,
      });
    };

    if (Array.isArray(project.files)) {
      project.files.forEach((file) => {
        if (file && typeof file === 'object') addDownload(file.label, file.platform, file.size, file.url);
      });
    }

    const hasWindowsBuild = Array.isArray(project.platforms) && project.platforms.includes('p_windows');
    if (hasWindowsBuild && typeof project.downloadUrl === 'string') {
      addDownload('Download', 'Windows', 0, project.downloadUrl);
    }
    if (hasWindowsBuild && Array.isArray(project.downloads)) {
      project.downloads.forEach((file) => {
        if (file && typeof file === 'object') {
          addDownload(file.label, 'Windows', file.size, file.url || file.path);
        }
      });
    }

    return downloads;
  };

  const fileExtension = (label) => {
    const match = String(label).match(/\.([a-z0-9]+)$/i);
    return match ? match[1].toUpperCase() : 'FILE';
  };

  const formatSize = (bytes) => {
    if (!bytes) return '';
    const mb = bytes / 1024 / 1024;
    return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
  };

  const createPlaceholder = (title) => {
    const placeholder = document.createElement('div');
    placeholder.className = 'media-placeholder';
    placeholder.setAttribute('role', 'img');
    placeholder.setAttribute('aria-label', 'No image available');
    const initials = document.createElement('span');
    initials.className = 'placeholder-initials';
    initials.textContent = getInitials(title);
    const label = document.createElement('span');
    label.className = 'placeholder-label';
    label.textContent = 'None Image';
    placeholder.append(initials, label);
    return placeholder;
  };

  const attachImageFallback = (image) => {
    const replace = () => {
      if (!image.parentNode) return;
      image.replaceWith(createPlaceholder(image.getAttribute('data-title') || ''));
    };
    image.addEventListener('error', replace, { once: true });
    if (image.complete && image.naturalWidth === 0) replace();
  };

  const getYouTubeId = (url) => {
    const match = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    return match ? match[1] : '';
  };

  const getVimeoId = (url) => {
    const match = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    return match ? match[1] : '';
  };

  const buildTrailerMarkup = (url, title) => {
    const youtubeId = getYouTubeId(url);
    if (youtubeId) {
      return `<div class="modal-video-frame"><iframe src="https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}" title="${escapeHtml(title)} trailer" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>`;
    }
    const vimeoId = getVimeoId(url);
    if (vimeoId) {
      return `<div class="modal-video-frame"><iframe src="https://player.vimeo.com/video/${encodeURIComponent(vimeoId)}" title="${escapeHtml(title)} trailer" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe></div>`;
    }
    return `<video class="modal-video" controls preload="metadata" src="${escapeHtml(url)}"></video>`;
  };

  const buildTrailerPreview = (url, title, cover) => {
    const youtubeId = getYouTubeId(url);
    const vimeoId = getVimeoId(url);
    let thumbnail = cover;
    let playAttrs = `data-video="${escapeHtml(url)}"`;
    if (youtubeId) {
      thumbnail = `https://img.youtube.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`;
      playAttrs = `data-youtube="${escapeHtml(youtubeId)}"`;
    } else if (vimeoId) {
      playAttrs = `data-vimeo="${escapeHtml(vimeoId)}"`;
    }
    const media = thumbnail
      ? `<img src="${escapeHtml(thumbnail)}" alt="${escapeHtml(title)} trailer preview" data-media-image data-title="${escapeHtml(title)}">`
      : `<div class="media-placeholder" role="img" aria-label="No image available"><span class="placeholder-initials">${escapeHtml(getInitials(title))}</span><span class="placeholder-label">None Image</span></div>`;
    const overlay = `<div class="media-overlay"><button class="media-fullscreen" type="button" data-media-fullscreen aria-label="Toggle fullscreen"><svg class="icon"><use href="#i-expand"/></svg></button><span class="media-caption">Gameplay Trailer</span></div>`;
    return `<div class="trailer-preview">${media}${overlay}<button class="trailer-play" type="button" ${playAttrs} aria-label="Play trailer"><span aria-hidden="true">&#9654;</span></button></div>`;
  };

  const cleanDescription = (value) => {
    const source = String(value || '')
      .replace(/class\s*=\s*["'][^"']*formatted_description[^"']*["']\s*>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<\/(?:p|li|div|h[1-6])\s*>/gi, '\n')
      .replace(/<div\b[^>]*>?/gi, '\n');
    const parsed = new DOMParser().parseFromString(source, 'text/html');
    parsed.body.querySelectorAll('script, style, iframe, object, embed').forEach((element) => element.remove());
    return parsed.body.textContent
      .replace(/\u00a0/g, ' ')
      .replace(/\r/g, '')
      .replace(/\u2014/g, ' - ')
      .replace(/\u2013/g, '-')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  const allowedDescriptionTags = new Set([
    'a', 'blockquote', 'br', 'code', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'hr', 'i', 'img', 'li', 'ol', 'p', 'pre', 's', 'span', 'strong', 'table', 'tbody',
    'td', 'th', 'thead', 'tr', 'u', 'ul',
  ]);
  const descriptionColorPattern = /^(?:#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d.%\s,]+\)|[a-z]{1,20})$/i;

  const sanitizeDescriptionStyle = (style) => {
    const safeStyles = [];
    String(style || '').split(';').forEach((declaration) => {
      const separator = declaration.indexOf(':');
      if (separator === -1) return;
      const property = declaration.slice(0, separator).trim().toLowerCase();
      const value = declaration.slice(separator + 1).trim();
      let isSafe = false;

      if (property === 'font-family') isSafe = value.length <= 120 && /^[\w\s,'"_-]+$/.test(value);
      else if (property === 'font-size') {
        const match = value.match(/^(\d+(?:\.\d+)?)(px|em|rem|%)$/i);
        if (match) {
          const size = Number(match[1]);
          const unit = match[2].toLowerCase();
          isSafe = size > 0 && (
            (unit === 'px' && size <= 64)
            || ((unit === 'em' || unit === 'rem') && size <= 3)
            || (unit === '%' && size <= 200)
          );
        }
      } else if (property === 'font-weight') isSafe = /^(?:normal|bold|[1-9]00)$/i.test(value);
      else if (property === 'font-style') isSafe = /^(?:normal|italic|oblique)$/i.test(value);
      else if (property === 'text-align') isSafe = /^(?:left|right|center|justify|start|end)$/i.test(value);
      else if (property === 'text-decoration') isSafe = /^(?:none|underline|line-through)$/i.test(value);
      else if (property === 'line-height') isSafe = /^(?:[1-3](?:\.\d+)?|\d+(?:\.\d+)?(?:px|em|%))$/i.test(value);
      else if (property === 'color' || property === 'background-color') isSafe = descriptionColorPattern.test(value);

      if (isSafe) safeStyles.push(`${property}: ${value}`);
    });
    return safeStyles.join('; ');
  };

  const sanitizeDescriptionHtml = (value) => {
    const parsed = new DOMParser().parseFromString(String(value || ''), 'text/html');
    parsed.body.querySelectorAll('script, style, iframe, object, embed, svg, math').forEach((element) => element.remove());

    const serialize = (node) => {
      if (node.nodeType === 3) return escapeHtml(node.nodeValue);
      if (node.nodeType !== 1) return '';

      const tag = node.tagName.toLowerCase();
      if (tag === 'img') {
        const src = String(node.getAttribute('src') || '').trim();
        if (!/^https?:\/\//i.test(src)) return '';
        const alt = escapeHtml(node.getAttribute('alt') || '');
        return `<img src="${escapeHtml(src)}" alt="${alt}" loading="lazy">`;
      }

      const children = Array.from(node.childNodes).map(serialize).join('');
      if (!allowedDescriptionTags.has(tag)) return children;

      const attributes = [];
      if (tag === 'a') {
        const href = safeUrl(node.getAttribute('href'));
        if (href) attributes.push(`href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"`);
      }
      const safeStyle = sanitizeDescriptionStyle(node.getAttribute('style'));
      if (safeStyle) attributes.push(`style="${escapeHtml(safeStyle)}"`);
      if (tag === 'br' || tag === 'hr') return `<${tag}${attributes.length ? ` ${attributes.join(' ')}` : ''}>`;
      return `<${tag}${attributes.length ? ` ${attributes.join(' ')}` : ''}>${children}</${tag}>`;
    };

    return Array.from(parsed.body.childNodes).map(serialize).join('');
  };

  const formatPlainDescription = (value) => {
    const lines = cleanDescription(value).split('\n');
    const blocks = [];
    let paragraph = [];
    let list = [];

    const flushParagraph = () => {
      if (!paragraph.length) return;
      blocks.push(`<p>${paragraph.map(escapeHtml).join('<br>')}</p>`);
      paragraph = [];
    };
    const flushList = () => {
      if (!list.length) return;
      blocks.push(`<ul>${list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`);
      list = [];
    };

    lines.forEach((rawLine) => {
      const line = rawLine.trim();
      if (!line) {
        flushParagraph();
        flushList();
        return;
      }
      const bullet = line.match(/^(?:[-*•])\s+(.+)$/);
      if (bullet) {
        flushParagraph();
        list.push(bullet[1]);
        return;
      }
      const heading = line.match(/^(?:\d+[.)]\s+)?[^.!?]{1,56}:$|^\d+[.)]\s+.{1,56}$/);
      if (heading) {
        flushParagraph();
        flushList();
        blocks.push(`<h3>${escapeHtml(line)}</h3>`);
        return;
      }
      flushList();
      paragraph.push(line);
    });
    flushParagraph();
    flushList();
    return blocks.join('') || `<p>${escapeHtml(fallbackDescription)}</p>`;
  };

  const buildProjectModal = (project) => {
    const title = project.title || 'Untitled project';
    const screenshots = getScreenshots(project);
    const cover = getCover(project) || (screenshots[0] || '');
    const descriptionHtml = String(project.descriptionHtml || '').trim();
    const descriptionMarkup = descriptionHtml
      ? sanitizeDescriptionHtml(descriptionHtml) || formatPlainDescription(project.description || fallbackDescription)
      : formatPlainDescription(project.description || fallbackDescription);
    const dateLabel = getDateLabel(project.publishedAt);
    const platformBadge = getPlatformBadge(project);
    const engine = String(project.engine || '').trim();
    const views = Number(project.viewsCount) || 0;
    const downloads = Number(project.downloadsCount) || 0;
    const url = safeUrl(project.url);
    const trailerUrl = safeUrl(project.trailerUrl);
    const embedUrl = safeUrl(project.embedUrl);
    const projectFiles = getDownloads(project);
    const metaTags = getMetaTags(project);

    const mainMetaBits = [];
    if (dateLabel) mainMetaBits.push(`Released ${dateLabel}`);
    if (views > 0) mainMetaBits.push(`${views.toLocaleString('en-US')} views`);
    if (downloads > 0) mainMetaBits.push(`${downloads.toLocaleString('en-US')} downloads`);
    const mainMeta = mainMetaBits.map((item) => `<span>${escapeHtml(item)}</span>`).join('');
    const platformMeta = [platformBadge, engine].filter(Boolean).join(' / ');

    const mainMedia = trailerUrl
      ? buildTrailerPreview(trailerUrl, title, cover)
      : cover
        ? `<img src="${escapeHtml(cover)}" alt="${escapeHtml(title)} cover" data-media-image data-title="${escapeHtml(title)}">`
        : `<div class="media-placeholder" role="img" aria-label="No image available"><span class="placeholder-initials">${escapeHtml(getInitials(title))}</span><span class="placeholder-label">None Image</span></div>`;

    const gallery = screenshots.length ? `
      <section class="modal-gallery" aria-label="Screenshots">
        <h3 class="modal-section-label">Screenshots</h3>
        <div class="modal-thumbs">
          ${screenshots.map((shot, index) => `
            <button class="modal-thumb" type="button" data-shot="${escapeHtml(shot)}" aria-label="View screenshot ${index + 1}">
              <img src="${escapeHtml(shot)}" alt="${escapeHtml(title)} screenshot ${index + 1}" loading="lazy">
            </button>`).join('')}
        </div>
      </section>` : '';

    const tagMarkup = metaTags.length ? `
      <div class="meta-tags">
        ${metaTags.map((tag) => `<span class="meta-tag"><strong>${escapeHtml(tag.label)}</strong>${escapeHtml(tag.value)}</span>`).join('')}
      </div>` : '';

    const actions = [];
    if (url) actions.push(`<a class="btn btn-green" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Go to itch.io <span aria-hidden="true">&#8599;</span></a>`);
    projectFiles.forEach((file) => {
      const extension = fileExtension(file.label);
      const size = formatSize(file.size);
      const details = [extension !== 'FILE' ? extension : '', size].filter(Boolean).join(' · ');
      actions.push(`<a class="btn btn-download" href="${escapeHtml(file.url)}" download aria-label="Download ${escapeHtml(file.label)}">Download${details ? ` <span class="download-file">${escapeHtml(details)}</span>` : ''}</a>`);
    });
    if (embedUrl) actions.push(`<a class="btn btn-outline" href="${escapeHtml(embedUrl)}" target="_blank" rel="noopener noreferrer">Play in Browser <span aria-hidden="true">&#9654;</span></a>`);
    actions.push('<button class="btn btn-outline" type="button" data-modal-close>Close</button>');

    return `
      <header class="modal-header">
        <div class="modal-heading">
          <p class="modal-eyebrow">PROJECT DETAILS</p>
          <h2 class="modal-title" id="modal-title">${escapeHtml(title)}</h2>
          <div class="modal-meta">
            <div class="modal-meta-main">${mainMeta}</div>
            <div class="modal-meta-platform">${escapeHtml(platformMeta)}</div>
          </div>
        </div>
        <button class="modal-close" type="button" data-modal-close aria-label="Close project details">&times;</button>
      </header>
      <div class="modal-media-panel" id="modal-main-media">${mainMedia}</div>
      ${gallery}
      <section class="modal-details">
        <h3 class="modal-section-label">About this project</h3>
        <div class="modal-description">${descriptionMarkup}</div>
        ${tagMarkup}
      </section>
      <footer class="modal-actions">${actions.join('')}</footer>
    `;
  };

  const openProjectModal = (project) => {
    if (!project) return;
    lastFocused = document.activeElement;
    modalContent.innerHTML = buildProjectModal(project);

    const mainMedia = modalContent.querySelector('#modal-main-media');
    modalContent.querySelectorAll('[data-media-image]').forEach(attachImageFallback);

    modalContent.querySelectorAll('.trailer-play').forEach((button) => {
      button.addEventListener('click', () => {
        const videoUrl = button.dataset.youtube
          ? `https://www.youtube.com/watch?v=${encodeURIComponent(button.dataset.youtube)}`
          : button.dataset.vimeo
            ? `https://vimeo.com/${encodeURIComponent(button.dataset.vimeo)}`
            : button.dataset.video || '';
        if (!videoUrl || !mainMedia) return;
        mainMedia.innerHTML = buildTrailerMarkup(videoUrl, project.title || 'Project');
      });
    });

    const fullscreenButton = modalContent.querySelector('[data-media-fullscreen]');
    if (fullscreenButton && mainMedia && typeof mainMedia.requestFullscreen === 'function') {
      fullscreenButton.addEventListener('click', () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else mainMedia.requestFullscreen();
      });
    }

    modalContent.querySelectorAll('[data-modal-close]').forEach((button) => {
      button.addEventListener('click', closeModal);
    });

    const removeBrokenThumb = (thumbImage) => {
      const button = thumbImage.closest('.modal-thumb');
      if (!button) return;
      const gallery = button.closest('.modal-gallery');
      button.remove();
      if (gallery && !gallery.querySelector('.modal-thumb')) gallery.remove();
    };

    modalContent.querySelectorAll('.modal-thumb img').forEach((thumbImage) => {
      thumbImage.addEventListener('error', () => removeBrokenThumb(thumbImage), { once: true });
      if (thumbImage.complete && thumbImage.naturalWidth === 0) removeBrokenThumb(thumbImage);
    });

    modalContent.querySelectorAll('.modal-thumb').forEach((thumb) => {
      thumb.addEventListener('click', () => {
        const src = thumb.dataset.shot;
        if (!mainMedia || !src) return;
        const image = document.createElement('img');
        image.src = src;
        image.alt = `${project.title || 'Project'} screenshot`;
        image.setAttribute('data-media-image', '');
        image.setAttribute('data-title', project.title || 'Project');
        attachImageFallback(image);
        mainMedia.replaceChildren(image);
        modalContent.querySelectorAll('.modal-thumb').forEach((other) => other.classList.toggle('is-active', other === thumb));
      });
    });

    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    body.style.overflow = 'hidden';
    modalPanel.scrollTop = 0;
    modal.querySelector('.modal-close').focus();
  };

  const createProjectCard = (project, index) => {
    const title = project.title || 'Untitled project';
    const cover = getCover(project);
    const description = cleanDescription(project.description) || fallbackDescription;
    const url = safeUrl(project.url);
    const views = Number(project.viewsCount) || 0;
    const downloads = Number(project.downloadsCount) || 0;
    const engine = String(project.engine || '').trim();

    const badges = [`<span class="badge badge-platform">${escapeHtml(getPlatformBadge(project))}</span>`];
    const statBits = [];
    if (views > 0) statBits.push(`${views.toLocaleString('en-US')} views`);
    if (downloads > 0) statBits.push(`${downloads.toLocaleString('en-US')} downloads`);
    if (statBits.length) badges.push(`<span class="badge badge-stat">${escapeHtml(statBits.join(' · '))}</span>`);
    const tagBits = [engine, String(project.genre || '').trim()].filter(Boolean);
    if (tagBits.length) badges.push(`<span class="badge badge-tag">${escapeHtml(tagBits.join(' / '))}</span>`);

    const article = document.createElement('article');
    article.className = 'project-card reveal';
    article.style.setProperty('--delay', `${(index % 3) * 0.05}s`);

    const media = document.createElement('div');
    media.className = 'project-media';
    if (cover) {
      const image = document.createElement('img');
      image.src = cover;
      image.alt = `${title} cover`;
      image.loading = 'lazy';
      image.width = 640;
      image.height = 360;
      image.setAttribute('data-title', title);
      media.appendChild(image);
    } else {
      media.appendChild(createPlaceholder(title));
    }

    const bodyEl = document.createElement('div');
    bodyEl.className = 'project-body';
    bodyEl.innerHTML = `
      <h3 class="project-title">${escapeHtml(title)}</h3>
      <div class="project-badges">${badges.join('')}</div>
      <p class="project-summary">${escapeHtml(description)}</p>
      <div class="project-actions">
        <button class="btn btn-outline" type="button" data-project-view="${index}">View Project</button>
        ${url ? `<a class="btn btn-green" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Go to itch.io <span aria-hidden="true">&#8599;</span></a>` : ''}
      </div>
    `;

    article.append(media, bodyEl);
    return article;
  };

  const renderProjects = (projects) => {
    if (!projectsGrid) return;
    projectState.visibleProjects = projects;
    if (!projects.length) {
      const status = document.createElement('p');
      status.className = 'projects-status';
      status.textContent = projectState.projects.length
        ? 'No projects match this filter.'
        : 'No published projects to show yet. Visit itch.io for the latest builds.';
      projectsGrid.replaceChildren(status);
      return;
    }

    const fragment = document.createDocumentFragment();
    projects.forEach((project, index) => fragment.appendChild(createProjectCard(project, index)));
    projectsGrid.replaceChildren(fragment);
    projectsGrid.querySelectorAll('.project-media img').forEach(attachImageFallback);
    observeReveals(Array.from(projectsGrid.querySelectorAll('.reveal')));
  };

  const projectMatchesFilter = (project, filter) => {
    const engine = String(project.engine || '').trim().toLowerCase();
    if (filter === 'unity-csharp') return engine === 'unity / c#';
    if (filter === 'godot-gdscript') return engine === 'godot / gdscript';
    return Array.isArray(project.categories) && project.categories.includes(filter);
  };

  const setProjectFilter = (filter) => {
    const buttons = projectFilterBar ? Array.from(projectFilterBar.querySelectorAll('[data-project-filter]')) : [];
    if (buttons.length && !buttons.some((button) => button.getAttribute('data-project-filter') === filter)) return;

    activeProjectFilter = filter;
    buttons.forEach((button) => {
      const selected = button.getAttribute('data-project-filter') === filter;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });

    const visible = filter === 'all'
      ? projectState.projects
      : projectState.projects.filter((project) => projectMatchesFilter(project, filter));
    renderProjects(visible);
  };

  if (projectFilterBar) {
    projectFilterBar.addEventListener('click', (event) => {
      const element = event.target instanceof Element ? event.target : null;
      const button = element ? element.closest('[data-project-filter]') : null;
      if (!button || button.disabled) return;
      setProjectFilter(button.getAttribute('data-project-filter'));
    });
  }

  const loadProjects = async () => {
    if (!projectsGrid) return;
    try {
      const response = await fetch('src/data/projects.json', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const list = Array.isArray(payload) ? payload : (Array.isArray(payload && payload.projects) ? payload.projects : []);
      const visible = list.filter((item) => item && !excludedSlugs.has(projectSlug(item)));
      const sorted = visible.slice().sort((a, b) => {
        const dateA = parseDate(a && a.publishedAt);
        const dateB = parseDate(b && b.publishedAt);
        return (dateB ? dateB.getTime() : 0) - (dateA ? dateA.getTime() : 0);
      });
      projectState.projects = sorted;
      if (projectFilterBar) {
        projectFilterBar.setAttribute('aria-busy', 'false');
        projectFilterBar.querySelectorAll('button').forEach((button) => { button.disabled = false; });
      }
      setProjectFilter(activeProjectFilter);
    } catch (error) {
      console.warn('[projects] Unable to load src/data/projects.json', error);
      if (projectFilterBar) projectFilterBar.setAttribute('aria-busy', 'false');
      const status = document.createElement('p');
      status.className = 'projects-status';
      status.textContent = 'Projects could not be loaded right now. Please refresh or visit itch.io directly.';
      projectsGrid.replaceChildren(status);
    }
  };

  if (projectsGrid) {
    projectsGrid.addEventListener('click', (event) => {
      const element = event.target instanceof Element ? event.target : null;
      if (!element) return;
      const viewTrigger = element.closest('[data-project-view]');
      if (!viewTrigger) return;
      const project = projectState.visibleProjects[Number(viewTrigger.getAttribute('data-project-view'))];
      if (project) openProjectModal(project);
    });
    loadProjects();
  }

  const sceneLayer = document.getElementById('scene-layer');
  const bgCanvas = document.getElementById('bg-canvas');
  if (sceneLayer && bgCanvas && window.THREE) {
    const THREE = window.THREE;
    const renderer = new THREE.WebGLRenderer({ canvas: bgCanvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputEncoding = THREE.sRGBEncoding;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0, 14);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 1));
    const keyLight = new THREE.DirectionalLight(0xfff6ea, 0.7);
    keyLight.position.set(4, 7, 6);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xdae6dc, 0.3);
    fillLight.position.set(-4, 2, -3);
    scene.add(fillLight);

    const world = new THREE.Group();
    world.position.x = 0.5;
    scene.add(world);

    const rockMaterial = new THREE.MeshStandardMaterial({ color: 0x82766b, roughness: 1, flatShading: true });
    const soilMaterial = new THREE.MeshStandardMaterial({ color: 0x8c715a, roughness: 1, flatShading: true });
    const grassMaterial = new THREE.MeshStandardMaterial({ color: 0x4f7a55, roughness: 1, flatShading: true });
    const grassLightMaterial = new THREE.MeshStandardMaterial({ color: 0x6e9a6e, roughness: 1, flatShading: true });
    const ladderMaterial = new THREE.MeshStandardMaterial({ color: 0x9a8268, roughness: 1 });

    const islandYs = [3.4, 1.4, -0.6, -2.6, -4.6];
    islandYs.forEach((y, index) => {
      const island = new THREE.Group();
      island.position.y = y;
      island.scale.setScalar(index === 1 || index === 2 ? 0.86 : 1);

      const rock = new THREE.Mesh(new THREE.ConeGeometry(1.25, 1.55, 7, 1), rockMaterial);
      rock.rotation.x = Math.PI;
      rock.position.y = -0.78;
      island.add(rock);

      const soil = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.18, 0.28, 7), soilMaterial);
      soil.position.y = -0.1;
      island.add(soil);

      const grass = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.25, 0.2, 7), grassMaterial);
      grass.position.y = 0.12;
      island.add(grass);

      [
        [-0.6, 0.36, 0.2],
        [0.35, 0.36, -0.45],
        [0.75, 0.36, 0.3]
      ].forEach((position, positionIndex) => {
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 5), positionIndex % 2 ? grassLightMaterial : grassMaterial);
        tuft.position.set(position[0], position[1] + 0.12, position[2]);
        island.add(tuft);
      });

      world.add(island);
    });

    const ladderHeight = 8.8;
    const railGeometry = new THREE.CylinderGeometry(0.022, 0.022, ladderHeight, 6);
    [-0.16, 0.16].forEach((x) => {
      const rail = new THREE.Mesh(railGeometry, ladderMaterial);
      rail.position.set(x, 0, 0);
      world.add(rail);
    });
    const rungGeometry = new THREE.CylinderGeometry(0.02, 0.02, 0.35, 6);
    for (let y = -4.25; y <= 4.25; y += 0.55) {
      const rung = new THREE.Mesh(rungGeometry, ladderMaterial);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, y, 0);
      world.add(rung);
    }

    const character = new THREE.Group();
    const skinMaterial = new THREE.MeshStandardMaterial({ color: 0xd6a07d, roughness: 0.9, flatShading: true });
    const shirtMaterial = new THREE.MeshStandardMaterial({ color: 0x1f5e43, roughness: 0.9, flatShading: true });
    const pantsMaterial = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.9, flatShading: true });
    const hairMaterial = new THREE.MeshStandardMaterial({ color: 0x24211e, roughness: 1, flatShading: true });

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), skinMaterial);
    head.position.y = 0.62;
    character.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMaterial);
    hair.position.y = 0.64;
    character.add(hair);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.34, 8), shirtMaterial);
    torso.position.y = 0.35;
    character.add(torso);
    [-0.07, 0.07].forEach((x) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 6), pantsMaterial);
      leg.position.set(x, 0.08, 0);
      character.add(leg);
    });
    [-0.17, 0.17].forEach((x) => {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.3, 6), shirtMaterial);
      arm.position.set(x, 0.38, 0.04);
      arm.rotation.z = x > 0 ? -0.4 : 0.4;
      character.add(arm);
    });
    character.position.set(0, 2.5, 1.6);
    character.scale.setScalar(1.1);
    world.add(character);

    const climbTop = 2.5;
    const climbBottom = -4.2;
    let targetY = climbTop;
    let currentY = climbTop;
    let targetRotation = 0;
    let animationId = null;

    const readScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      targetY = climbTop - progress * (climbTop - climbBottom);
      if (reducedMotion) {
        currentY = targetY;
        character.position.y = currentY;
        renderer.render(scene, camera);
      }
    };

    const resizeScene = () => {
      const rect = sceneLayer.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      renderer.setSize(rect.width, rect.height, false);
      camera.aspect = rect.width / rect.height;
      camera.position.z = window.innerWidth < 700 ? 17 : 14;
      world.position.x = window.innerWidth < 700 ? 0 : 0.5;
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
    };

    window.addEventListener('pointermove', (event) => {
      targetRotation = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 0.7;
      if (reducedMotion) {
        world.rotation.y = targetRotation;
        renderer.render(scene, camera);
      }
    }, { passive: true });
    window.addEventListener('scroll', readScroll, { passive: true });
    window.addEventListener('resize', resizeScene);

    const tick = () => {
      animationId = requestAnimationFrame(tick);
      world.rotation.y += (targetRotation - world.rotation.y) * 0.05;
      currentY += (targetY - currentY) * 0.06;
      character.position.y = currentY;
      character.rotation.z = Math.sin(currentY * 2) * 0.05;
      renderer.render(scene, camera);
    };

    resizeScene();
    readScroll();
    currentY = targetY;
    character.position.y = currentY;
    renderer.render(scene, camera);

    if (!reducedMotion && !document.hidden) tick();

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        cancelAnimationFrame(animationId);
        animationId = null;
      } else if (!reducedMotion && animationId === null) {
        animationId = requestAnimationFrame(tick);
      }
    });
  }

  const skillTags = Array.from(document.querySelectorAll('.skill-tag'));
  const closeSkillTags = (except) => {
    skillTags.forEach((tag) => {
      if (tag !== except) {
        tag.classList.remove('is-open');
        tag.setAttribute('aria-expanded', 'false');
      }
    });
  };
  skillTags.forEach((tag) => {
    tag.addEventListener('click', (event) => {
      event.stopPropagation();
      const shouldOpen = !tag.classList.contains('is-open');
      closeSkillTags();
      if (shouldOpen) {
        tag.classList.add('is-open');
        tag.setAttribute('aria-expanded', 'true');
      }
    });
  });
  document.addEventListener('click', () => closeSkillTags());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSkillTags();
  });

  const practiceRows = Array.from(document.querySelectorAll('.practice-row'));
  practiceRows.forEach((row) => {
    const head = row.querySelector('.practice-row-head');
    head.addEventListener('click', () => {
      const shouldOpen = !row.classList.contains('is-open');
      practiceRows.forEach((other) => {
        other.classList.remove('is-open');
        const otherHead = other.querySelector('.practice-row-head');
        if (otherHead) otherHead.setAttribute('aria-expanded', 'false');
      });
      if (shouldOpen) {
        row.classList.add('is-open');
        head.setAttribute('aria-expanded', 'true');
      }
    });
  });

  if (finePointer) {
    document.documentElement.classList.add('has-pointer');
  }
})();

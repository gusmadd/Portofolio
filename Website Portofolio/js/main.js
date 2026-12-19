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
  if (reducedMotion || !('IntersectionObserver' in window)) {
    revealItems.forEach((item) => item.classList.add('in'));
  } else {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
    revealItems.forEach((item) => revealObserver.observe(item));
  }

  const modal = document.getElementById('project-modal');
  const modalPanel = modal.querySelector('.modal-panel');
  const modalContent = document.getElementById('modal-content');
  let lastFocused = null;

  const openModal = (id) => {
    const template = document.getElementById(id);
    if (!template) return;
    lastFocused = document.activeElement;
    modalContent.replaceChildren(template.content.cloneNode(true));
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    body.style.overflow = 'hidden';
    modalPanel.scrollTop = 0;
    modal.querySelector('.modal-close').focus();
  };

  const closeModal = () => {
    if (!modal.classList.contains('is-open')) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    body.style.overflow = '';
    modalContent.innerHTML = '';
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  };

  document.querySelectorAll('[data-modal-open]').forEach((button) => {
    button.addEventListener('click', () => openModal(button.dataset.modalOpen));
  });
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
      showToast('Placeholder link — add a URL in index.html');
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

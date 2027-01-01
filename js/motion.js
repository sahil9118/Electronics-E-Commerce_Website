// Visual-only motion shared by the existing storefront and admin pages.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const canAnimate = () => !reducedMotion.matches;

function startPageProgress() {
  if (!canAnimate() || document.getElementById('emPageProgress')) return;
  const bar = document.createElement('div');
  bar.id = 'emPageProgress';
  bar.className = 'em-page-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
  requestAnimationFrame(() => { bar.style.width = '68%'; });
  window.addEventListener('load', () => {
    bar.style.width = '100%';
    setTimeout(() => { bar.style.opacity = '0'; }, 180);
    setTimeout(() => bar.remove(), 520);
  }, { once: true });
  setTimeout(() => {
    bar.style.width = '100%';
    bar.style.opacity = '0';
    setTimeout(() => bar.remove(), 350);
  }, 2200);
}

function initScrollEffects() {
  const nav = document.querySelector('.navbar');
  const isStorefront = Boolean(nav && !document.querySelector('.admin-layout'));
  let scrollBtn = null;
  if (isStorefront) {
    scrollBtn = document.createElement('button');
    scrollBtn.type = 'button';
    scrollBtn.className = 'em-scroll-top';
    scrollBtn.setAttribute('aria-label', 'Scroll back to top');
    scrollBtn.title = 'Back to top';
    scrollBtn.innerHTML = '↑';
    scrollBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: canAnimate() ? 'smooth' : 'auto' });
    });
    document.body.appendChild(scrollBtn);
  }
  const onScroll = () => {
    const y = window.scrollY || 0;
    if (nav) nav.classList.toggle('is-scrolled', y > 18);
    if (scrollBtn) scrollBtn.classList.toggle('is-visible', y > 480);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

function initHeroSlider() {
  const hero = document.querySelector('.hero-section');
  const imgs = [...(hero?.querySelectorAll('.hero-slide-img img') || [])];
  const dots = [...(hero?.querySelectorAll('.hero-dot') || [])];
  const tag = hero?.querySelector('#heroTag');
  const title = hero?.querySelector('#heroTitle');
  const desc = hero?.querySelector('#heroDesc');
  if (!hero || imgs.length < 2) return;

  const slides = [
    {
      tag: 'BIG ELECTRONICS SALE • UP TO 40% OFF',
      title: 'Upgrade Your Tech With Top-Rated Electronics',
      desc: 'Shop 100% genuine smartphones, laptops, audio gear, and smart devices with fast delivery, Cash on Delivery, and secure online payments.'
    },
    {
      tag: 'FLAGSHIP WORKSTATIONS • PRO PERFORMANCE',
      title: 'Power Through Work & Gaming With Next-Gen Laptops',
      desc: 'Explore Apple, Dell, HP, and gaming rigs built for speed, crisp displays, and all-day battery life with official warranty.'
    },
    {
      tag: 'IMMERSIVE AUDIO & WEARABLES',
      title: 'Crystal-Clear Sound & Smart Watches For Everyday Life',
      desc: 'Discover noise-cancelling headphones, earbuds, speakers, and AMOLED smart watches at Electro Mart value prices.'
    }
  ];

  let idx = 0;
  let timer = null;
  let paused = false;

  const show = (next) => {
    idx = (next + imgs.length) % imgs.length;
    imgs.forEach((img, i) => img.classList.toggle('is-active', i === idx));
    dots.forEach((dot, i) => {
      dot.classList.toggle('is-active', i === idx);
      dot.setAttribute('aria-pressed', String(i === idx));
    });
    const slide = slides[idx % slides.length];
    if (tag) tag.textContent = slide.tag;
    if (title) title.textContent = slide.title;
    if (desc) desc.textContent = slide.desc;
  };

  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => show(i));
  });

  hero.addEventListener('mouseenter', () => { paused = true; });
  hero.addEventListener('mouseleave', () => { paused = false; });

  if (canAnimate()) {
    timer = setInterval(() => {
      if (!paused && !document.hidden) show(idx + 1);
    }, 5200);
    window.addEventListener('pagehide', () => clearInterval(timer), { once: true });
  }
}

function observeEntrances() {
  if (!canAnimate() || !('IntersectionObserver' in window)) return;
  const seen = new WeakSet();
  const selector = '.product-card, .category-card, .promo-item, .cart-item, .details-grid, .admin-card, .auth-card';
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('motion-arrived');
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px 80px 0px', threshold: 0.05 });

  function scan(root) {
    const elements = root.matches?.(selector) ? [root] : [];
    elements.push(...(root.querySelectorAll?.(selector) || []));
    for (const element of elements) {
      if (seen.has(element)) continue;
      seen.add(element);
      const index = [...(element.parentElement?.children || [])].indexOf(element);
      element.style.setProperty('--motion-delay', `${Math.min(Math.max(index, 0), 6) * 38}ms`);
      observer.observe(element);
    }
  }

  scan(document.body);
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) scan(node);
    }
  }).observe(document.body, { childList: true, subtree: true });
}

function flyToCart({ source, image }) {
  const cart = document.querySelector('.nav-actions a[href$="cart.html"]');
  const origin = source?.getBoundingClientRect?.();
  const destination = cart?.getBoundingClientRect();
  if (!canAnimate() || !origin || !destination || !image) return;
  const flyer = document.createElement('img');
  flyer.src = image;
  flyer.alt = '';
  flyer.className = 'motion-cart-flyer';
  flyer.style.left = `${origin.left + origin.width / 2 - 30}px`;
  flyer.style.top = `${origin.top + origin.height / 2 - 30}px`;
  document.body.append(flyer);
  const dx = destination.left + destination.width / 2 - (origin.left + origin.width / 2);
  const dy = destination.top + destination.height / 2 - (origin.top + origin.height / 2);
  flyer.animate([
    { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * .45}px, ${dy * .45 - 65}px) scale(.85)`, opacity: .95, offset: .48 },
    { transform: `translate(${dx}px, ${dy}px) scale(.25)`, opacity: 0 }
  ], { duration: 540, easing: 'cubic-bezier(.2,.75,.3,1)' }).finished.catch(() => {}).finally(() => flyer.remove());
}

function syncWishlistButtons(root = document) {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem('em_wishlist') || '[]'); } catch { saved = []; }
  const set = new Set(Array.isArray(saved) ? saved : []);
  root.querySelectorAll('.em-wish-btn[data-em-wish]').forEach((btn) => {
    const on = set.has(btn.dataset.emWish);
    const label = on ? '♥' : '♡';
    if (btn.getAttribute('aria-pressed') !== String(on)) {
      btn.classList.toggle('is-saved', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    if (btn.textContent !== label) btn.textContent = label;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  startPageProgress();
  document.body.classList.add('motion-page');
  initScrollEffects();
  initHeroSlider();
  observeEntrances();
  syncWishlistButtons();
  let wishQueued = false;
  new MutationObserver((records) => {
    if (wishQueued) return;
    const hasAdded = records.some((r) => r.addedNodes.length > 0);
    if (!hasAdded) return;
    wishQueued = true;
    requestAnimationFrame(() => { wishQueued = false; syncWishlistButtons(); });
  }).observe(document.body, { childList: true, subtree: true });
});

document.addEventListener('electromart:cart-added', (event) => {
  const badge = document.getElementById('cartBadge');
  if (badge && canAnimate()) {
    badge.classList.remove('badge-pop');
    void badge.offsetWidth;
    badge.classList.add('badge-pop');
  }
  flyToCart(event.detail || {});
});

document.addEventListener('click', (event) => {
  const wishBtn = event.target.closest('.em-wish-btn[data-em-wish]');
  if (wishBtn) {
    event.preventDefault();
    event.stopPropagation();
    const id = wishBtn.dataset.emWish;
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem('em_wishlist') || '[]'); } catch { saved = []; }
    if (!Array.isArray(saved)) saved = [];
    const exists = saved.includes(id);
    const next = exists ? saved.filter((x) => x !== id) : [...saved, id];
    try { localStorage.setItem('em_wishlist', JSON.stringify(next)); } catch { /* ignore */ }
    syncWishlistButtons();
    return;
  }
  const button = event.target.closest('.btn, .hero-btn-primary, .hero-btn-secondary, .search-form button');
  if (button && canAnimate()) {
    button.classList.remove('motion-tap');
    void button.offsetWidth;
    button.classList.add('motion-tap');
  }
  if (event.target.closest('.gallery-thumbs img') && canAnimate()) {
    document.getElementById('mainGalleryImg')?.animate([
      { opacity: .55, transform: 'scale(.97)' },
      { opacity: 1, transform: 'scale(1)' }
    ], { duration: 260, easing: 'ease-out' });
  }
});

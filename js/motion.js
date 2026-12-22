// Visual-only motion shared by the existing storefront and admin pages.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const canAnimate = () => !reducedMotion.matches;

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
  }, { rootMargin: '0px 0px 60px 0px', threshold: 0.08 });

  function scan(root) {
    const elements = root.matches?.(selector) ? [root] : [];
    elements.push(...(root.querySelectorAll?.(selector) || []));
    for (const element of elements) {
      if (seen.has(element)) continue;
      seen.add(element);
      const index = [...(element.parentElement?.children || [])].indexOf(element);
      element.style.setProperty('--motion-delay', `${Math.min(Math.max(index, 0), 6) * 42}ms`);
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

document.addEventListener('DOMContentLoaded', () => {
  document.body.classList.add('motion-page');
  observeEntrances();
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

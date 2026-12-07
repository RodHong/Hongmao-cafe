const backToTop = document.createElement('button');
backToTop.className = 'back-to-top';
backToTop.type = 'button';
backToTop.textContent = '↑ TOP';
backToTop.setAttribute('aria-label', '回到頁面頂端');
document.body.append(backToTop);

function updateBackToTop() {
  backToTop.hidden = window.scrollY < 320;
}

backToTop.addEventListener('click', () => {
  const heading = Array.from(document.querySelectorAll('h1')).find(node => node.getClientRects().length);
  if (heading) {
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
});

window.addEventListener('scroll', updateBackToTop, { passive: true });
window.addEventListener('pageshow', updateBackToTop);
updateBackToTop();

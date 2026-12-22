/**
 * SERYX - Controlador de Moods (js/moods.js)
 * 0 clics: Original (abajo) -> 1 clic: Morado (medio) -> 2 clics: Glass/Menta (arriba) -> 3 clics: Original
 * En agente.html solo aplica el mood configurado sin mostrar el botón.
 */
(() => {
  const STORAGE_KEY = 'sodie_mood';
  const THEMES = ['original', 'purple-dark', 'glass-mint'];
  const THEME_LABELS = {
    original: 'Original',
    'purple-dark': 'Morado',
    'glass-mint': 'Glass'
  };

  function leerTemaGuardado() {
    try {
      return localStorage.getItem(STORAGE_KEY) || 'original';
    } catch {
      return 'original';
    }
  }

  function guardarTema(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {}
  }

  function sincronizarThemeColor() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta || !document.body) return;
    const customVar = getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim();
    const bg = customVar || getComputedStyle(document.body).backgroundColor;
    if (bg && bg !== 'transparent' && !/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)$/i.test(bg)) {
      meta.setAttribute('content', bg);
    }
  }

  function aplicarTema(theme) {
    const valid = THEMES.includes(theme) ? theme : 'original';
    document.documentElement.setAttribute('data-theme', valid);
    guardarTema(valid);
    requestAnimationFrame(sincronizarThemeColor);
    return valid;
  }

  // Aplica de inmediato para evitar parpadeos
  let currentTheme = aplicarTema(leerTemaGuardado());

  document.addEventListener('DOMContentLoaded', () => {
    sincronizarThemeColor();

    const isAgente = /(?:^|\/)agente(?:\.html)?$/i.test(window.location.pathname);
    if (isAgente) return; // El visitante en agente.html solo ve el mood ya configurado
    if (document.getElementById('mood-vertical-switcher')) return;

    const rail = document.createElement('button');
    rail.type = 'button';
    rail.id = 'mood-vertical-switcher';
    rail.className = 'mood-vertical-rail';
    rail.title = `Cambiar Mood (actual: ${THEME_LABELS[currentTheme]} • Original / Morado / Glass)`;
    rail.setAttribute('aria-label', `Cambiar Mood (actual: ${THEME_LABELS[currentTheme]})`);
    rail.innerHTML = '<span class="mood-vertical-thumb"></span>';

    rail.addEventListener('click', () => {
      const idx = THEMES.indexOf(currentTheme);
      currentTheme = aplicarTema(THEMES[(idx >= 0 ? idx + 1 : 0) % THEMES.length]);
      rail.title = `Cambiar Mood (actual: ${THEME_LABELS[currentTheme]} • Original / Morado / Glass)`;
      rail.setAttribute('aria-label', `Cambiar Mood (actual: ${THEME_LABELS[currentTheme]})`);
    });

    document.body.appendChild(rail);
  });
})();

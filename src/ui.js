// Настройки меню: свёрнутость, положение, размер, прозрачность, акцент.
// Всё хранится в localStorage, так что переживает перезагрузку.

const KEY = 'cc.menu.v1';

const DEFAULTS = {
  collapsed: false,
  size: 'normal',
  pos: 'left',
  alpha: 86,
  accent: '#4a6cf7',
  moves: true,
  hint: true,
  movesCollapsed: false,
  secs: { look: true, game: true, net: true, tune: true },
  x: null,
  y: null,
};

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return { ...DEFAULTS, ...s, secs: { ...DEFAULTS.secs, ...(s.secs || {}) } };
  } catch {
    return null;
  }
}

const isMobile = () => window.matchMedia('(max-width: 640px)').matches;

export function initMenu() {
  const saved = load();
  const state = saved || { ...DEFAULTS, collapsed: isMobile(), secs: { ...DEFAULTS.secs } };

  const panel = document.getElementById('ui');
  const bar = document.getElementById('uiBar');
  const toggle = document.getElementById('uiToggle');
  const body = document.getElementById('uiBody');
  const moves = document.getElementById('moves');
  const movesHead = document.getElementById('movesHead');
  const hint = document.getElementById('hint');

  const el = {
    size: document.getElementById('uiSize'),
    pos: document.getElementById('uiPos'),
    alpha: document.getElementById('uiAlpha'),
    accent: document.getElementById('uiAccent'),
    moves: document.getElementById('uiMoves'),
    hint: document.getElementById('uiHint'),
  };

  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {}
  };

  function clampFree() {
    if (state.x == null || state.y == null) return;
    const w = panel.offsetWidth;
    const h = bar.offsetHeight + 8;
    state.x = Math.max(8, Math.min(state.x, window.innerWidth - w - 8));
    state.y = Math.max(8, Math.min(state.y, window.innerHeight - h));
  }

  function apply() {
    panel.classList.toggle('collapsed', state.collapsed);
    panel.classList.toggle('compact', state.size === 'compact');
    panel.classList.toggle('pos-right', state.pos === 'right');
    panel.classList.toggle('pos-free', state.pos === 'free');
    panel.style.setProperty('--ui-alpha', (state.alpha / 100).toFixed(2));
    panel.style.setProperty('--ui-acc', state.accent);

    if (state.pos === 'free' && state.x != null && state.y != null) {
      clampFree();
      panel.style.left = state.x + 'px';
      panel.style.top = state.y + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    } else {
      panel.style.left = '';
      panel.style.top = '';
      panel.style.right = '';
      panel.style.bottom = '';
    }

    for (const sec of panel.querySelectorAll('.sec')) {
      const key = sec.dataset.sec;
      sec.classList.toggle('collapsed', state.secs[key] === false);
    }

    if (moves) {
      moves.classList.toggle('hidden', !state.moves);
      moves.classList.toggle('collapsed', !!state.movesCollapsed);
    }
    if (hint) hint.style.display = state.hint ? '' : 'none';

    if (el.size) el.size.value = state.size;
    if (el.pos) el.pos.value = state.pos;
    if (el.alpha) el.alpha.value = state.alpha;
    if (el.accent) el.accent.value = state.accent;
    if (el.moves) el.moves.checked = state.moves;
    if (el.hint) el.hint.checked = state.hint;

    document.documentElement.style.setProperty('--ui-acc', state.accent);
  }

  function setCollapsed(v) {
    state.collapsed = !!v;
    apply();
    save();
  }

  // --- свернуть/развернуть ---
  toggle.addEventListener('click', () => setCollapsed(!state.collapsed));

  // --- секции ---
  for (const sec of panel.querySelectorAll('.sec')) {
    const head = sec.querySelector('.secHead');
    if (!head) continue;
    head.addEventListener('click', () => {
      const key = sec.dataset.sec;
      state.secs[key] = state.secs[key] === false;
      apply();
      save();
    });
  }

  // --- настройки меню ---
  el.size.addEventListener('change', () => {
    state.size = el.size.value;
    apply();
    save();
  });
  el.pos.addEventListener('change', () => {
    state.pos = el.pos.value;
    if (state.pos === 'free' && state.x == null) {
      state.x = panel.getBoundingClientRect().left;
      state.y = panel.getBoundingClientRect().top;
    }
    apply();
    save();
  });
  el.alpha.addEventListener('input', () => {
    state.alpha = Number(el.alpha.value);
    apply();
  });
  el.alpha.addEventListener('change', save);
  el.accent.addEventListener('input', () => {
    state.accent = el.accent.value;
    apply();
  });
  el.accent.addEventListener('change', save);
  el.moves.addEventListener('change', () => {
    state.moves = el.moves.checked;
    apply();
    save();
  });
  el.hint.addEventListener('change', () => {
    state.hint = el.hint.checked;
    apply();
    save();
  });

  // --- список ходов сворачивается тапом по заголовку ---
  if (moves && movesHead) {
    movesHead.addEventListener('click', () => {
      state.movesCollapsed = !state.movesCollapsed;
      apply();
      save();
    });
  }

  // --- перетаскивание за шапку (только на десктопе) ---
  let drag = null;
  bar.addEventListener('pointerdown', (e) => {
    if (isMobile()) return;
    if (e.target.closest('button')) return;
    if (e.button !== 0) return;
    const r = panel.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    state.x = e.clientX - drag.dx;
    state.y = e.clientY - drag.dy;
    if (state.pos !== 'free') {
      state.pos = 'free';
      if (el.pos) el.pos.value = 'free';
    }
    apply();
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    save();
  };
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);

  // на телефоне при смене ориентации/размера возвращаем меню вниз
  window.addEventListener('resize', () => {
    if (isMobile() && state.pos === 'free') {
      state.pos = 'left';
      if (el.pos) el.pos.value = 'left';
      apply();
      save();
    } else {
      apply();
    }
  });

  apply();

  // API для отладки/автотестов
  return {
    open() {
      setCollapsed(false);
    },
    close() {
      setCollapsed(true);
    },
    get: () => ({ ...state, secs: { ...state.secs } }),
    panel,
    body,
  };
}

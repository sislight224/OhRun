const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide',
};
const SWIPE = 22; // pixels before a drag counts, kept short so swipes land on time

export function bindInput(canvas, game) {
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const mode = game.mode();
    const action = KEYS[e.code];

    if (mode === 'playing') {
      if (action) { e.preventDefault(); game.action(action); }
      else if (e.code === 'Escape' || e.code === 'KeyP') game.pause();
      return;
    }
    if (mode === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) return game.pause();
    if (mode === 'results' && e.code === 'Escape') return game.back();

    // Leave focused controls to the browser.
    const el = document.activeElement;
    if (el && el !== document.body && el.matches('button, input, select, summary')) return;
    if (mode === 'menu') {
      if (action === 'left') game.world(-1);
      else if (action === 'right') game.world(1);
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') game.difficulty(-1);
      else if (action === 'slide') game.difficulty(1);
    }
    if (e.code === 'Enter' || e.code === 'Space') {
      if (mode === 'menu' || mode === 'results' || mode === 'paused') { e.preventDefault(); game.confirm(); }
    }
  });

  let start = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (start) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, used: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id || start.used) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    start.used = true;
    const sideways = Math.abs(dx) > Math.abs(dy);
    const mode = game.mode();
    if (mode === 'playing') game.action(sideways ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'jump' : 'slide');
    else if (mode === 'menu' && sideways) game.world(dx < 0 ? 1 : -1);
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    if (e.type === 'pointerup' && !start.used && game.mode() === 'playing') game.action('jump');
    start = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

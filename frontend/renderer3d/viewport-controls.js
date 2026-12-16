// Live floor and REFIT share one set of controls. Keep rendering and pointer
// math in world3d, including the single source of truth for button state.
const paths = {
  diorama: 'M12 2 2 7.5 12 13 22 7.5Z M2 8v9l10 5 10-5V8 M12 13v9',
  overhead: 'M3 3h18v18H3z M3 12h18 M12 3v18',
  orbit: 'M20 6C16 3 7 7 4 11s-3 8 2 8 14-6 15-10 M17 6l4-1 1 4 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  follow: 'M3 9V4h5 M16 4h5v5 M3 15v5h5 M16 20h5v-5 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M7 17q5-6 10 0',
  fit: 'M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5 M8 8h8v8H8z',
  plus: 'M5 12h14 M12 5v14',
  minus: 'M5 12h14',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4 M7 5h4v4H7z M13 15h4v4h-4z',
};

export function createViewportControls(parent, actions) {
  const bar = document.createElement('div');
  bar.id = 'stage-3d-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '3D camera controls');
  const panel = document.createElement('div');
  panel.id = 'w3d-settings';
  panel.hidden = true;

  function button(target, label, title, action, icon) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'w3d-bar-btn';
    b.title = title;
    b.setAttribute('aria-label', title);
    if (icon) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', paths[icon]);
      svg.appendChild(path);
      b.appendChild(svg);
    }
    if (label) {
      const text = document.createElement('span');
      text.textContent = label;
      b.appendChild(text);
    }
    b.addEventListener('click', e => { e.stopPropagation(); action(); });
    target.appendChild(b);
    return b;
  }

  const presets = [
    ['diorama', 'Diorama', 'Diorama view'],
    ['overhead', 'Top', 'Top view'],
    ['orbit', 'Orbit', 'Orbit the station'],
    ['follow', 'Follow', 'Follow the selected agent'],
  ].map(([id, label, title]) => {
    const b = button(bar, label, title, () => actions.preset(id), id);
    b.dataset.w3dCam = id;
    return b;
  });
  const navigation = [
    button(bar, '', 'Zoom out', () => actions.zoom(1 / 1.24), 'minus'),
    button(bar, '', 'Zoom in', () => actions.zoom(1.24), 'plus'),
    button(bar, '', 'Fit station', actions.fit, 'fit'),
  ];
  const settings = button(bar, '', 'View settings', () => expand(panel.hidden), 'settings');
  settings.setAttribute('aria-controls', panel.id);

  function expand(open) {
    panel.hidden = !open;
    settings.setAttribute('aria-expanded', String(open));
  }
  expand(false);
  const walls = button(panel, 'Walls', 'Cycle wall height', actions.walls);
  walls.dataset.w3dWalls = '1';
  const labels = button(panel, 'Crew names', 'Crew names', actions.labels);
  const bloom = button(panel, 'Bloom', 'Bloom', actions.bloom);
  bloom.dataset.w3dBloom = '1';
  const classic = button(panel, 'Switch to 2D', 'Switch to 2D', actions.classic);
  classic.setAttribute('data-w3d-2d', '1');
  const guide = document.createElement('div');
  guide.className = 'w3d-guide';
  guide.textContent = 'Drag to pan · Scroll to zoom\nRight-drag or Alt + drag to rotate';
  panel.appendChild(guide);
  bar.appendChild(panel);
  parent.appendChild(bar);

  const outside = e => { if (!panel.hidden && !bar.contains(e.target)) expand(false); };
  document.addEventListener('pointerdown', outside, true);
  bar.addEventListener('focusout', e => { if (!bar.contains(e.relatedTarget)) expand(false); });
  bar.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !panel.hidden) {
      e.stopPropagation();
      expand(false);
      settings.focus();
    }
  });

  function sync({ preset, cutaway, names, glow, lite, build, reduced, hasCrew }) {
    for (const b of presets) {
      const id = b.dataset.w3dCam;
      b.setAttribute('aria-pressed', String(id === preset));
      b.hidden = (id === 'orbit' && (build || reduced)) || (id === 'follow' && (build || !hasCrew));
    }
    for (const b of navigation) b.hidden = build; // REFIT has its own zoom and fit buttons.
    walls.textContent = 'Walls · ' + cutaway;
    walls.setAttribute('aria-label', 'Cycle wall height, currently ' + cutaway);
    labels.hidden = classic.hidden = build;
    labels.setAttribute('aria-pressed', String(names));
    bloom.disabled = lite;
    bloom.textContent = lite ? 'Bloom unavailable in Lite' : 'Bloom';
    bloom.setAttribute('aria-pressed', String(glow && !lite));
  }
  return { bar, sync, collapse: () => expand(false), dispose() { document.removeEventListener('pointerdown', outside, true); bar.remove(); } };
}

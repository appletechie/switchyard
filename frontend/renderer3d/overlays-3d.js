/* SWITCHYARD — renderer3d/overlays-3d.js : Pooled, zero-DOM-churn projected DOM
   telemetry layer over the live 3D WebGL2 station viewport.
   Renders per-agent live activity plates, speech/chatter bubbles, awaiting-approval
   badges, bound bay nameplates + status lamps, line-watch plates, routing nags,
   and crisp single-line hover glances with 2D screen-space collision avoidance. */

import { PROP_LABELS } from './props-3d.js';

// Use the same source as the inspector. Never infer a blocker from an idle
// pose or promote an action from the last snapshot after a disconnect.
export function workNotice(agent) {
  const status = agent?.status;
  if (status !== 'blocked' && status !== 'review' && status !== 'running') return null;
  const label = status === 'blocked' ? 'Blocked' : status === 'review' ? 'Review' : 'Running';
  const color = status === 'blocked' ? '#ff9387' : status === 'review' ? '#ffd484' : '#62eddc';
  const text = String((status === 'blocked' ? agent.reason : agent.action) || '').replace(/\s+/g, ' ').trim();
  return { label, color, text, live: status === 'running', blocked: status === 'blocked' };
}


// The 2D character chatter is a sequence of sprite indices. It is decoration,
// not a message. Do not print those raw numbers over the workstation.
export function chatterText(value) {
  const text = String(typeof value === 'string' ? value : value?.text || '').trim();
  return /^\d+(?:,\d+)*$/.test(text) ? '' : text;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function formatUsd(plate) {
  if (!plate || plate.usd == null || plate.unpriced || !(Number(plate.usd) > 0)) return '';
  const n = Number(plate.usd);
  return (plate.est ? '~$' : '$') + (n < 0.01 ? n.toFixed(3) : n.toFixed(2));
}

function cleanToolLabel(name, target) {
  if (!name) return '';
  const short = String(name).replace(/^(?:tool\.|mcp\.|cap\.)/i, '').replace(/_/g, ' ');
  return target ? `${short} ${target}` : short;
}

function splitLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return { title: '', sub: '' };
  const idx = s.indexOf('·');
  if (idx >= 0) {
    return {
      title: s.slice(0, idx).trim(),
      sub: s.slice(idx + 1).trim(),
    };
  }
  return { title: s, sub: '' };
}

function propGlanceParts(p) {
  if (!p) return { title: '', sub: '' };
  if (p.label) {
    const sp = splitLabel(p.label);
    if (!sp.sub && (p.cap || p.power || p.grant)) {
      sp.sub = String(p.cap || p.power || p.grant).toUpperCase();
    }
    return sp;
  }
  const t = p.t || p.type || '';
  const mapped = (PROP_LABELS && PROP_LABELS[t]) || '';
  if (mapped) {
    const sp = splitLabel(mapped);
    if (p.name) sp.title = String(p.name).toUpperCase();
    if (p.cap || p.power || p.grant) sp.sub = String(p.cap || p.power || p.grant).toUpperCase();
    return sp;
  }
  return {
    title: String(p.name || t || 'PROP').toUpperCase().replace(/_/g, ' '),
    sub: String(p.cap || p.power || p.grant || '').toUpperCase(),
  };
}

/**
 * Create a pooled DOM overlay controller anchored inside `hostEl` (#stage-wrap).
 * @param {HTMLElement} hostEl
 */
export function createOverlays3D(hostEl, inspect) {
  const root = document.createElement('div');
  root.id = 'stage-3d-overlays';
  root.setAttribute('aria-hidden', 'true');
  if (hostEl) hostEl.appendChild(root);

  // Interactive labels live outside the decorative, aria-hidden telemetry tree.
  const labels = document.createElement('div');
  labels.className = 'w3d-stations';
  labels.setAttribute('role', 'group');
  labels.setAttribute('aria-label', 'Inspect workstations');
  hostEl?.appendChild(labels);
  const controls = new Map();
  // App text zoom also scales the canvas. Use the same media breakpoint as the agent dock.
  const bottomDock = globalThis.matchMedia?.('(max-width: 760px)');

  function stationTag(bay, selectedId, project, w, h, placed) {
    let tag = controls.get(bay.id);
    if (!tag) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'w3d-station';
      el.dataset.lane = bay.id;
      const name = document.createElement('span');
      const status = document.createElement('small');
      el.append(name, status);
      tag = { el, name, status };
      el.addEventListener('click', () => inspect(tag.agentId, bay.id));
      labels.appendChild(el);
      controls.set(bay.id, tag);
    }
    const { el } = tag;
    const a = bay.agent;
    tag.agentId = a?.id || null;
    const state = a?.status || 'empty';
    const selected = !!tag.agentId && tag.agentId === selectedId;
    const description = [bay.title, a?.name, a ? state : 'No agent assigned',
      workNotice(a)?.text].filter(Boolean).join(' · ');
    const compact = w < 510;
    const key = [description, selected, compact].join('|');
    if (tag.key !== key) {
      tag.key = key;
      el.dataset.state = state;
      el.classList.toggle('selected', selected);
      el.title = description;
      el.setAttribute('aria-label', 'Inspect ' + description);
      tag.name.textContent = bay.title;
      tag.status.textContent = state === 'review' ? '?' : state === 'blocked' ? '!' :
        state === 'running' ? '▸' : state === 'unknown' ? '–' : '';
    }
    const center = project(bay.x, .2, bay.z);
    const outer = project(bay.x + (bay.flanked ? bay.side * bay.width / 2 : 0), .25,
      bay.z + (bay.flanked ? 0 : bay.side * bay.depth / 2));
    const dx = outer.x - center.x, dy = outer.y - center.y;
    const side = Math.abs(dx) > Math.abs(dy);
    const width = bay.id === 'pod' ? 62 : compact ? 86 : 96;
    const height = 27;
    const dockBelow = bottomDock?.matches ?? w <= 760;
    const inset = dockBelow ? 4 : 110;
    const x = Math.round(clamp(outer.x + (side ? Math.sign(dx) * (width / 2 + 8) : 0) - width / 2, inset, w - width - 4));
    let y = Math.round(outer.y - (side ? height / 2 : dy < 0 ? height + 8 : -4));
    // There is no label when a bay has scrolled off screen. At steep orbit
    // angles omit a label rather than cover a request or move to another bay.
    const fits = () => y > 53 && y + height < h - (dockBelow ? 77 : 5) && !placed.some(r =>
      x < r.x + r.w + 3 && x + width + 3 > r.x && y < r.y + r.h + 3 && y + height + 3 > r.y);
    if (!fits()) y = Math.round(project(bay.x, 2.04, bay.z).y - height - 3);
    if (!fits()) y = Math.round(center.y + 8);
    const visible = center.visible && center.x > 0 && center.x < w && center.y >= 0 &&
      center.y < h && x > 2 && x + width < w - 2 && fits();
    if (el.hidden === visible) el.hidden = !visible;
    if (!visible) return;
    placed.push({ x, y, w: width, h: height });
    if (tag.width !== width) { tag.width = width; el.style.width = width + 'px'; }
    if (tag.x !== x || tag.y !== y) {
      tag.x = x; tag.y = y;
      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    }
  }

  let buildModeOn = false;
  let activeTheme = 'amber';

  // Reusable element pools (never recreated per frame, zero innerHTML churn)
  function makePool(createFn) {
    const items = [];
    let used = 0;
    return {
      begin() { used = 0; },
      acquire() {
        let item = items[used];
        if (!item) {
          item = createFn();
          root.appendChild(item.el);
          items.push(item);
        }
        used++;
        return item;
      },
      end() {
        for (let i = used; i < items.length; i++) {
          const el = items[i].el;
          if (!el.classList.contains('is-off')) {
            el.classList.add('is-off');
          }
        }
      },
      dispose() {
        for (const item of items) {
          if (item.el && item.el.parentNode) item.el.parentNode.removeChild(item.el);
        }
        items.length = 0;
      },
    };
  }

  const platePool = makePool(() => {
    const el = document.createElement('div');
    el.className = 'w3d-ov-node w3d-plate is-off';

    const head = document.createElement('div');
    head.className = 'w3d-plate-head';
    const idWrap = document.createElement('span');
    idWrap.className = 'w3d-plate-id';
    const lamp = document.createElement('span');
    lamp.className = 'w3d-plate-lamp';
    const nameEl = document.createElement('span');
    nameEl.className = 'w3d-plate-name';
    const summaryEl = document.createElement('span');
    summaryEl.className = 'w3d-plate-summary';
    idWrap.append(lamp, nameEl, summaryEl);

    const metaEl = document.createElement('span');
    metaEl.className = 'w3d-plate-meta';
    head.append(idWrap, metaEl);

    const taskEl = document.createElement('div');
    taskEl.className = 'w3d-plate-task';
    const toolEl = document.createElement('div');
    toolEl.className = 'w3d-plate-tool';

    el.append(head, taskEl, toolEl);
    return { el, nameEl, summaryEl, metaEl, taskEl, toolEl, key: '', x: -9999, y: -9999 };
  });

  const names = makePool(() => {
    const el = document.createElement('div');
    el.className = 'w3d-ov-node w3d-name is-off';
    return { el };
  });

  const bubblePool = makePool(() => {
    const el = document.createElement('div');
    el.className = 'w3d-ov-node w3d-bubble is-off';
    return { el, key: '', x: -9999, y: -9999 };
  });

  const awaitPool = makePool(() => {
    const el = document.createElement('div');
    el.className = 'w3d-ov-node w3d-await is-off';
    const dot = document.createElement('span');
    dot.className = 'w3d-await-dot';
    const textEl = document.createElement('span');
    el.append(dot, textEl);
    return { el, textEl, key: '', x: -9999, y: -9999 };
  });

  const bayPool = makePool(() => {
    const el = document.createElement('div');
    el.className = 'w3d-ov-node w3d-bay is-off';
    const lamp = document.createElement('span');
    lamp.className = 'w3d-bay-lamp';
    const textEl = document.createElement('span');
    el.append(lamp, textEl);
    return { el, textEl, key: '', x: -9999, y: -9999 };
  });

  const linePool = makePool(() => {
    const el = document.createElement('div');
    el.className = 'w3d-ov-node w3d-lineplate is-off';
    const titleEl = document.createElement('span');
    const subEl = document.createElement('span');
    subEl.className = 'w3d-lineplate-sub';
    el.append(titleEl, subEl);
    return { el, titleEl, subEl, key: '', x: -9999, y: -9999 };
  });

  const nagPool = makePool(() => {
    const el = document.createElement('div');
    el.className = 'w3d-ov-node w3d-nag is-off';
    return { el, key: '', x: -9999, y: -9999 };
  });

  // Single reusable hover nameplate glance
  const hoverEl = document.createElement('div');
  hoverEl.id = 'stage-3d-hover';
  hoverEl.className = 'w3d-ov-node w3d-hover is-off';
  const hoverTitleEl = document.createElement('span');
  hoverTitleEl.className = 'w3d-hover-title';
  const hoverSubEl = document.createElement('span');
  hoverSubEl.className = 'w3d-hover-sub';
  hoverEl.append(hoverTitleEl, hoverSubEl);
  root.appendChild(hoverEl);
  let lastHoverKey = '';
  let lastHoverX = -9999;
  let lastHoverY = -9999;

  // Screen-space box placement with collision stepping
  function placeBox(placed, cx, bottomY, estW, estH, viewW, viewH) {
    const pad = 12;
    const x = clamp(Math.round(cx - estW * 0.5), pad, Math.max(pad, viewW - estW - pad));
    let y = clamp(Math.round(bottomY - estH), pad, Math.max(pad, viewH - estH - pad));

    for (let step = 0; step < 5; step++) {
      let hit = false;
      for (let i = 0; i < placed.length; i++) {
        const b = placed[i];
        if (x < b.x + b.w + 4 && b.x < x + estW + 4 && y < b.y + b.h + 4 && b.y < y + estH + 4) {
          hit = true;
          y = b.y - estH - 4;
          break;
        }
      }
      if (!hit || y < pad) break;
    }
    y = clamp(Math.round(y), pad, Math.max(pad, viewH - estH - pad));
    placed.push({ x, y, w: estW, h: estH });
    return { x, y };
  }

  function measureItem(item, fallbackW, fallbackH) {
    if (item.el.classList.contains('is-off')) item.el.classList.remove('is-off');
    const rect = typeof item.el.getBoundingClientRect === 'function' ? item.el.getBoundingClientRect() : null;
    const rw = rect && rect.width > 0 ? Math.ceil(rect.width) : 0;
    const rh = rect && rect.height > 0 ? Math.ceil(rect.height) : 0;
    const ow = item.el.offsetWidth || 0;
    const oh = item.el.offsetHeight || 0;
    const w = Math.max(rw, ow) || fallbackW;
    const h = Math.max(rh, oh) || fallbackH;
    return { w, h };
  }

  function applyPos(item, x, y) {
    if (item.el.classList.contains('is-off')) item.el.classList.remove('is-off');
    if (item.x !== x || item.y !== y) {
      item.x = x;
      item.y = y;
      item.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
  }

  function resolveHoverGlance(ov, T, notices) {
    if (!ov) return null;

    if (ov.hoverAgent) {
      const a = ov.hoverAgent;
      const wx = a.wx != null ? a.wx : (Number(a.px) || 0) / T;
      const wz = a.wz != null ? a.wz : (Number(a.py) || 0) / T;
      const notice = notices.get(a.id);
      const status = a.awaiting
        ? 'AWAITING'
        : notice ? [notice.label, notice.text].filter(Boolean).join(' · ')
        : a.working
        ? 'WORKING'
        : a.role
        ? String(a.role).toUpperCase()
        : (a.isHero ? 'OVERSEER' : 'TEAM');
      return {
        wx, wy: 1.38, wz,
        title: String(a.name || a.id || 'AGENT').toUpperCase(),
        sub: status,
      };
    }

    if (ov.hoverOutbox) {
      const o = ov.hoverOutbox;
      const wx = (Number(o.x) || 0) + (Number(o.w) || 2) * 0.5;
      const wz = (Number(o.y) || 0) + (Number(o.h) || 2) * 0.5;
      const count = o.count != null ? o.count : o.pending;
      return {
        wx, wy: 1.35, wz,
        title: String(o.label || o.name || 'OUTBOX').toUpperCase(),
        sub: count != null ? `${count} READY` : 'COLLECT',
      };
    }

    if (ov.hoverCrate) {
      const c = ov.hoverCrate;
      const wx = (Number(c.x) || 0) + 0.5;
      const wz = (Number(c.y) || 0) + 0.5;
      return {
        wx, wy: 0.62, wz,
        title: String(c.title || c.label || 'WORK CRATE').toUpperCase(),
        sub: String(c.status || c.kind || c.lineName || '').toUpperCase(),
      };
    }

    const p = ov.hoverProp || ov.hoverCap;
    if (p) {
      const parts = propGlanceParts(p);
      const wx = (Number(p.x) || 0) + (Number(p.w) || 1) * 0.5;
      const wz = (Number(p.y) || 0) + (Number(p.h) || 1) * 0.5;
      return {
        wx, wy: 1.48, wz,
        title: parts.title,
        sub: parts.sub,
      };
    }

    if (ov.hoverPlate) {
      const lp = ov.hoverPlate;
      const wx = (Number(lp.x) || 0) + (Number(lp.w) || 2) * 0.5;
      const wz = (Number(lp.y) || 0) + (Number(lp.h) || 2) * 0.5;
      return {
        wx, wy: 1.32, wz,
        title: String(lp.lineName || lp.name || lp.label || 'WORKFLOW LINE').toUpperCase(),
        sub: String(lp.budget || lp.sub || '').toUpperCase(),
      };
    }

    if (ov.hoverBelt) {
      const b = ov.hoverBelt;
      const bx = b.x != null ? b.x : (b.tx != null ? b.tx : 0);
      const by = b.y != null ? b.y : (b.ty != null ? b.ty : 0);
      return {
        wx: Number(bx) + 0.5,
        wy: 0.45,
        wz: Number(by) + 0.5,
        title: String(b.lineName || b.label || 'CONVEYOR BELT').toUpperCase(),
        sub: String(b.route || b.dir || '').toUpperCase(),
      };
    }

    return null;
  }

  // Hysteresis keeps work labels stable when the trackpad rests near a threshold.
  let showDetails = true, closeUp = false;
  function update(snapshot, projectFn, viewportW, viewportH, crewNames = true, tilePixels = 48, bays = null, operations = null) {
    if (tilePixels < 25) showDetails = false;
    else if (tilePixels > 31) showDetails = true;
    if (tilePixels < 66) closeUp = false;
    else if (tilePixels > 74) closeUp = true;
    const showBays = !!(bays?.length && !buildModeOn && viewportW >= 10 && viewportH >= 10 &&
      crewNames && snapshot?.overlays?.overlaysOn !== false);
    if (labels.hidden === showBays) labels.hidden = !showBays;
    names.begin();
    if (buildModeOn || !snapshot || !projectFn || viewportW < 10 || viewportH < 10) {
      names.end();
      platePool.begin(); platePool.end();
      bubblePool.begin(); bubblePool.end();
      awaitPool.begin(); awaitPool.end();
      bayPool.begin(); bayPool.end();
      linePool.begin(); linePool.end();
      nagPool.begin(); nagPool.end();
      if (!hoverEl.classList.contains('is-off')) hoverEl.classList.add('is-off');
      return;
    }

    const effW = root && root.clientWidth > 10 ? Math.min(viewportW, root.clientWidth) : viewportW;
    const effH = root && root.clientHeight > 10 ? Math.min(viewportH, root.clientHeight) : viewportH;
    const T = snapshot.T || (snapshot.geo && snapshot.geo.TILE) || 12;
    const ov = snapshot.overlays || {};
    const overlaysEnabled = ov.overlaysOn !== false;
    const placed = [];
    const selectedId = operations?.selectedId;
    const hoveredId = ov.hoverAgent?.id;
    const notices = new Map();
    for (const op of operations?.agents || []) {
      const notice = workNotice(op);
      if (notice) notices.set(op.id, notice);
    }
    const inViewport = (pt) => Boolean(
      pt && pt.visible &&
      pt.x >= -24 && pt.x <= effW + 24 &&
      pt.y >= -24 && pt.y <= effH + 24
    );

    platePool.begin();
    bubblePool.begin();
    awaitPool.begin();
    bayPool.begin();
    linePool.begin();
    nagPool.begin();

    // 1. Hover glance (highest placement priority — Switchyard single-line glance)
    const hoverInfo = resolveHoverGlance(ov, T, notices);
    if (hoverInfo && hoverInfo.title) {
      const pt = projectFn(hoverInfo.wx, hoverInfo.wy, hoverInfo.wz);
      if (inViewport(pt)) {
        const key = `${hoverInfo.title}|${hoverInfo.sub}`;
        if (key !== lastHoverKey) {
          lastHoverKey = key;
          hoverTitleEl.textContent = hoverInfo.title;
          if (hoverInfo.sub) {
            hoverSubEl.textContent = hoverInfo.sub;
            hoverSubEl.style.display = '';
          } else {
            hoverSubEl.textContent = '';
            hoverSubEl.style.display = 'none';
          }
        }
        if (hoverEl.classList.contains('is-off')) hoverEl.classList.remove('is-off');
        const hRect = typeof hoverEl.getBoundingClientRect === 'function' ? hoverEl.getBoundingClientRect() : null;
        const w = Math.max(hRect && hRect.width > 0 ? Math.ceil(hRect.width) : 0, hoverEl.offsetWidth || 0) || (hoverInfo.title.length * 9.5 + (hoverInfo.sub ? hoverInfo.sub.length * 8.5 + 30 : 26));
        const h = Math.max(hRect && hRect.height > 0 ? Math.ceil(hRect.height) : 0, hoverEl.offsetHeight || 0) || 24;
        const pos = placeBox(placed, pt.x, pt.y - 6, w, h, effW, effH);
        if (pos.x !== lastHoverX || pos.y !== lastHoverY) {
          lastHoverX = pos.x;
          lastHoverY = pos.y;
          hoverEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
        }
      } else if (!hoverEl.classList.contains('is-off')) {
        hoverEl.classList.add('is-off');
      }
    } else if (!hoverEl.classList.contains('is-off')) {
      hoverEl.classList.add('is-off');
    }

    const bodies = Array.isArray(snapshot.bodies) ? snapshot.bodies : [];

    // 2. Awaiting-approval badges (urgent commander attention)
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b || !b.awaiting) continue;
      const wx = b.wx != null ? b.wx : (Number(b.px) || 0) / T;
      const wz = b.wz != null ? b.wz : (Number(b.py) || 0) / T;
      const pt = projectFn(wx, b.seated ? 1.24 : 1.38, wz);
      if (!inViewport(pt)) continue;

      const label =
        typeof b.awaiting === 'object' && (b.awaiting.label || b.awaiting.text)
          ? String(b.awaiting.label || b.awaiting.text).toUpperCase()
          : `${String(b.name || 'AGENT').toUpperCase()} · AWAITING APPROVAL`;
      const item = awaitPool.acquire();
      if (item.key !== label) {
        item.key = label;
        item.textEl.textContent = label;
      }
      const { w, h } = measureItem(item, label.length * 9 + 34, 24);
      const pos = placeBox(placed, pt.x, pt.y - 6, w, h, effW, effH);
      applyPos(item, pos.x, pos.y);
    }

    // 3. Per-agent live Activity Plates (focused/full card placed before compact tags)
    if (overlaysEnabled) {
      const plateEntries = [];
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (!b || b.awaiting) continue;
        const notice = notices.get(b.id);
        const ap = b.activityPlate;
        const hasGlyph = b.workGlyph && (typeof b.workGlyph === 'string' || b.workGlyph.name);
        const hasClock = b.runClock != null && b.runClock !== '';
        if (!notice && !ap && !hasGlyph && !(b.working && hasClock)) continue;

        // HQ already surfaces every status in the team rail and lane lights.
        // Keep details at the point of attention, with one glance per person.
        if (operations && (hoveredId === b.id || selectedId !== b.id || !crewNames)) continue;
        const isFull = operations ? closeUp : Boolean(hoveredId === b.id ||
          (showDetails && ap && (ap.full || b.isHero || closeUp)));
        plateEntries.push({ b, ap, hasGlyph, hasClock, isFull, notice });
      }
      plateEntries.sort((a, c) => Number(c.isFull) - Number(a.isFull));

      for (let i = 0; i < plateEntries.length; i++) {
        const { b, ap, hasGlyph, isFull, notice } = plateEntries[i];
        const wx = b.wx != null ? b.wx : (Number(b.px) || 0) / T;
        const wz = b.wz != null ? b.wz : (Number(b.py) || 0) / T;
        const elev = b.seated ? 1.24 : 1.38;
        const pt = projectFn(wx, elev, wz);
        if (!inViewport(pt)) continue;

        const name = String(b.name || b.id || 'Agent');
        const task = notice && !notice.live ? notice.text : ap && ap.task ? String(ap.task).replace(/\s+/g, ' ').trim() : '';
        const rawToolName =
          (ap && (ap.tool || ap.name)) ||
          (hasGlyph ? (typeof b.workGlyph === 'string' ? b.workGlyph : b.workGlyph.name) : '');
        const rawToolTarget = ap && ap.target ? String(ap.target) : '';
        const toolStr = cleanToolLabel(rawToolName, rawToolTarget);
        const isLive = notice ? notice.live : Boolean((ap && ap.live) || hasGlyph || b.working);

        let clockStr = '';
        if (ap && ap.clock) {
          clockStr = String(ap.clock);
        } else if (typeof b.runClock === 'string') {
          clockStr = b.runClock;
        } else if (typeof b.runClock === 'number') {
          clockStr = formatClock(b.runClock);
        } else if (ap && ap.wallStart) {
          clockStr = formatClock((Date.now() - ap.wallStart) / 1000);
        }
        const usdStr = ap ? formatUsd(ap) : '';
        const metaStr = notice && !notice.live ? notice.label : clockStr && usdStr ? `${clockStr} · ${usdStr}` : (clockStr || usdStr);
        const summaryStr = isFull ? '' : notice && !notice.live
          ? [notice.label, notice.text].filter(Boolean).join(' · ')
          : notice ? notice.label : (!showDetails ? clockStr || 'working' :
          task || (toolStr ? `▸ ${toolStr}` : 'working'));
        const toolRow = notice && !notice.live ? '' : toolStr || notice?.text || (isLive ? 'Working…' : '');
        const suit = notice?.color || b.color || '#4ecedd';

        const key = `${name}|${isFull ? 1 : 0}|${isLive ? 1 : 0}|${metaStr}|${task}|${toolRow}|${summaryStr}|${suit}`;
        const item = platePool.acquire();
        if (item.key !== key) {
          item.key = key;
          item.el.classList.toggle('is-full', isFull);
          item.el.classList.toggle('is-live', isLive);
          item.el.style.setProperty('--w3d-suit', suit);
          item.nameEl.textContent = name;
          item.summaryEl.textContent = summaryStr;
          item.summaryEl.style.display = summaryStr ? '' : 'none';
          item.metaEl.textContent = isFull ? metaStr : '';
          item.metaEl.style.display = isFull && metaStr ? '' : 'none';
          item.taskEl.textContent = isFull ? task : '';
          item.taskEl.style.display = isFull && task ? '' : 'none';
          item.toolEl.textContent = isFull ? toolRow : '';
          item.toolEl.style.display = isFull && toolRow ? '' : 'none';
        }
        const fallbackW = isFull ? 256 : Math.min(248, name.length * 10 + summaryStr.length * 8 + 42);
        const fallbackH = isFull ? (task ? 58 : 42) : 24;
        const { w: estW, h: estH } = measureItem(item, fallbackW, fallbackH);
        const pos = placeBox(placed, pt.x, pt.y - 6, estW, estH, effW, effH);
        applyPos(item, pos.x, pos.y);
      }
    }

    // 4. Speech & Chatter Bubbles
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b) continue;
      if (operations && (!overlaysEnabled || !crewNames || (b.id !== selectedId && b.id !== hoveredId))) continue;
      const speechText =
        typeof b.bubble === 'string' ? b.bubble : (b.bubble && b.bubble.text ? b.bubble.text : '');
      const chatter = chatterText(b.chatter);
      const txt = String(speechText || chatter || '').trim();
      if (!txt) continue;

      const isChatter = !speechText && Boolean(chatter);
      const wx = b.wx != null ? b.wx : (Number(b.px) || 0) / T;
      const wz = b.wz != null ? b.wz : (Number(b.py) || 0) / T;
      const pt = projectFn(wx, b.seated ? 1.32 : 1.48, wz);
      if (!inViewport(pt)) continue;

      const item = bubblePool.acquire();
      const key = `${isChatter ? 'c' : 's'}|${txt}`;
      if (item.key !== key) {
        item.key = key;
        item.el.classList.toggle('is-chatter', isChatter);
        item.el.textContent = txt;
      }
      const { w, h } = measureItem(item, Math.min(210, txt.length * 8 + 26), 24);
      const pos = placeBox(placed, pt.x, pt.y - 8, w, h, effW, effH);
      applyPos(item, pos.x, pos.y);
    }

    // 5. Bound Bay Nameplates + Status Lamps, Line Plates, and Routing Nags
    if (overlaysEnabled) {
      const bays = Array.isArray(ov.bayLamps) ? ov.bayLamps : [];
      for (let i = 0; i < bays.length; i++) {
        const bay = bays[i];
        if (!bay) continue;
        if (operations && !bay.failed && bay.agentId !== selectedId) continue;
        const label = String(bay.agentName || bay.name || bay.label || bay.role || '').trim();
        if (!label) continue;
        const wx = (Number(bay.x) || 0) + (Number(bay.w) || 2) * 0.5;
        const wz = (Number(bay.y) || 0) + (Number(bay.h) || 2) * 0.5;
        const pt = projectFn(wx, 1.56, wz);
        if (!inViewport(pt)) continue;

        const st = bay.failed
          ? 'failed'
          : bay.running
          ? 'running'
          : String(bay.state || bay.status || 'idle').toLowerCase();
        const item = bayPool.acquire();
        const key = `${label}|${st}`;
        if (item.key !== key) {
          item.key = key;
          item.el.dataset.state = st;
          item.textEl.textContent = label;
        }
        const { w, h } = measureItem(item, label.length * 9 + 30, 22);
        const pos = placeBox(placed, pt.x, pt.y - 4, w, h, effW, effH);
        applyPos(item, pos.x, pos.y);
      }

      const lines = []
        .concat(Array.isArray(ov.linePlates) ? ov.linePlates : [])
        .concat(Array.isArray(ov.sendPlates) ? ov.sendPlates : []);
      for (let i = 0; i < lines.length; i++) {
        const lp = lines[i];
        if (!lp) continue;
        if (operations && !closeUp) continue;
        const title = String(lp.lineName || lp.name || lp.label || lp.text || '').trim().toUpperCase();
        if (!title) continue;
        const sub = String(lp.budget || lp.sub || lp.toName || '').trim().toUpperCase();
        const wx = (Number(lp.x) || 0) + (Number(lp.w) || 2) * 0.5;
        const wz = (Number(lp.y) || 0) + (Number(lp.h) || 2) * 0.5;
        const pt = projectFn(wx, 1.38, wz);
        if (!inViewport(pt)) continue;

        const item = linePool.acquire();
        const key = `${title}|${sub}`;
        if (item.key !== key) {
          item.key = key;
          item.titleEl.textContent = title;
          item.subEl.textContent = sub;
          item.subEl.style.display = sub ? '' : 'none';
        }
        const { w, h } = measureItem(item, title.length * 9 + (sub ? sub.length * 8 + 20 : 22), 22);
        const pos = placeBox(placed, pt.x, pt.y - 4, w, h, effW, effH);
        applyPos(item, pos.x, pos.y);
      }

      const nags = Array.isArray(ov.routingNags) ? ov.routingNags : [];
      for (let i = 0; i < nags.length; i++) {
        const ng = nags[i];
        if (!ng) continue;
        const txt = String(ng.label || ng.text || ng.code || '').trim().toUpperCase();
        if (!txt) continue;
        const isErr = ng.warn === false || ng.severity === 'error';
        const wx = (Number(ng.x) || 0) + (Number(ng.w) || 1) * 0.5;
        const wz = (Number(ng.y) || 0) + (Number(ng.h) || 1) * 0.5;
        const pt = projectFn(wx, 1.48, wz);
        if (!inViewport(pt)) continue;

        const item = nagPool.acquire();
        const key = `${isErr ? 'e' : 'w'}|${txt}`;
        if (item.key !== key) {
          item.key = key;
          item.el.classList.toggle('is-err', isErr);
          item.el.textContent = `▲ ${txt}`;
        }
        const { w, h } = measureItem(item, txt.length * 9 + 28, 22);
        const pos = placeBox(placed, pt.x, pt.y - 4, w, h, effW, effH);
        applyPos(item, pos.x, pos.y);
      }
    }

    // Idle names have the lowest crew priority. Omit a label instead of
    // displacing activity, speech, or a nearby crew member's name.
    if (crewNames && overlaysEnabled) {
      for (const b of bodies) {
        if (!b || notices.has(b.id) || b.awaiting || b.working || b.workGlyph || b.activityPlate ||
            b.bubble || chatterText(b.chatter) || b.id === ov.hoverAgent?.id) continue;
        const pt = projectFn(b.px / T, b.seated ? 1.18 : 1.36, b.py / T);
        if (!pt?.visible || pt.y < 94 || pt.y > effH || pt.x < 18 || pt.x > effW - 18) continue;
        if (operations && b.id !== selectedId && !closeUp) continue;
        const label = String(b.name || b.id);
        const w = Math.min(130, 20 + label.length * 8);
        const x = Math.round(clamp(pt.x - w / 2, 4, effW - w - 4));
        const y = Math.round(pt.y - 28);
        if (placed.some(r => x < r.x + r.w + 4 && x + w + 4 > r.x && y < r.y + r.h + 4 && y + 26 > r.y)) continue;
        placed.push({ x, y, w, h: 22 });
        const tag = names.acquire();
        if (tag.text !== label || tag.color !== b.color) {
          tag.text = tag.el.textContent = label;
          tag.color = b.color;
          tag.el.style.width = w + 'px';
          tag.el.style.setProperty('--crew-color', b.color || '#74dcff');
        }
        applyPos(tag, x, y);
      }
    }
    if (showBays) {
      // Leave a clear click target for crew even if their label was omitted.
      for (const b of bodies) {
        if (!b) continue;
        const point = projectFn(b.px / T, .6, b.py / T);
        if (point?.visible) placed.push({ x: point.x - 8, y: point.y - 12, w: 16, h: 24 });
      }
      for (const bay of bays) stationTag(bay, selectedId, projectFn, effW, effH, placed);
    }
    names.end();
    platePool.end();
    bubblePool.end();
    awaitPool.end();
    bayPool.end();
    linePool.end();
    nagPool.end();
  }

  function setBuildMode(on) {
    buildModeOn = !!on;
    if (buildModeOn) labels.hidden = true;
    root.classList.toggle('is-hidden', buildModeOn);
  }

  function setTheme(theme) {
    activeTheme = String(theme || 'amber');
    root.dataset.theme = activeTheme;
  }

  function dispose() {
    labels.remove();
    controls.clear();
    names.dispose();
    platePool.dispose();
    bubblePool.dispose();
    awaitPool.dispose();
    bayPool.dispose();
    linePool.dispose();
    nagPool.dispose();
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  return {
    el: root,
    update,
    setBuildMode,
    setTheme,
    dispose,
  };
}

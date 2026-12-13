/* One keyboard destination for live requests, sessions, crew and camera controls.
   Read the existing projections. Opening a request always goes through NeedsYou. */
'use strict';
document.addEventListener('DOMContentLoaded', () => {
  const byId = id => document.getElementById(id);
  const rail = byId('wr-top');
  if (!rail) return;
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  const launch = document.createElement('button');
  launch.type = 'button';
  launch.id = 'mc-launch';
  launch.setAttribute('aria-haspopup', 'dialog');
  launch.innerHTML = '<span class="mc-signal"></span> Missions <span class="mc-count"></span><kbd></kbd>';
  launch.querySelector('kbd').textContent = shortcut;
  launch.title = 'Mission Control · Find a session or run a command (' + shortcut + ')';
  rail.before(launch);

  const dialog = document.createElement('dialog');
  dialog.className = 'mc-dialog';
  dialog.setAttribute('aria-label', 'Mission Control');
  dialog.innerHTML = `<div class="mc-panel">
    <div class="mc-heading"><div><div class="mc-kicker">SWITCHYARD</div><h2>Mission Control</h2></div>
      <button class="mc-close" type="button" aria-label="Close Mission Control">×</button></div>
    <input type="search" autofocus class="mc-find" placeholder="Search sessions, crew and commands…" aria-label="Search sessions, crew and commands" aria-controls="mc-results" role="combobox" aria-expanded="true" autocomplete="off">
    <div id="mc-results" role="listbox" aria-label="Missions and commands"></div>
    <div class="mc-footer"><span class="mc-summary"></span><span>↑ ↓ Navigate　↵ Open</span></div>
  </div>`;
  document.body.append(dialog);
  const input = dialog.querySelector('input');
  const list = byId('mc-results');
  let rows = [], index = 0, signature = '';
  const visible = () => !!launch.getClientRects().length;
  function refresh() {
    if (!visible() && !dialog.open) return;
    const asks = NeedsYou.items(), busy = Channels.busyIds();
    const count = launch.querySelector('.mc-count');
    const value = String(asks.length || busy.length || '');
    if (count.textContent !== value) count.textContent = value;
    launch.classList.toggle('mc-alert', !!asks.length);
    launch.classList.toggle('mc-running', !!busy.length);
    if (!dialog.open) return;
    const streams = Workstreams.list();
    const work = WorkView.project({ streams, channels: Object.fromEntries(busy.map(id => [id, Channels.peek(id)])) });
    const statuses = new Map(work.items.map(s => [s.streamId, s.status]));
    const seen = new Set(asks.map(a => a.wsId));
    const options = [];
    const add = (group, key, title, sub, run) => options.push({ group, key, title, sub, run });
    for (const a of asks) add('Needs you', a.key, a.what, [a.who, a.where].filter(Boolean).join(' · '), () => NeedsYou.openKey(a.key));
    function session(s, group) {
      const info = [App.agentName(s.agentId), statuses.get(s.id)].filter(Boolean).join(' · ');
      add(group, 'session:' + s.id, App.sessionDisplayName(s), info, () => App.openWorkstream(s.id));
      seen.add(s.id);
    }
    for (const s of streams) if (!seen.has(s.id) && busy.includes(s.id)) session(s, 'In progress');
    const ws = Workstreams.active();
    if (ws && ws.conversationMode !== 'group') {
      add('Commands', 'route', 'Choose a harness', HarnessPicker.label(ws) || 'Switchyard', () => HarnessPicker.open());
      if (HarnessPicker.forStream(ws)) add('Commands', 'model', 'Choose a model', HarnessPicker.modelForStream(ws) || 'CLI default', HarnessPicker.openModel);
      add('Commands', 'desk', 'Inspect agent desk', App.agentName(ws.agentId), () => DeskScreen.open(ws.agentId));
    }
    add('Commands', 'compose', 'Write a message', 'CHAT', () => byId('chat-input').focus());
    for (const s of streams) if (!seen.has(s.id)) session(s, 'Sessions');
    for (const a of App.agents()) add('Crew', 'crew:' + a.id, a.name, 'Open conversation', () => App.selectAgent(a.id));
    for (const cam of document.querySelectorAll('#stage-3d-bar button, #stage-wrap .cam-cine')) {
      if (!cam.disabled && cam.getClientRects().length) add('Camera', 'cam:' + cam.title, cam.title || cam.textContent, '3D view', () => cam.click());
    }
    const words = input.value.trim().toLowerCase().split(/\s+/);
    const filtered = options.filter(r => words.every(q => [r.group, r.title, r.sub].join(' ').toLowerCase().includes(q)));
    dialog.querySelector('.mc-summary').textContent = 'Needs you · ' + asks.length + '   /   Active · ' + busy.length;
    const next = JSON.stringify(filtered);
    if (signature === next) return;
    signature = next;
    const key = rows[index]?.key;
    rows = filtered;
    index = Math.max(0, rows.findIndex(r => r.key === key));
    list.replaceChildren();
    let group;
    rows.forEach((r, i) => {
      if (r.group !== group) {
        group = r.group;
        const label = document.createElement('div');
        label.className = 'mc-kicker';
        label.textContent = group;
        list.append(label);
      }
      const row = document.createElement('div');
      row.id = 'mc-item-' + i;
      row.setAttribute('role','option');
      row.className = 'mc-item';
      const title = document.createElement('strong'), sub = document.createElement('small');
      title.textContent = r.title;
      sub.textContent = r.sub;
      row.append(title,sub);
      row.addEventListener('click', () => activate(i));
      list.append(row);
    });
    if (!rows.length) list.textContent = 'No matches. Try a crew name or “camera”.';
    highlight();
  }
  function highlight() {
    const current = list.querySelector('[aria-selected=true]');
    if (current) current.setAttribute('aria-selected','false');
    const row = byId('mc-item-' + index);
    if (!row) return input.removeAttribute('aria-activedescendant');
    row.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',row.id);
    row.scrollIntoView({ block: 'nearest' });
  }
  function activate(i) {
    if (!rows[i]) return;
    dialog.close();
    rows[i].run();
  }
  launch.addEventListener('click', () => {
    input.value = '';
    rows = [];
    signature = '';
    dialog.showModal();
    refresh();
    input.focus();
  });
  input.addEventListener('input', () => { index = 0; rows = []; signature = ''; refresh(); });
  dialog.querySelector('.mc-close').onclick = () => dialog.close();
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.target !== input || e.isComposing || !rows.length) return;
    if (e.key === 'Enter') { e.preventDefault(); activate(index); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      index = (index + rows.length + (e.key === 'ArrowDown' ? 1 : -1)) % rows.length;
      highlight();
    }
  });
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k' ||
        !visible() || document.querySelector('dialog[open]') || e.target.closest?.('.xterm, [role="dialog"]')) return;
    e.preventDefault();
    launch.click();
  });
  setInterval(() => { if (!document.hidden) refresh(); }, 1500);
});

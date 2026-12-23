/* A saved direct-chat route is a preference, never an execution grant.
   Browser-only defaults remain local until an operator selects a route. */
'use strict';
const HarnessPicker = (() => {
  const names = new Map([['claude-code','Claude Code'], ['codex','Codex'], ['pi','Pi'], ['antigravity','Antigravity'], ['omp','Oh My Pi']]);
  const cache = new Map();
  let externalOnly = false;
  let runtimeEntries = null;
  const queried = new Set();
  const synced = new Set(), revisions = new Map(), setupRoutes = new Map(), syncing = new Map();
  async function runtimeRequest(path = '', body) {
    const request = () => Harness.apiFetch('/api/runtimes' + path, { cache:'no-store',
      ...(body ? { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) } : {}) });
    let r;
    try { r = await request(); }
    catch (error) {
      // An interrupted discovery GET during setup can leave an empty picker.
      // Retry once. Never replay a write, a review or a rejected HTTP response.
      if (path || body || error?.name !== 'TypeError') throw error;
      r = await request();
    }
    if (r.status === 404) return null; // Previous controller during a rolling update.
    const data = await r.json();
    if (!r.ok) throw Error(data.error || 'Cannot read runtime settings.');
    if (!path && Array.isArray(data.runtimes)) {
      runtimeEntries = data.runtimes.filter(row => row.kind === 'cli');
      externalOnly = data.mode === 'external-only';
      for (const row of runtimeEntries) names.set(row.id, row.label);
    }
    return data;
  }
  async function catalog() {
    const res = await Harness.apiFetch('/api/harnesses', { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Station unavailable');
    for (const row of data.harnesses) names.set(row.id, row.label);
    return data.harnesses;
  }
  const key = a => 'switchyard.harness.' + (a.createdAt || 'legacy') + '.' + a.id;
  function read(k) {
    if (cache.has(k)) return cache.get(k);
    try { return localStorage.getItem(k) || ''; } catch { return ''; }
  }
  function save(k, id) {
    cache.set(k, id);
    try { if (id) localStorage.setItem(k, id); else localStorage.removeItem(k); } catch { /* session memory */ }
  }
  const selected = agent => agent ? read(key(agent)) : '';
  const modelKey = (agent, id) => key(agent) + '.model.' + id;
  const savedModel = (agent, id) => agent && id ? read(modelKey(agent, id)) : '';
  function local(agent, id, model) {
    save(key(agent), id);
    if (id && model !== undefined) save(modelKey(agent, id), model);
  }
  function sync(agent) {
    const id = key(agent);
    if (!syncing.has(id)) syncing.set(id, fetchAssignment(agent).finally(() => syncing.delete(id)));
    return syncing.get(id);
  }
  async function fetchAssignment(agent) {
    const before = revisions.get(agent.id);
    const data = await runtimeRequest();
    if (!data || before !== revisions.get(agent.id)) return;
    const row = data.assignments.find(x => x.agentId === agent.id);
    const setup = setupRoutes.get(key(agent));
    if (!row || row.createdAt !== (agent.createdAt || 0)) {
      if (row) revisions.set(agent.id, row.revision);
      else revisions.delete(agent.id);
      if (setup && data.agentIds?.includes(agent.id)) {
        await persist(agent, setup.id, setup.model);
        return { ...setup, runtime:setup.id || 'switchyard', createdAt:agent.createdAt || 0,
          revision:revisions.get(agent.id) };
      }
      return;
    }
    setupRoutes.delete(key(agent));
    revisions.set(agent.id, row.revision);
    local(agent, row.runtime === 'switchyard' ? '' : row.runtime, row.model);
    return row;
  }
  async function persist(agent, id, model) {
    const row = await runtimeRequest('/assign', { agentId:agent.id, createdAt:agent.createdAt || 0,
      runtime:id || 'switchyard', model:model || '', revision:revisions.get(agent.id) || '' });
    if (row) {
      revisions.set(agent.id, row.revision);
      setupRoutes.delete(key(agent));
    }
    local(agent, id, model);
  }
  function remember(agent, id, model) {
    local(agent, id, model);
    // Setup can precede the first roster push. Preserve the local selection.
    if (typeof Harness !== 'undefined' && Harness.apiFetch) {
      setupRoutes.set(key(agent), { id, model:model || '' });
      sync(agent).catch(() => {}); // Retry after the roster exists, before the next send.
    }
  }
  async function verify(agentId, id, model) {
    const a = agentFor({ agentId });
    if (!a) return;
    const row = await sync(a);
    if (!row || row.createdAt !== (a.createdAt || 0)) return;
    if (row.runtime !== (id || 'switchyard') || row.model !== (model || '')) {
      refresh();
      throw Error('Your runtime changed in another window. Check the selected model and resend.');
    }
    return row.revision;
  }
  function agentFor(ws) {
    if (!ws || ws.conversationMode === 'group' || typeof App === 'undefined') return null;
    const id = ws.agentId || 'agent';
    return App.agents().find(a => a.id === id);
  }
  const forStream = ws => selected(agentFor(ws));
  function modelForStream(ws) {
    const agent = agentFor(ws);
    return savedModel(agent, selected(agent));
  }
  function needsProfile(ws) {
    const agent = agentFor(ws);
    return !!selected(agent) && agent.executionProfile !== 'this-computer';
  }
  const current = () => forStream(Workstreams.active());
  const nameOf = id => names.get(id) || id;
  const label = ws => { const id = forStream(ws); return id ? nameOf(id) + ' · CLI' : ''; };

  let picker, trigger, modelButton, enable, revision = 0;
  function node(tag, cls, text) {
    const n = document.createElement(tag);
    n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(cls, text, fn) {
    const b = node('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function refresh() {
    reflect(Workstreams.active());
    Chat.refreshIdBar?.();
    if (typeof KeyCTA !== 'undefined') KeyCTA.refresh();
  }
  function dialog(kicker, titleText) {
    if (!picker) {
      picker = node('dialog', 'mc-dialog mc-harness');
      picker.setAttribute('aria-labelledby', 'mc-harness-title');
      document.body.append(picker);
      picker.addEventListener('keydown', e => e.stopPropagation());
      picker.addEventListener('click', e => { if (e.target === picker) picker.close(); });
    }
    const panel = node('div', 'mc-panel');
    const head = node('div','mc-heading');
    const heading = node('div','');
    const title = node('h2','',titleText);
    title.id = 'mc-harness-title';
    heading.append(node('div','mc-kicker',kicker), title);
    const close = button('mc-close','×',() => picker.close());
    close.setAttribute('aria-label','Cancel selection');
    head.append(heading,close);
    panel.append(head);
    picker.replaceChildren(panel);
    if (!picker.open) picker.showModal();
    picker.scrollTop = 0;
    return panel;
  }
  async function commit(agent, id, model, wake) {
    if (wake) { picker.close(); return wake(id, model); }
    const active = agentFor(Workstreams.active());
    if (!active || key(active) !== key(agent)) return;
    const epoch = ++revision;
    try { await persist(agent, id, model); }
    catch (e) {
      if (picker.open && epoch === revision) {
        picker.querySelector('.mc-note').textContent = e.message;
        picker.querySelectorAll('.mc-option').forEach(b => { b.disabled = true; });
      }
      return;
    }
    if (epoch === revision) picker.close();
    refresh();
  }
  async function reviews(id) {
    const epoch = ++revision;
    const panel = dialog('Scheduled work', id ? 'Review draft' : 'Runtime approvals');
    const status = node('p', 'mc-note', 'Checking the controller…');
    panel.append(status);
    const back = button('mc-link', id ? '‹ Approvals' : '‹ Harnesses', () => id ? reviews() : open());
    panel.append(back);
    try {
      const data = await runtimeRequest(id ? '/review?id=' + encodeURIComponent(id) : '');
      if (!picker.open || epoch !== revision) return;
      if (!data) throw Error('Update the controller to view scheduled runtime approvals.');
      if (id) {
        status.textContent = data.name + ' · ' + nameOf(data.runtime) + ' · ' + data.model + ' · ' + data.state;
        const pre = node('pre', 'mc-note', data.text || 'No draft retained.');
        pre.style.whiteSpace = 'pre-wrap';
        pre.style.overflowWrap = 'anywhere';
        panel.append(pre);
        if (data.state === 'pending') {
          panel.append(node('p','mc-note','Keeping saves this draft for review only. Nothing is run or published.'));
          const foot = node('div','mc-footer');
          for (const decision of ['discard','keep']) foot.append(button('mc-link', decision === 'keep' ? 'Keep draft' : 'Discard', async () => {
            try {
              await runtimeRequest('/review', { id, decision });
              if (epoch === revision && picker.open) reviews();
            } catch (e) { status.textContent = e.message; }
          }));
          panel.append(foot);
        }
        return;
      }
      const worker = data.worker;
      status.textContent = worker.mode === 'off' ? 'Isolated workers are off. Routine permissions are separate from chat.'
        : 'Worker mode · ' + worker.mode + (worker.connected ? ' · Connected' : ' · Unavailable') +
          (worker.migrationReady ? ' · All model routines verified' : ' · Migration incomplete');
      const list = node('div','mc-options');
      for (const item of worker.reviews) list.append(button('mc-option',
        item.name + ' · ' + item.state + ' · ' + new Date(item.at).toLocaleString(), () => reviews(item.runId)));
      for (const r of worker.routines) {
        const row = node('details','mc-note');
        row.append(node('summary','',r.name + ' · ' + nameOf(r.runtime) + (r.reason ? ' · ' + r.reason : '')),
          node('p','',r.model ? r.model + ' · ' + r.maxStarts + ' starts per day · Expires ' + new Date(r.expiresAt).toLocaleString()
            : r.eligible ? 'Eligible for operator review' : 'Managed routine'));
        if (r.eligible) {
          const code = node('code','',r.jobId + ' · ' + r.fingerprint);
          code.style.overflowWrap = 'anywhere';
          row.append(code);
        }
        list.append(row);
      }
      panel.append(list);
    } catch (e) { status.textContent = e.message; }
  }
  function openModel() {
    const ws = Workstreams.active();
    return chooseModel(agentFor(ws), forStream(ws));
  }
  async function chooseModel(agent, id, wake) {
    if (!id || (!agent && !wake)) return;
    const epoch = ++revision;
    const active = savedModel(agent, id);
    const panel = dialog((agent?.name || 'Workspace setup') + '  /  ' + nameOf(id), 'Choose a model');
    const find = node('input', 'mc-find');
    find.type = 'search';
    find.maxLength = 160;
    find.spellcheck = false;
    find.autocomplete = 'off';
    find.placeholder = 'Search models';
    find.setAttribute('aria-label', 'Search models or enter a model ID');
    const options = node('div', 'mc-options mc-models');
    const note = node('p', 'mc-note', 'Checking the local model list…');
    note.setAttribute('role', 'status');
    const foot = node('div', 'mc-footer');
    foot.append(button('mc-link', '‹ Harnesses', () => open(wake)),
      button('mc-link', 'Refresh models', () => chooseModel(agent, id, wake)));
    panel.append(find, options, note, foot);
    find.focus();
    let data = null;
    function draw() {
      const query = find.value.trim();
      const text = query.toLowerCase();
      const list = data?.models || [];
      const matches = list.filter(m => m.toLowerCase().includes(text));
      const exact = matches.indexOf(query || active);
      if (exact > 0) matches.unshift(...matches.splice(exact, 1));
      options.replaceChildren();
      function row(model, label, detail) {
        const b = button('mc-option', '', () => {
          if (epoch === revision && picker.open) commit(agent, id, model, wake);
        });
        b.dataset.harnessModel = model;
        b.setAttribute('aria-pressed', String(active === model));
        b.append(node('strong', 'mc-option-copy', label), node('small', 'mc-state', active === model ? 'Selected' : detail));
        options.append(b);
      }
      if (!query) {
        row('', 'CLI default', 'No override');
        if (active && !list.includes(active) && data?.manual) row(active, active, 'Saved');
      }
      for (const model of matches.slice(0, 100)) row(model, model, 'Use');
      if (data?.manual && query && !list.includes(query) && /^[A-Za-z0-9][A-Za-z0-9._:/@+\[\]-]{0,159}$/.test(query) &&
          !query.includes('..') && !query.includes('//')) row(query, query, 'Use exact ID');
      if (matches.length > 100) options.append(node('p', 'mc-note', 'Showing 100 of ' + matches.length + ' models. Type more to narrow the list.'));
      if (data && !options.childElementCount) options.append(node('p', 'mc-note', 'No matching model ID.'));
      options.scrollTop = 0;
    }
    find.addEventListener('input', draw);
    find.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && find.value.trim()) { e.preventDefault(); options.querySelector('button')?.click(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); options.querySelector('button')?.focus(); }
    });
    options.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (e.key === 'ArrowDown') e.target.nextElementSibling?.focus();
        else (e.target.previousElementSibling || find).focus();
      }
    });
    draw();
    try {
      // A transient interruption can also occur after the harness list loads.
      // Retry only the catalog GET while this exact picker is still open.
      const readModels = () => Harness.apiFetch('/api/harnesses/models?id=' + encodeURIComponent(id), { cache: 'no-store' });
      let res;
      try { res = await readModels(); }
      catch (error) {
        if (epoch !== revision || !picker.open) return;
        if (error?.name !== 'TypeError') throw error;
        res = await readModels();
      }
      if (res.status === 404) throw new Error('Check the CLI installation and restart the sidecar to load model selection.');
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Model discovery failed.');
      if (epoch !== revision || !picker.open) return;
      data = result;
      find.hidden = data.source === 'fixed';
      if (data.manual) find.placeholder = 'Search or enter an exact model ID';
      note.textContent = ({
        aliases: 'Choose a Claude Code alias or enter a full model ID. Your account determines access.',
        cache: 'From the local Codex catalog. You can also enter an exact model ID.',
        suggestions: 'No local Codex catalog yet. These are suggestions. Check account access or enter an exact ID.',
        cli: 'Reported by the CLI on this host. You can also enter an exact model ID.',
        registry: 'Models configured for this adapter on the station.',
        fixed: 'This adapter manages its own model. Add a models list to its registry entry to enable selection.',
        unavailable: 'No catalog available. Enter a model ID or keep the CLI default.'
      })[data.source];
      draw();
    } catch (e) {
      if (epoch === revision) { find.hidden = true; note.textContent = e.message; }
    }
  }
  async function open(wake) {
    const setup = typeof wake === 'function';
    const agent = setup ? null : agentFor(Workstreams.active());
    if (!setup && !agent) return;
    let active = selected(agent);
    const epoch = ++revision;
    const panel = dialog(setup ? 'WORKSPACE SETUP' : agent.name + '  /  CHAT', setup ? 'Use a local harness' : 'Choose a harness');
    panel.append(node('p','mc-note','Choose who runs direct messages. Each CLI uses its own sign-in, tools and billing on the station host. Launches share recent text and require approval. Switchyard’s room permissions and spend caps cannot govern CLI tools.'));
    const list = node('div','mc-options');
    const status = node('p','mc-note','Checking the station host…');
    status.setAttribute('role','status');
    const foot = node('div','mc-footer');
    foot.append(button('mc-link','Check again',() => open(wake)),node('span','','Installed does not verify sign-in.'));
    if (!setup) foot.append(button('mc-link','Routine approvals',() => reviews()));
    panel.append(list, status, foot);
    function option(id, title, subtitle, enabled, modelSelection) {
      const b = button('mc-option','',() => {
        if (epoch !== revision) return;
        if (modelSelection) return chooseModel(agent, id, wake);
        commit(agent, id, '', wake);
      });
      b.dataset.harness = id || 'switchyard';
      b.disabled = !enabled;
      b.setAttribute('aria-pressed', String(!setup && active === id));
      const detail = node('span','mc-option-copy');
      detail.append(node('strong','',title),node('small','',subtitle));
      b.append(node('span','mc-monogram',id ? '>_' : '✦'), detail, node('span','mc-state',!enabled ? (id ? 'Not found' : 'Disabled') : !setup && active === id ? 'Selected' : id ? 'Installed' : 'Built in'));
      list.append(b);
    }
    try {
      if (!setup) {
        await sync(agent);
        if (epoch !== revision || !picker.open) return;
        active = selected(agent);
        option('', 'Switchyard', 'Managed models, tools and approvals', !externalOnly);
      } else {
        // Setup has no saved agent yet. Fetch the same passive sign-in hints.
        await runtimeRequest();
      }
      const entries = runtimeEntries || await catalog();
      if (epoch !== revision || !picker.open) return;
      for (const row of entries) {
        const model = savedModel(agent, row.id);
        const label = row.modelSelection ? (model || 'Choose a model') + '  ›' : 'Local CLI  ·  ' + row.id;
        const hint = row.signIn?.status === 'unverified' ? 'Local file found, sign-in unverified'
          : row.signIn?.status === 'unknown' ? 'Sign-in unknown' : '';
        option(row.id, row.label, hint ? label + '  ·  ' + hint : label, row.installed, row.modelSelection);
      }
      status.textContent = 'Applies to direct text chats on your devices. Group chats use Switchyard. Scheduled work requires separate approval.';
      if (externalOnly) status.textContent = 'External-only mode supports direct CLI chat and verified worker schedules. Groups, delegation, Night Shift, loops and auxiliary model jobs are disabled.';
      if (setup) status.textContent = 'Choose an installed CLI to use its own sign-in. Enable This Computer for the agent before the first local run.';
      if (active && !entries.some(r => r.id === active && r.installed)) {
        status.textContent = nameOf(active) + ' is unavailable. Choose another harness to continue.';
      } else if (!entries.some(r => r.modelSelection)) {
        status.textContent = 'This station runs an older sidecar. Restart it and reload Switchyard to choose a model. Until then each CLI uses its default.';
      }
    } catch (e) {
      if (epoch === revision) status.textContent = 'Harness discovery failed. ' + e.message;
    }
  }
  function reflect(ws) {
    const row = document.getElementById('chat-inputrow');
    if (!row || typeof App === 'undefined') return;
    if (!trigger) {
      trigger = button('mc-routing','',() => open());
      trigger.id = 'harness-picker';
      trigger.setAttribute('aria-haspopup','dialog');
      modelButton = button('mc-model', '', openModel);
      modelButton.id = 'harness-model-picker';
      modelButton.setAttribute('aria-haspopup', 'dialog');
      enable = button('mc-enable','Enable This Computer', async () => {
        const a = agentFor(Workstreams.active());
        if (!a || !selected(a)) return;
        enable.disabled = true;
        try {
          if (!await App.setExecutionProfile(a.id,'this-computer')) {
            WorkspaceUI.notify('This Computer was not enabled. The local harness is still paused.');
          }
        } finally { enable.disabled = false; refresh(); }
      });
      enable.title = 'Request the This Computer execution profile for this agent. Full Access stays unchanged.';
      const wrap = node('div','mc-route');
      wrap.append(trigger,modelButton,enable);
      row.prepend(wrap);
    }
    const agent = agentFor(ws);
    if (agent && !synced.has(key(agent))) {
      synced.add(key(agent));
      sync(agent).then(row => { if (row) refresh(); }).catch(() => {});
    }
    const id = selected(agent);
    if (id && !names.has(id) && !queried.has(id)) {
      queried.add(id);
      catalog().then(refresh).catch(() => {}); // The id remains readable when the host is offline.
    }
    const needsEnable = needsProfile(ws);
    trigger.parentElement.hidden = !agent;
    enable.hidden = !needsEnable;
    modelButton.hidden = !id;
    const model = savedModel(agent, id) || 'CLI default';
    modelButton.textContent = (model === 'CLI default' ? 'Model · ' : '') + model + '  ⌄';
    modelButton.title = 'Choose a model for ' + nameOf(id) + ', currently ' + model;
    modelButton.setAttribute('aria-label', modelButton.title);
    trigger.textContent = (id ? nameOf(id) : externalOnly ? 'Choose a CLI' : 'Harness  ·  Switchyard') + '  ⌄';
    trigger.title = 'Choose the harness for ' + (agent?.name || 'this agent');
    trigger.setAttribute('aria-label',trigger.title + ', currently ' + (id ? nameOf(id) : externalOnly ? 'unassigned' : 'Switchyard'));
    row.classList.toggle('mc-external',!!id);
  }
  function setup(wake) {
    const intro = document.getElementById('ov-provider-intro');
    if (!intro || document.getElementById('setup-harness')) return;
    const b = button('mc-local-start','Choose a local harness  →',() => open(wake));
    b.title = 'Run Claude Code, Codex, Pi, Antigravity, Oh My Pi or your own CLI on this host';
    b.id = 'setup-harness';
    intro.append(b);
  }
  return { catalog, nameOf, open, openModel, modelForStream, reflect, selected, savedModel, remember, current, forStream, label, setup, needsProfile, verify, reviews };
})();

/* Operations room. A single snapshot feeds the inspector, roster, timeline and WebGL scene.
 * All status changes come from the host. UI commands delegate to the existing approval surfaces. */
'use strict';
(() => {
  const $=s=>document.querySelector(s), game=$('#screen-game');
  if (!game) return;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=t=>t?new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'Unknown';
  const time=t=>t?new Date(t).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'—';
  const fmt=n=>Number.isFinite(n)?n.toLocaleString('en-US'):'—';
  const short=n=>Number.isFinite(n)?new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:2}).format(n):'—';
  const usd=v=>Number.isFinite(v)?v.toLocaleString('en-US',{style:'currency',currency:'USD'}):'—';
  const lanes={dropship:'Dropshipping',pod:'Print on demand',affiliate:'Affiliate',arbitrage:'Arbitrage',marketing:'Marketing'};
  const names={research:'Research',negotiation:'Negotiation',finance:'Financial modeling',automation:'Automation',marketing:'Marketing',floor:'Workshop expansion',equipment:'Precision equipment',lights:'Runway lights',uniform:'Team trim'};
  const paths={
    operations:'M4 5h16v14H4z M4 10h16M10 10v9',missions:'M4 5h16v14H4z M8 12l3 3 5-6',finance:'M4 4v16h16 M8 15v-4m5 4V6m5 9V9',
    team:'M15 20v-2a6 5 0 0 0-12 0v2M9 11a4 4 0 1 0 0-8 4 4 0 1 0 0 8M16 4a4 4 0 0 1 0 7m2 3q4 1 3 6',
    gear:'M3 7h5m5 0h8M3 17h10m5 0h3M8 4h5v6H8zM13 14h5v6h-5z',chat:'M4 4h16v13H9l-5 4zM8 9h8m-8 4h5',
    activity:'M2 12h5l3-8 4 16 3-8h5',stop:'M5 5h14v14H5z',next:'M9 6l6 6-6 6',review:'M5 4h14v16H5zM9 9h6m-6 5h4',
    back:'M15 6l-6 6 6 6',clock:'M12 8v4l3 2M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18',add:'M5 12h14M12 5v14',
    arrow:'M4 12h16m-6-6 6 6-6 6',power:'M12 3v8M7 6a9 9 0 1 0 10 0',
    collapse:'M6 9l6 6 6-6',expand:'M6 15l6-6 6 6',close:'M6 6l12 12M18 6L6 18',rail:'M3 4h18v16H3zM10 4v16',
    check:'M5 12l5 5 9-10',warning:'M12 3L2 20h20L12 3zM12 9v4m0 3v.5'
  };
  const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
  const button=(label,act,id='',cls='',disabled=false)=>`<button type="button" class="${cls}" data-hq="${act}" data-id="${esc(id)}" ${disabled?'disabled':''}>${label}</button>`;
  const tag=(text,style='')=>`<span class="hq-tag ${esc(style)}">${esc(text)}</span>`;
  const nil=s=>`<p class="hq-empty">${esc(s)}</p>`;
  const kv=(k,v)=>`<div class="hq-kv"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`;
  const meter=(v,max)=>`<progress value="${Number(v)||0}" max="${Number(max)||1}" aria-label="${esc(fmt(v)+' of '+fmt(max))}"></progress>`;
  const chrome=`<header id="hq-top" class="hq">
    <img class="hq-brand" src="assets/brand/switchyard-wordmark.svg" alt="Switchyard">
    <nav>${['Operations','Missions','Finance','Team'].map(name=>button(icon(name.toLowerCase())+name,'page',name)).join('')}</nav>
    <div id="hq-connection" role="status">Connecting</div>
    ${button(icon('gear')+'<span>Settings</span>','term','settings','hq-settings')}
    ${button(icon('stop')+'<span>Stop</span>','stop','','hq-stop')}
  </header>
  <div id="hq-strip" class="hq"></div>
  <aside class="hq" id="hq-team" aria-label="Agent roster"></aside>
  <aside class="hq" id="hq-inspector" hidden tabindex="-1" aria-label="Inspector"></aside>
  <section class="hq" id="hq-log" aria-label="Activity timeline"></section>
  <section class="hq" id="hq-page" hidden></section>
  <div id="hq-notice" class="hq" role="status" hidden></div>`;
  game.insertAdjacentHTML('beforeend',chrome);
  $('#logo-anchor').insertAdjacentHTML('afterend',button(icon('back')+' Operations','return','','hq-back'));
  document.body.insertAdjacentHTML('beforeend','<dialog id="hq-modal" class="hq"></dialog>');
  const dlg=$('#hq-modal');
  let ops=null, business=null, runtime=null, selectedId='', lane='', focused='', page='Operations', tab='All', stale=false;
  let team=[], current=null, timer, due, pending=false, again=false, lastBiz=0, toastTimer, entered=false, generation=0;
  let panel=null, panelOpener, expanded=false, logOpen=false;
  const data=()=>({agents:team.map(({id,name,lane,status,action,reason})=>({id,name,lane,status:stale||!ops?'unknown':status,action,reason})),selectedId,cosmetics:business?.cosmetics||[]});
  window.SwitchyardHQ={
    current:()=>current,
    refresh:()=>refresh(true),
    floorHidden:()=>page!=='Operations' && document.body.classList.contains('hq-on'),
  };
  function notice(message){
    const box=$('#hq-notice');
    box.textContent=message;box.hidden=false;clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>box.hidden=true,4600);
  }
  async function api(path,body){
    const response=await fetch('/api/'+path,{cache:'no-store',signal:AbortSignal.timeout(14000),
      ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const out=await response.json();
    if(!response.ok)throw Error(out.error||'Could not confirm change');
    return out;
  }
  function put(selector,html) {
    const node=$(selector);
    if(node._html===html)return;
    const active=document.activeElement;
    const focus=node.contains(active)?[active.dataset.hq,active.dataset.id]:null;
    const scroll=node.scrollTop,sub=node.querySelector('.hq-scroll')?.scrollTop;
    node.innerHTML=html;node._html=html;
    node.querySelectorAll('img[data-agent]').forEach(img=>{
      const a=team.find(a=>a.id===img.dataset.agent);
      if(a && typeof AgentPortraits!=='undefined') AgentPortraits.paint(img,a);
    });
    if(focus?.[0])Array.from(node.querySelectorAll('[data-hq]')).find(x=>x.dataset.hq===focus[0]&&x.dataset.id===focus[1])?.focus({preventScroll:true});
    node.scrollTop=scroll;if(sub)node.querySelector('.hq-scroll').scrollTop=sub;
  }
  const avatar=a=>`<span class="hq-face"><img src="assets/sprites/approved_android/rot_south.png" data-agent="${esc(a.id)}" alt=""></span>`;
  const reviews=()=>[...(ops?.approvals||[]),...(business?.research?.check?.proposals||[]).map(item=>({
    id:item.id,kind:'paper',agentId:business.research.check.agentId,title:item.title,
    at:business.research.history.find(r=>r.runId===business.research.check.runId)?.at
  })),...(runtime?.worker?.reviews||[])
    .filter(r=>r.state==='pending').map(r=>({...r,id:r.runId,kind:'draft',title:r.name}))];
  const workRoute=x=>runtime?.worker?.routines?.find(r=>r.jobId===x?.id);
  const activeConstraints=()=>ops?.constraints?.filter(x=>x.active)||[];
  const defaults={'dropship-lane':'dropship','pod-lane':'pod','affiliate-lane':'affiliate',opportunist:'arbitrage',marketer:'marketing'};
  const statusText={review:'Review',blocked:'Blocked',running:'Working',idle:'Idle'};
  function agents(){
    return App.agents().map(a=>{
      const run=ops?.active?.find(r=>r.agentId===a.id);
      // A historical scheduler hold is not a running or failed agent task.
      const event=ops?.timeline?.find(t=>t.agentId===a.id&&t.execution&&t.kind!=='decision');
      const report=ops?.reports?.find(t=>t.agentId===a.id);
      const latest=!event||report?.at>=event.at?report:event;
      const review=reviews().find(t=>t.agentId===a.id);
      const held=ops?.nextWork?.find(t=>t.agentId===a.id&&workRoute(t)?.reason);
      const loop=ops?.loops?.find(t=>t.agentId===a.id&&t.state==='paused');
      const blocked=loop ||
        (held?{title:held.title,reason:workRoute(held).reason}:latest?.result==='blocked' && latest.source!=='routine' && !latest.jobId?latest:null);
      const status=review?'review':run?'running':blocked?'blocked':'idle';
      return {...a,run,latest,report,review,status,loop,held,lane:business?.staff[a.id]||defaults[a.id]||'',
        action:run?.tool||run?.source||review?.title||blocked?.title||'',reason:status==='blocked'?(blocked?.reason||blocked?.blockers?.[0]||blocked?.detail||'Check the latest event'):''};
    });
  }
  function renderTeam(){
    const u=ops?.usage||{},n=ops?.night||{};
    game.dataset.roster=expanded?'expanded':'compact';
    const teams=team.map(a=>{
      const state=stale||!ops?'unknown':a.status;
      const title=esc(a.name+' · '+(statusText[state]||'Unknown'));
      return `<button type="button" data-hq="select" data-id="${esc(a.id)}" class="${a.id===selectedId?'chosen':''}"
        title="${title}" aria-label="${title}" aria-pressed="${a.id===selectedId}">
        ${avatar(a)}<span class="hq-identity"><b>${esc(a.name)}</b><small>${esc(lanes[a.lane]||a.role||'Operator')}</small></span>
        <i class="dot ${state}" aria-hidden="true"></i></button>`;
    }).join('');
    put('#hq-team',`<div class="hq-head">
        <button type="button" data-hq="roster" class="icon-only" aria-expanded="${expanded}" aria-label="Toggle team roster" title="Toggle team roster">${icon('rail')}</button>
        <h2>Team <em>${team.length}</em></h2>${button(icon('add')+'<span>Manage team</span>','term','agents','icon-only')}</div>
      <div class="hq-scroll">${teams||nil('Waiting for roster')}</div>
      <section class="hq-resources">
        <h3>Shift capacity</h3>
        ${kv('Daily cycles',fmt(n.used)+' / '+fmt(n.limit))}${meter(n.used,n.limit)}
        ${kv('Weighted tokens',short(u.weightedTokens)+' / '+short(u.weightedLimit))}${meter(u.weightedTokens,u.weightedLimit)}
        ${button('View limits '+icon('next'),'limits','','plain')}
        ${WorkspaceUI.lookNow().backdrop!=='foundry'?button('Use workshop','foundry','','plain'):''}
      </section>${button(icon('chat')+'<span>Open chat</span>','chat',selectedId,'chat-link')}`);
  }
  function renderStrip(){
    const n=ops?.night||{},remaining=Number.isFinite(n.limit)&&Number.isFinite(n.used)?n.limit-n.used:null;
    const count=reviews().length;
    const blocked=team.filter(a=>a.status==='blocked').length;
    const failed=ops?.reports?.filter(r=>r.result==='blocked').length||0;
    const gaps=business?.trial?.rows.filter(r=>!r.reviewed&&!r.pass&&r.missing.length).length;
    const hold=activeConstraints()[0];
    const shift=n.halted?'Paused':hold?.label||(n.active?'Enabled':ops?'Off':'Checking');
    put('#hq-strip',`<span><i class="dot ${ops?.active.length?'running':'idle'}"></i><strong>${fmt(ops?.active.length)}</strong> working</span>
      ${button(`<i class="dot ${blocked?'blocked':'idle'}"></i><strong>${fmt(ops?blocked:null)}</strong> blocked${failed?`<span class="hq-report-count">· ${failed} report${failed===1?'':'s'}</span>`:''}`,'issues','','hq-blocked')}
      ${button(icon('review')+`<strong>${fmt(ops?count:null)}</strong> review`,'review','','hq-attention')}
      ${button(icon('clock')+`<strong>${fmt(remaining)}</strong><span class="hq-sub">cycles left</span>`,'limits','','hq-cycles')}
      ${gaps?button(icon('finance')+`<strong>${gaps}</strong><span class="hq-sub">trial gaps</span>`,'page','Finance','hq-trial-link'):''}
      ${ops?.launchesPaused?button('Emergency stop · Resume','resume','','danger'):
        `<button type="button" data-hq="limits" class="hq-pause" title="${esc(shift)}" aria-label="Night Shift · ${esc(shift)}">Night Shift<span>· ${esc(shift)}</span>${icon('next')}</button>`}`);
  }
  function renderAgent(){
    const inspector=$('#hq-inspector');
    inspector.hidden=!panel;
    if(!panel)return;
    if(panel.kind!=='agent')return renderPanel(panel);
    const a=team.find(a=>a.id===selectedId)||team[0];
    if(!a)return put('#hq-inspector',panelHead('Agent')+nil('Waiting for agent information'));
    const work=a.run||a.latest, plan=business?.plans.find(p=>!p.closed&&p.agentId===a.id);
    const next=ops?.nextWork?.find(t=>t.agentId===a.id);
    const review=a.review;
    const objective=review?.title||plan?.objective||a.run?.tool||a.action||(a.id==='agent'?ops?.night?.focus:null)||a.report?.title||next?.title;
    const mode=typeof objective==='object'?objective?.label:objective;
    const prefs=runtime?.assignments?.find(x=>x.agentId===a.id && x.createdAt===a.createdAt) || {runtime:HarnessPicker.selected?.(a),model:HarnessPicker.savedModel?.(a,HarnessPicker.selected?.(a))};
    const task=a.run?`<p>${esc(a.action||'Processing')} · <time data-start="${Number(a.run.startedAt)}">${time(a.run.startedAt)}</time></p>`:'';
    put('#hq-inspector',`${panelHead('Agent')}
      <div class="hq-profile">${avatar(a)}<div><h2>${esc(a.name)}</h2><small>${esc(lanes[a.lane]||a.role)}</small></div>${tag(ops&&!stale?statusText[a.status]:'Unknown',a.status)}</div>
      <div class="hq-info"><h3>${review?'Decision needed':plan?'Assignment':a.run?'In progress':'Current focus'}</h3>
        <strong>${esc(mode||'Ready for an assignment')}</strong>${task}
        ${review?button('Review decision '+icon('arrow'),'review',a.id,'primary'):a.reason?nil(a.reason)+holdAction(a):''}
      </div>
      <section class="hq-data"><h3>${a.run?'Live execution':work?'Last execution':'Configuration'}</h3>
        ${kv('Harness',work?(work.harness||'Unknown'):(prefs?.runtime||'Choose in chat'))}
        ${kv('Model',work?(work.model||'Unreported'):(prefs?.model||a.model||'Default'))}
        ${work?kv('Execution',work.execution||'In progress'):''}${work?.result?kv('Business outcome',work.result):''}${next?kv('Next check',date(next.at)):''}
        ${a.report?button('View evidence '+icon('next'),'report',a.report.id,'plain'):''}
        ${recentOutcomes(a)}
        ${button('Profile & activity '+icon('next'),'details',a.id,'plain')}
      </section>
      <div class="hq-foot">${button(icon('chat')+'Chat','chat',a.id)}${button(icon('missions')+'Missions','page','Missions')}</div>`);
  }
  function renderTimeline(){
    const filter={
      All:()=>true,
      Decisions:t=>t.kind==='decision',
      Issues:t=>!t.resolved&&(['blocked','partial'].includes(t.result)||['failed','refused'].includes(t.execution)||t.malformedRepeat),
      Verified:t=>t.result==='verified'
    };
    const rows=(ops?.timeline||[]).filter(filter[tab]).slice(0,70);
    const outcome=t=>t.kind==='decision'?(t.resolved?'Resolved':t.execution):t.result||t.execution;
    const last=ops?.timeline?.[0];
    game.dataset.activity=logOpen?'open':'closed';
    put('#hq-log',`<div class="hq-head">
      <button type="button" data-hq="activity" aria-expanded="${logOpen}" aria-controls="hq-history">
        ${icon('activity')} Activity ${icon(logOpen?'collapse':'expand')}
      </button>
      ${!logOpen&&last?button(`<time>${time(last.at)}</time><i class="dot ${esc(last.result)}"></i><b>${esc(App.agentName(last.agentId)||last.source||'System')}</b><span>${esc(last.title||last.kind)}</span>`,'event',last.id,'hq-last plain'):''}
      ${!logOpen&&!last?'<small>Waiting for activity</small>':''}
      <div class="hq-tabs" ${logOpen?'':'hidden'}>${Object.keys(filter).map(k=>button(k,'filter',k,k===tab?'chosen':'')).join('')}</div></div>
      <div class="hq-scroll" id="hq-history" ${logOpen?'':'hidden'}>${rows.map(t=>button(`<time>${time(t.at)}</time><i class="dot ${esc(t.result||t.execution||'idle')}"></i><b>${esc(App.agentName(t.agentId)||t.source||'System')}</b>
      <span>${esc(t.title||t.kind)}${t.repeats>1?` · ×${t.repeats}`:''}</span>${tag(outcome(t),t.resolved?'':t.result||'')}${icon('next')}`,'event',t.id)).join('')||nil(ops?'No matching events yet':'Connecting to the activity stream…')}</div>`);
  }
  const cover=(title,subtitle,cta='')=>`<div class="hq-cover"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>${cta}</div>`;
  const card=(title,body)=>`<article><h2>${esc(title)}</h2>${body}</article>`;
  const row=(title,sub,cta)=>`<div class="hq-row"><div><strong>${esc(title)}</strong><small>${esc(sub)}</small></div>${cta||''}</div>`;
  function holdAction(a){
    if(a.loop)return button('Manage loops','term','loops');
    if(a.held)return button('Review route','draft');
    if(a.latest?.kind)return button('Check run','event',a.latest.id);
    return '';
  }
  // The server timeline is a bounded sample. Decisions can repeat and have
  // run IDs too, so count execution receipts only, once per run.
  function recentOutcomes(agent){
    if(!ops||stale||ops.unavailable?.includes('runs'))return nil('Recent run data unavailable.');
    const labels={verified:'Verified',partial:'Partial',blocked:'Blocked',unverified:'Unverified'};
    const seen=new Set(), totals=new Map();
    for(const t of ops.timeline){
      if(!['run','routine'].includes(t.kind)||!t.runId||!t.agentId||seen.has(t.runId)||
        !Number.isFinite(t.at)||t.at<ops.at-86400000||t.at>ops.at)continue;
      seen.add(t.runId);
      const counts=totals.get(t.agentId)||{verified:0,partial:0,blocked:0,unverified:0};
      counts[Object.hasOwn(labels,t.result)?t.result:'unverified']++;
      totals.set(t.agentId,counts);
    }
    const active=(agent?[agent]:team).filter(a=>totals.has(a.id));
    if(!active.length)return nil('No runs in the recent 24h timeline sample.');
    return `<section class="hq-outcomes" aria-label="Recent run outcomes">
      <small>Last 24h · timeline sample</small>
      ${active.map(a=>{
        const counts=totals.get(a.id);
        return `<div class="hq-outcome-row">
          ${agent?'':button(esc(a.name)+icon('next'),'select',a.id,'plain')}
          <dl>${Object.entries(labels).map(([key,label])=>`<div class="${counts[key]?key:''}"><dt>${label}</dt><dd>${counts[key]}</dd></div>`).join('')}</dl>
        </div>`;
      }).join('')}
    </section>`;
  }
  function constraintRow(c){
    const action={
      'research-evidence':business?.trial?button('Check listings','page','Finance'):button('Missions','page','Missions'),
      'awaiting-verdict':button('Review','review'),
      'routing-held':button('Review route','draft'),
      'no-provider':button('Providers','settings','providers'),
      'posture':button('Autonomy','settings','autonomy'),
      'budget':button('Budget','settings','budget'),
      'spend-unknown':button('Budget','settings','budget')
    };
    return row(c.label,[c.detail,c.until&&'Until '+date(c.until)].filter(Boolean).join(' · '),Object.hasOwn(action,c.id)?action[c.id]:'');
  }
  const attemptText=x=>[x.execution,x.reason,date(x.at)].filter(Boolean).join(' · ');
  function routineReceipt(r){
    return (r?.attempt?kv('Latest attempt',attemptText(r.attempt)):'')+
      (r?.deliveredAt?kv('Last delivered',date(r.deliveredAt)):'')+
      (r?.deliveryFailed?nil('The latest delivery failed.'):'');
  }
  function operatorBrief(o){
    const live=o.localBrief,saved=o.savedBrief;
    if(!live)return '';
    const missed=(o.routines||[]).filter(r=>['skipped','held','deferred'].includes(r.attempt?.execution));
    const previous=saved&&o.routines?.find(r=>r.id===saved.jobId);
    return kv('Runs · last 24 hours',fmt(live.succeeded)+' succeeded / '+fmt(o.usage.runs))+
      kv('Latest findings',fmt(live.verified)+' verified · '+fmt(live.partial)+' partial · '+fmt(live.blocked)+' blocked'+
        (live.unverified?' · '+fmt(live.unverified)+' unverified':''))+
      (live.pausedLoops?kv('Paused loops',fmt(live.pausedLoops)):'')+
      (o.constraints||[]).filter(c=>c.active).map(constraintRow).join('')+
      (o.usage.sampleLimited?nil('Run counts cover the latest 500 records.'): '')+
      (live.oldestAt?kv('Oldest report',date(live.oldestAt)):'')+
      (missed.length?'<h3>Missed or deferred</h3>'+missed.map(r=>row(r.title,attemptText(r.attempt)+
        (r.deliveredAt?' · Last delivered '+date(r.deliveredAt):' · No delivery recorded'))).join(''):'')+
      (saved?'<details><summary>Saved local brief · '+esc(date(saved.at))+'</summary>'+
        nil((previous?.title||'Scheduled review')+' skipped · '+saved.reason+'. Saved locally without a model call.')+
        kv(saved.sampleLimited?'Sampled runs':'Prior 24 hours',fmt(saved.succeeded)+' succeeded / '+fmt(saved.runs))+
        kv('Tool failures',fmt(saved.failedCalls)+' / '+fmt(saved.calls))+
        kv('Paused loops',fmt(saved.pausedLoops))+
        (saved.sources?kv('Missing or stale inputs',fmt(saved.missing)+' / '+fmt(saved.sources)):'')+
        (saved.oldestAt?kv('Oldest usable input',date(saved.oldestAt)):'')+'</details>':'');
  }
  function missions(b,o){
    return cover('Missions','Assign a specialist to a research desk. Review the evidence before awarding progress.',
      button(icon('add')+'Plan mission','plan','','primary'))+
    `<div class="hq-columns"><div>${b.trial?card('Opportunity funnel',trialLink(b.trial)):''}
    ${card('Research desks · '+b.plans.filter(x=>!x.closed).length+' / '+b.desks,
      b.plans.filter(p=>!p.closed).map(p=>row(p.objective,[App.agentName(p.agentId),lanes[p.lane],p.title].join(' · '),button('Inspect','assignment',p.id))).join('')||
      nil('No active assignments. Set a department in Team to begin.'))}
    ${card('Reviewed findings',b.plans.filter(p=>p.receipt).slice(-8).reverse().map(p=>row(p.objective,p.receipt.review,button('Evidence','receipt',p.id))).join('')||nil('Approved findings will appear here.'))}
    ${card('Mission progress',o.quests.map(q=>`<details><summary>${esc(q.title)} ${tag(q.status==='done'?'Completed':q.steps.filter(s=>s.status==='verified').length+' / '+q.steps.length+' verified')}</summary>${q.steps.map(s=>row(s.label,'',s.status==='reported'?button('Review step','step',JSON.stringify([q.id,s.key])):tag(s.status,s.status))).join('')}</details>`).join('')+button('Open mission log','term','quests'))}
    ${card('Workshop',o.workshop.slice(0,12).map(w=>row(w.title,w.placement==='unknown'?'Installation unverified':w.placement==='branch'?'Branch · '+w.branch:'Saved copy',tag(w.status))).join('')+button('Open deliverables','term','deliverables'))}</div>
    <div>${o.localBrief?card('Operator brief',operatorBrief(o)):''}
    ${card('Specialist reports',o.reports.map(r=>row(r.title,date(r.at)+' · Run '+r.execution+' · Finding '+r.result,button('Read','report',r.id))).join('')||nil('No reports recorded yet.'))}
    ${b.research?.history.length?button('Report history','reportHistory'):''}
    ${card('Next scheduled work',o.nextWork.map(x=>{
      const route=workRoute(x);
      const receipt=o.routines?.find(r=>r.id===x.id);
      return row(x.title,[App.agentName(x.agentId),route?.runtime,route?.model,route?.reason,
        receipt?.attempt&&'Last attempt '+attemptText(receipt.attempt),
        receipt?.deliveredAt&&'Last delivered '+date(receipt.deliveredAt),
        receipt?.deliveryFailed&&'Delivery failed'].filter(Boolean).join(' · '),esc(date(x.at)));
    }).join('')+button('Routine approvals','draft'))}
    ${card('Research loops',o.loops.map(l=>row(l.title,l.reason,tag(l.state))).join('')+button('Manage loops','term','loops'))}</div></div>`;
  }
  function teamPage(b){
    const specialist=a=>row(a.name,lanes[b.staff[a.id]]||a.role,button('Assign','staff',a.id));
    return cover('Team development','Spend earned credits on research capacity, mission templates and workshop upgrades.',
      tag(b.credits+' credits','reward'))+`<div class="hq-columns"><div>
      ${card('Run outcomes',recentOutcomes())}
      ${card('Staffing',team.map(specialist).join('')+button('Manage agents','term','agents'))}
      ${card('Weekly challenge',`<p>Review three distinct evidence records this week to earn 15 bonus credits. Each accepted record earns 10 credits.</p>${meter(b.weekly,3)}${kv('Verified this week',b.weekly+' / 3')}${kv('Lifetime achievements',b.verifiedCount)}
        ${b.rewards.map(v=>row(v.title||v.kind,date(v.at),button('Collect','collect',v.id))).join('')}`)}
      </div><div>${card('Skill trees',Object.entries(b.trees).map(([id,tree])=>{
        const level=b.skills[id]||0,cost=(level+1)*10;
        return row(names[id]+' · '+(level+1)+'/3',tree.map((x,i)=>(i<=level?'✓ ':'')+x).join('  ›  '),
          level===tree.length-1?tag('Mastered','verified'):button('Train · '+cost,'train',id,'',b.credits<cost));
      }).join('')+nil('Each research level adds one planning desk. Unlocks never change permissions.'))}
      ${card('Workshop upgrades',Object.entries(b.prices).map(([id,cost])=>row(names[id],id==='floor'?'Adds one planning desk':'Room customization',
        b.cosmetics.includes(id)?tag('Installed','verified'):button('Build · '+cost,'buy',id,'',b.credits<cost))).join(''))}
      </div></div>`;
  }
  function financePage(b){
    const f=b.finance;
    const specialists=team.filter(a=>a.lane==='arbitrage');
    const related=ops.reports.find(r=>specialists.some(a=>a.id===r.agentId));
    const next=related&&ops.nextWork.find(j=>j.id===related.jobId);
    const context=b.trial&&related?card('Specialist activity',
      row(related.title,date(related.at)+' · '+related.result,button('Read','report',related.id))+
      nil(related.at<b.trial.start?'This report predates the trial. Draft a check for the current listings.':
        'Only assigned runs can suggest changes. Check the exact product and date before accepting.')+
      (next?kv('Next routine',date(next.at)):'')
    ):'';
    return cover('Finance','Paper outcomes and game credits never enter your private ledger.',tag('USD · '+f.month+' UTC'))+
      `<div class="hq-columns hq-finance"><div>${paper.overview(b)}
      ${b.archives.map(a=>card('Trial ended '+date(a.end),(a.ranks.map(r=>kv(r.title,r.margin+'%')).join('')||nil('No rankings.'))+
        (a.passed?.length?'<details><summary>Passed · '+a.passed.length+'</summary>'+a.passed.map(r=>row(r.title,r.pass.review)).join('')+'</details>':''))).join('')}</div>
      <div>${paper.checks(b)}${context}${card('Realized profit',`<div class="hq-profit">${usd(f.realized)}</div>${f.available?
        kv('Transactions',f.count)+kv('Recorded net',usd(f.recordedNet))+(f.reconciledAt?nil('Confirmed '+date(f.reconciledAt)):nil(f.eligible?'Awaiting your statement reconciliation.':f.count?'Estimated fees need actual amounts.':'No transactions recorded.'))+
        (f.eligible&&!f.reconciledAt?button('Review reconciliation','reconcile'):''):nil(f.reason) }`)}
      ${card('Monthly budgets',f.lanes.map(l=>`<section>${kv(lanes[l.id],usd(l.spent)+' / '+usd(l.cap))}${meter(l.spent,l.cap)}${kv('Recorded net',usd(l.net))}</section>`).join('')+
        nil('Caps track recorded spend. Marketing attribution is excluded from total sales.'))}</div></div>`;
  }
  function render(){
    if(!entered)return;
    team=agents();
    if(!team.some(a=>a.id===selectedId))selectedId=team[0]?.id||'';
    const next=data();
    if(JSON.stringify(next)!==JSON.stringify(current)){
      current=next;document.dispatchEvent(new CustomEvent('sy:operations',{detail:current}));
    }
    const label=$('#hq-connection');
    label.textContent=stale?'Disconnected':!ops?'Connecting':ops.unavailable?.length?'Partial data':'Live';
    label.dataset.live=String(!!ops&&!stale&&!ops.unavailable?.length);
    document.querySelectorAll('#hq-top nav button').forEach(b=>b.setAttribute('aria-current',String(b.dataset.id===page)));
    renderTeam();renderStrip();renderAgent();renderTimeline();
    $('#hq-page').hidden=page==='Operations';
    game.dataset.hqPage=page;
    if(page!=='Operations')put('#hq-page',!business||!ops?nil(stale?'Connection interrupted. Retrying…':'Loading workspace…'):
      page==='Finance'?financePage(business):page==='Team'?teamPage(business):missions(business,ops));
  }
  function open(title,content){
    dlg.classList.toggle('hq-sheet',page==='Finance');
    dlg.innerHTML=`<div class="hq-head"><h2 id="hq-dialog-title">${esc(title)}</h2>${button('×','close','','hq-close')}</div><div class="hq-body">${content}<div id="hq-error" role="alert"></div></div>`;
    dlg.dataset.rev=business?.rev;
    dlg.setAttribute('aria-labelledby','hq-dialog-title');
    dlg.querySelector('.hq-close').setAttribute('aria-label','Close');
    if(!dlg.open)dlg.showModal();
    dlg.scrollTop=0;
  }
  const select=(key,label,pairs,value)=>`<label>${esc(label)}<select name="${key}">${pairs.map(([id,title])=>`<option value="${esc(id)}" ${value===id?'selected':''}>${esc(title)}</option>`).join('')}</select></label>`;
  const field=(key,label,type='text',v='',required=true)=>`<label>${label}<input name="${key}" type="${type}" value="${esc(v)}" ${required?'required':''} ${type==='number'?'min="0" step="0.01"':''}></label>`;
  const form=(act,content,submit,id='')=>`<form data-type="${act}" data-id="${esc(id)}" data-rev="${business?.rev}">${content}<button class="primary">${submit}</button></form>`;
  function listingForm(r={}){
    open('Paper listing',form('add',field('title','Listing title','text',r.title)+field('url','Listing URL','url',r.url)+field('seen','Observed on','date',r.seen||new Date().toISOString().slice(0,10))+
      paper.categoryField(r.category)+
      field('comp','Sold comparison URL','url',r.comp,false)+field('soldAt','Sold on','date',r.soldAt,false)+
      `<div class="hq-pair">${['ask','sold','fees','shipping','returns'].map((k,i)=>field(k,['Asking price','Sold price','Fees','Shipping','Return allowance'][i],'number',r[k]!=null?r[k]/100:'',false)).join('')}</div>`+
      field('notes','Assumptions and uncertainty','text',r.notes,false)+
      select('quality','Evidence quality',[['unknown','Unknown'],['limited','Limited'],['strong','Strong']],r.quality),'Save paper listing',r.id));
  }
  const paper=createPaperDesk({esc,usd,date,icon,button,tag,nil,kv,form,field,open,card,row,select});
  function showLimits(){
    const u=ops.usage,n=ops.night;
    open('Automation and limits',kv('Daily cycles',fmt(n.used)+' of '+fmt(n.limit))+kv('Daily reset',date(n.resetsAt))+
      kv('Rolling weighted tokens',fmt(u.weightedTokens)+' / '+fmt(u.weightedLimit))+
      (u.liftsAt?kv('Token hold until',date(u.liftsAt)):'')+kv('Scheduler',ops.health.scheduler||'Unknown')+
      kv('Active runs',ops.active.length)+kv('Last 24 hours',fmt(u.runs)+' runs · '+fmt(u.tokens)+' tokens')+
      kv('Tool failures',fmt(u.toolFailures)+' of '+fmt(u.toolCalls))+
      kv('Isolated worker',!runtime?.worker?'Unknown':runtime.worker.mode==='off'?'Off':runtime.worker.connected?(runtime.worker.busy?'Working':'Connected'):'Disconnected')+
      kv('Queued tasks',ops.queues.reduce((n,q)=>n+(q.depth||0),0))+
      kv('Model charges',u.unmetered?'Unknown · unmetered runs':usd(u.usd))+
      '<h3>Active constraints</h3>'+ (activeConstraints().map(constraintRow).join('')||nil('No active constraints recorded.'))+
      button('Settings','term','settings')+button('Review queue','review'));
  }
  function showReviews(id){
    const list=reviews().filter(x=>!id||x.agentId===id);
    const impact={paper:'Check the proposed paper inputs before applying them',prompt:'Execution is waiting for your approval',summon:'A teammate needs your input',workshop:'Decide whether to keep this deliverable',draft:'The next run waits for draft review',quest:'Check the evidence before awarding progress'};
    open('Review queue',list.map(x=>row(x.title,(impact[x.kind]||x.kind)+' · '+date(x.at),button('Review',x.kind==='paper'?'proposal':x.kind==='draft'?'draft':'openReview',x.id))).join('')||
      nil('No decisions are waiting.'));
  }
  function panelHead(label){
    return `<div class="hq-head"><h2>${esc(label)}</h2>
      <button type="button" data-hq="dismiss" aria-label="Close panel" class="icon-only">${icon('close')}</button></div>`;
  }
  function closePanel(){
    panel=null;
    renderAgent();
    if(panelOpener?.isConnected)panelOpener.focus({preventScroll:true});
    else $('#hq-team .chosen')?.focus({preventScroll:true});
    panelOpener=null;
  }
  function showPanel(kind,id=''){
    if(page!=='Operations')return;
    if(!panel)panelOpener=document.activeElement;
    if(logOpen){logOpen=false;renderTimeline();}
    panel={kind,id};
    renderAgent();
    const el=$('#hq-inspector');
    el.scrollTop=0;
    el.focus({preventScroll:true});
  }
  function renderPanel({kind,id}){
    let title,body;
    if(kind==='lane'){
      title=lanes[id];
      const people=team.filter(a=>a.lane===id);
      body='<h3>Assigned specialists</h3>'+(people.map(a=>row(a.name,statusText[a.status],button('Inspect','select',a.id))).join('')||nil('No specialists assigned.'))+
        (business?.plans||[]).filter(p=>p.lane===id&&!p.closed).map(p=>row(p.title,p.objective,button('Open','assignment',p.id))).join('')+
        (id==='arbitrage'&&business?.trial?'<h3>Opportunity funnel</h3>'+trialLink(business.trial):'')+
        button('Staffing','page','Team')+button('Missions','page','Missions')+button('Finance','page','Finance');
    }else if(kind==='issues'){
      title='Blockers';
      const held=team.filter(a=>a.status==='blocked');
      const reports=(ops?.reports||[]).filter(r=>['partial','blocked'].includes(r.result));
      body='<h3>Agent holds</h3>'+(held.map(a=>row(a.name,a.reason,button('Inspect','select',a.id))).join('')||nil('No agent holds right now.'))+
        (business?.trial?'<h3>Opportunity funnel</h3>'+trialLink(business.trial):'')+
        (ops?.localBrief?'<h3>Operator brief</h3>'+operatorBrief(ops):'')+
        '<h3>Last routine results</h3>'+nil('A routine can finish without resolving the research question.')+
        (reports.map(r=>row(r.title,r.result+' · '+date(r.at),button('Read','report',r.id))).join('')||nil('No unresolved reports.'))+
        button('Automation limits','limits');
    }else{
      const t=(kind==='event'?ops?.timeline:ops?.reports)?.find(x=>x.id===id);
      title=kind==='event'?'Activity':'Specialist report';
      body=t?`<h2>${esc(t.title)}</h2>`+detail(t):nil('This event is no longer in the current snapshot.');
    }
    put('#hq-inspector',panelHead(title)+`<section class="hq-data hq-body">${body}</section>`);
  }
  function trialLink(trial){
    const rows=trial.rows;
    if(!rows.length)return button('View paper trial','page','Finance');
    const queue=rows.filter(r=>!r.reviewed&&!r.pass);
    const below=queue.filter(r=>r.screen?.meets===false).length;
    const stages=[
      ['sources','Sources',queue.filter(r=>r.stage==='sources').length],
      ['costs','Costs',queue.filter(r=>r.stage==='costs').length],
      ['ready','Review',queue.filter(r=>['ready','notes'].includes(r.stage)).length],
      ['ranked','Ranked',trial.ranks.length],
      ['passed','Passed',rows.filter(r=>r.pass).length]
    ];
    return `<div class="hq-funnel">
      <small>Paper trial · ${rows.length} listing${rows.length===1?'':'s'} · ${queue.length} open</small>
      <div class="hq-stages">${stages.map(([id,label,count])=>button(
        `<span>${label}</span><strong>${count}</strong>${meter(count,rows.length)}`,'stage',id,'',!count)).join('')}
      </div>
      ${below?button(`${below} below target · Check estimates `+icon('next'),'stage','screen','plain'):''}
    </div>`;
  }
  function detail(t){
    if(!t)return;
    if(t.kind==='decision')return kv('When',date(t.at))+kv('Decision',t.execution)+
      (t.resolved?nil('This wait has ended.'):'')+(t.until?kv('Release time',date(t.until)):'')+
      (t.repeats>1?kv('Recorded decisions',fmt(t.repeats)):'')+(t.detail?nil(t.detail):'');
    const receipt=t.jobId?ops?.routines?.find(r=>r.id===t.jobId):null;
    return routineReceipt(receipt)+kv('Agent',App.agentName(t.agentId)||t.agentId||t.source||'System')+kv('When',date(t.at))+
      kv('Execution',t.execution||'No run')+kv('Business outcome',t.result||'Unverified')+kv('Model',t.model||'Unknown')+kv('Harness',t.harness||'Unknown')+
      (t.tokens!=null?kv('Tokens',fmt(t.tokens)):'')+(t.tool?kv('Tool',t.tool):'')+nil(t.summary||t.detail)+
      (t.suppressed?kv('Duplicate calls avoided',fmt(t.suppressed)):'')+
      (t.malformedRepeat?nil('Repeated tool calls had invalid arguments. Check the request before retrying.'):'')+
      (t.blockers||[]).map(x=>row('Blocker',x)).join('')+(t.evidence||[]).map(x=>row(x.kind,x.label)).join('')+
      (t.findings||[]).map(v=>row(v.field+(v.cents!=null?' · '+usd(v.cents/100):''),
        'Item '+v.listing.slice(0,8)+' · '+v.source+' · '+v.observed+' · Agent confidence '+(v.confidence||'unknown'))).join('')+
      (t.guidance?.length?'<h3>Next steps</h3>'+t.guidance.map(nil).join(''):'')+
      (t.runId?kv('Run ID',t.runId):'')+(t.jobId&&t.runId?button('Read reply','reply',t.runId):'')+(team.some(a=>a.id===t.agentId)?button('Open conversation','chat',t.agentId):'');
  }
  function move(name){
    $('#hq-notice').hidden=true;
    dlg.close();page=name;panel=null;panelOpener=null;logOpen=false;expanded=false;
    document.body.classList.add('hq-on');document.body.classList.remove('hq-chat');
    render();$('#hq-page').scrollTop=0;
    window.dispatchEvent(new Event('resize'));
  }
  function chat(id){
    $('#hq-notice').hidden=true;
    document.body.classList.remove('hq-on');document.body.classList.add('hq-chat');
    dlg.close();
    if(id&&App.agents().some(x=>x.id===id))App.selectAgent(id);
    window.dispatchEvent(new Event('resize'));
  }
  function pick(id){
    if(!team.some(x=>x.id===id))return;
    if(page!=='Operations')move('Operations');
    if(panel?.kind==='agent'&&selectedId===id){closePanel();return;}
    selectedId=id;
    const picked=document.activeElement?.dataset?.hq==='select';
    expanded=false;
    render();
    showPanel('agent',id);
    if(picked)panelOpener=[...$('#hq-team').querySelectorAll('[data-hq=select]')].find(b=>b.dataset.id===id);
  }
  function showAssignment(p){
    const candidates=(business.research?.history||ops.reports).filter(r=>r.agentId===p.agentId&&r.at>=p.created&&['partial','verified'].includes(r.result)&&r.evidence.some(e=>e.kind==='citation'));
    const runs=ops.timeline.filter(t=>t.kind==='run'&&t.runId&&t.source!=='routine'&&t.agentId===p.agentId&&
      t.at>=p.created&&(!t.startedAt||t.startedAt>=p.created)&&t.execution==='succeeded'&&t.result!=='blocked');
    open(p.title,nil(p.objective)+button('Prepare in chat','prepare',p.id,'primary')+
      (candidates.length?form('complete',select('reportId','Evidence from this specialist',candidates.map(r=>[r.id,r.title+' · '+date(r.at)]))+
        field('review','Which finding did you verify against this objective?'),'Confirm evidence',p.id):'')+
      (runs.length?'<h3>Verify a finding from chat</h3>'+form('confirmFinding',
        select('runId','Completed run',runs.map(r=>[r.runId,[date(r.at),r.harness,r.model,r.runId.slice(-6)].filter(Boolean).join(' · ')]))+
        field('url','Public source you checked','url')+field('seen','Observed on','date',new Date().toISOString().slice(0,10))+
        field('review','What did the source establish for this assignment?')+
        nil('You are confirming that you checked this source yourself and it answers the objective. Only a source fingerprint is retained.'),
        'I verified this finding',p.id):!candidates.length?nil('A new result from this specialist and dated evidence are required for credit.'):'')+
      button('Release desk','cancel',p.id));
  }
  function planForm(){
    const assigned=team.filter(a=>business.staff[a.id]);
    const templates=Object.entries(business.trees).flatMap(([id,n])=>n.slice(0,(business.skills[id]||0)+1).map((v,i)=>[id+'.'+i,v]));
    open('Plan a mission',!assigned.length?nil('Assign a department to a specialist first.')+button('Team development','page','Team','primary'):
      form('plan',select('agentId','Specialist',assigned.map(a=>[a.id,a.name+' · '+lanes[business.staff[a.id]]]),selectedId)+
        select('template','Mission template',templates)+field('objective','What evidence should they return?')+
        nil('This reserves a research desk. Review and send the assignment in chat.'),'Reserve desk'));
  }
  function problem(err){
    if(dlg.open)$('#hq-error').textContent=err.message;
    else notice(err.message);
  }
  async function action(type,extra={}){
    if(!business)throw Error('Business data is unavailable.');
    const state=await api('business',{type,rev:business.rev,...extra});
    business=state;generation++;dlg.close();render();refresh(true);
  }
  dlg.addEventListener('submit',async e=>{
    e.preventDefault();
    const f=e.target,b=Object.fromEntries(new FormData(f)),{type,id,rev}=f.dataset;
    if(type==='verifyStep'){
      try{
        const [quest,step]=JSON.parse(id);
        await api('quests/update',{op:type,id:quest,stepKey:step,evidence:b.evidence});
        dlg.close();refresh(true);
      }catch(err){problem(err);}
      return;
    }
    if(type==='plan'){
      const [tree,tier]=b.template.split('.');
      Object.assign(b,{tree,tier:Number(tier),lane:business.staff[b.agentId]});
    }
    if(type==='staff')b.agentId=id;
    if(type==='confirmFinding')b.checked=true;
    if(type==='add')b.replace=id;
    if(type==='acceptCheck'||type==='pass')b.checked=f.elements.checked.checked;
    if(type==='acceptCheck')b.confirmPass=f.elements.confirmPass?.checked===true;
    if(type==='assignCheck')b.ids=new FormData(f).getAll('ids');
    if(type==='estimate'){
      b.ids=new FormData(f).getAll('ids');
      b.confirmed=f.elements.confirmed.checked;
      if(!b.ids.length){problem(Error('Choose at least one listing.'));return;}
    }
    f.querySelector('button').disabled=true;
    try {
      if(type==='import'){
        if(!b.file.size||b.file.size>120*1024)throw Error('Select a JSON file up to 120 KB.');
        try{ b.rows=JSON.parse(await b.file.text()); }catch{throw Error('Choose a valid JSON array of listings.');}
        delete b.file;
      }
      await action(type,{...b,id,rev:Number(rev)});
      if(type==='pass'||b.confirmPass)notice('Pass recorded. Find the decision under Passed.');
      if(type==='estimate'){
        paper.setFilter('ready');render();
        notice(b.ids.length===1?'Estimate saved. Review before ranking.':'Estimates saved. Review each listing before ranking.');
      }
    }
    catch(err){problem(err);f.querySelector('button').disabled=false;refresh(true);}
  });
  document.addEventListener('click',async e=>{
    const target=e.target.closest('button[data-hq]');
    if(!target)return;
    const {hq:k,id}=target.dataset,b=business,a=team.find(x=>x.id===id);
    try{
      if(k==='page'||k==='return'){if(id==='Finance')paper.setFilter('all');move(id||'Operations');refresh(true);}
      if(k==='stage'&&b?.trial){
        paper.setFilter(id,b.trial.start);
        move('Finance');
        $('#hq-page .paper-filters [aria-pressed=true]')?.focus();
        refresh(true);
      }
      if(k==='select')pick(id);
      if(k==='roster'){if(panel)closePanel();expanded=!expanded;renderTeam();}
      if(k==='activity'){if(panel)closePanel();logOpen=!logOpen;renderTimeline();$('#hq-log [data-hq=activity]').focus({preventScroll:true});}
      if(k==='dismiss')closePanel();
      if(k==='issues'){if(page!=='Operations')move('Operations');showPanel('issues');}
      if(k==='foundry'){WorkspaceUI.setLook({backdrop:'foundry'});render();}
      if(k==='chat')chat(id);
      if(k==='term'){dlg.close();WorkspaceUI.openTerm(id);}
      if(k==='settings'){dlg.close();WorkspaceUI.openTerm('settings',id);}
      if(k==='harness'){chat(selectedId);HarnessPicker.open();}
      if(k==='draft'){dlg.close();HarnessPicker.reviews(id||undefined);}
      if(k==='close')dlg.close();
      if(k==='filter'){tab=id;renderTimeline();}
      if(k==='stop')open('Emergency stop',nil('Cancel active work and prevent new agent runs across the workspace until you resume.')+button('Stop all work','halt','','danger'));
      if(k==='resume')open('Resume work?',nil('Allow new agent launches and previously enabled automation. Due schedules can run immediately. Your limits and approval rules still apply.')+button('Resume work','confirmResume','','primary'));
      if(k==='confirmResume'){
        target.disabled=true;
        const state=await api('halt/resume',{confirm:true});
        if(!state.ok||state.halted)throw Error('Some work remains paused. Check automation settings.');
        dlg.close();refresh(true);
      }
      if(k==='halt'){
        target.disabled=true;
        const r=await api('halt',{});
        const failed=Object.entries(r).some(([key,v])=>key.endsWith('Persisted')&&v===false);
        open('Emergency stop',nil(failed?'A pause could not be confirmed across restarts. Check the automation controls.':'Stop requested. Check each running process before resuming.')+button('View operations','close'));
        refresh(true);
      }
      if(k==='limits'&&ops)showLimits();
      if(k==='review')showReviews(id);
      if(k==='openReview'){
        const item=reviews().find(x=>x.id===id); if(!item)return;
        const ask=NeedsYou.items().find(x=>x.build?.runId===item.runId&&item.runId||x.runId===item.runId&&item.runId||x.key===id);
        chat(item.agentId);
        if(ask)NeedsYou.openKey(ask.key);
        else if(item.kind==='workshop')WorkspaceUI.openTerm('deliverables');
        else if(item.kind==='quest')WorkspaceUI.openTerm('quests','available');
        else App.showNeedsYou();
      }
      if(k==='details'&&a){
        const info=a.run||a.latest;
        open(a.name,kv('Status',stale?'Unavailable':statusText[a.status])+kv('Profile',a.executionProfile||'Unknown')+
          kv('Current action',a.action||'No active action')+kv('Model',info?.model||'Unreported')+kv('Harness',info?.harness||'Unknown')+
          (a.report?button('Latest report','report',a.report.id):'')+button('Choose harness','harness')+
          (ops?.timeline||[]).filter(x=>x.agentId===id).slice(0,8).map(x=>row(x.title,date(x.at),button('Open','event',x.id))).join(''));
      }
      if(k==='event'||k==='report'){
        const item=(k==='event'?ops.timeline:ops.reports).find(t=>t.id===id);
        if(page==='Operations'&&!dlg.open)showPanel(k,id);
        else if(item)open(item.title||'Run details',detail(item));
      }
      if(k==='step') open('Confirm evidence',form('verifyStep',field('evidence','Describe the evidence you checked (10+ characters)'),'Verify step',id));
      if(k==='staff') open('Staffing · '+a.name,form('staff',select('lane','Department',Object.entries(lanes),a.lane),'Assign specialist',id));
      if(k==='plan')planForm();
      if(k==='assignment')showAssignment(b.plans.find(p=>p.id===id));
      if(k==='receipt'){
        const p=b.plans.find(x=>x.id===id),r=p.receipt;
        open(p.title,nil(p.objective)+kv('Verified',date(p.closed))+kv('Reviewer','Operator')+
          kv('Reference',r.runId||r.reportId)+(r.label?kv('Source',r.label+' · '+r.seen):'')+nil(r.review));
      }
      if(k==='prepare'){
        const p=b.plans.find(p=>p.id===id),el=$('#chat-input');
        if(el.value.trim())throw Error('Finish your current chat draft first.');
        chat(p.agentId);
        el.value=`${p.title} · ${lanes[p.lane]}\n${p.objective}\nReport dated sources, verified observations and gaps. Research only. No purchases, posting or account actions.`;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.focus();
      }
      if(k==='train'||k==='buy'||k==='collect'||k==='start'||k==='cancel')await action(k,{tree:id,item:id,id});
      if(k==='assignCheck')paper.assign(b);
      if(k==='proposal'){if(page!=='Finance')move('Finance');paper.proposal(b,id);}
      if(k==='releaseCheck')open('Release paper check?',form('releaseCheck',
        nil('Clear this selection and any pending proposals. This does not cancel an active run or remove its report.'),'Release selection'));
      if(k==='reportHistory')open('Report history',nil('Up to 13 results per routine. Most recent 100 shown.')+
        b.research.history.map(r=>row(r.title,date(r.at)+' · '+r.result,button('Details','pastReport',r.id))).join(''));
      if(k==='pastReport'){
        const report=b.research.history.find(x=>x.id===id);
        if(report)open(report.title,detail(report)+button('Back to history','reportHistory'));
      }
      if(k==='reply'){
        const record=b.research.history.find(x=>x.runId===id)||b.trial?.reviews?.find(x=>x.runId===id)||
          (b.research.check?.runId===id?b.research.check:null);
        if(!record)throw Error('This report is unavailable. Check the routine conversation.');
        target.disabled=true;
        try{
          const query=new URLSearchParams({agent:record.agentId,stream:'cron-'+id,runId:id,limit:'500'});
          const data=await api('transcript?'+query);
          if(!target.isConnected)return;
          const replies=data.turns.filter(t=>t.role==='assistant'&&t.sourceRunId===id&&typeof t.content==='string'&&t.content.trim());
          const reply=replies.filter((t,i)=>i===replies.length-1||t.content.includes('SY_FINDING ')).map(t=>t.content).join('\n\n');
          const box=document.createElement('details');
          const title=document.createElement('summary'),body=document.createElement('p');
          title.textContent='Specialist reply · '+id.slice(0,8);
          body.textContent=reply||'No retained answer. Verify the source in the original conversation before accepting.';
          box.className='hq-source-reply';box.open=true;box.append(title,body);
          target.after(box);target.hidden=true;title.tabIndex=0;title.focus();
        }finally{target.disabled=false;}
      }
      if(k==='listing')paper.show(b,id);
      if(k==='ceiling')paper.calculator(b,id);
      if(k==='trial-filter'){paper.setFilter(id);render();}
      if(k==='costs')paper.costs(b,id);
      if(k==='research'||k==='scout'){
        const el=$('#chat-input'),agent=team.find(x=>x.lane==='arbitrage')||team.find(x=>x.id===selectedId);
        if(!agent)throw Error('Select a specialist first.');
        if(el.value.trim())throw Error('Finish your current chat draft first.');
        const draft=k==='scout'?paper.scoutBrief():paper.brief(b,id);
        if(dlg.open)dlg.close();
        chat(agent.id);
        if(Workstreams.active()?.agentId!==agent.id&&!(agent.id==='agent'&&!Workstreams.active()?.agentId))throw Error('Select the intended specialist before drafting.');
        if(el.value.trim())throw Error('This chat already has a draft. Your text was kept.');
        el.value=draft;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.focus();
      }
      if(k==='verify')await action('review',{id,rev:Number(dlg.dataset.rev)});
      if(k==='add')listingForm();
      if(k==='import')open('Import listings',form('import',
        nil('Choose a JSON array with up to '+(30-b.trial.rows.length)+' listings. Use dollars for amounts. Leave unknown costs empty. Every listing enters review.')+
        '<label>Candidate file<input type="file" name="file" accept=".json,application/json" required></label>','Import into review'));
      if(k==='edit')listingForm(b.trial.rows.find(r=>r.id===id));
      if(k==='reconcile')open('Reconcile ledger',nil('Confirm only after matching every entry, actual cost and fee for '+b.finance.month+' UTC to your statements. This records your confirmation for this exact ledger snapshot. No ledger values will change.')+
        kv('Recorded net',usd(b.finance.recordedNet))+button('I verified all transactions','confirm',b.finance.digest,'primary'));
      if(k==='confirm')await action('reconcile',{digest:id,confirmed:true});
    }catch(err){problem(err);target.disabled=false;}
  });
  document.addEventListener('sy:inspect',e=>{
    if(!entered||!document.body.classList.contains('hq-on'))return;
    const {agentId,lane,station}=e.detail;
    if(agentId&&!station)pick(agentId);
    else if(lanes[lane])showPanel('lane',lane);
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented||page!=='Operations'||!document.body.classList.contains('hq-on')||
      document.querySelector('dialog[open]')||game.classList.contains('cinema'))return;
    if(panel)closePanel();
    else if(logOpen){logOpen=false;renderTimeline();$('#hq-log [data-hq=activity]').focus();}
    else if(expanded){expanded=false;renderTeam();}
  });
  async function refresh(force=false){
    if(!entered||(document.hidden&&!force&&ops))return;
    if(pending){again=true;return;}
    pending=true;
    const gen=generation, updateBiz=force||!business||Date.now()-lastBiz>30000;
    try{
      const [s,b,r]=await Promise.allSettled([api('operations/status'),updateBiz?api('business'):business,updateBiz?api('runtimes'):runtime]);
      if(gen!==generation||!entered)return;
      stale=s.status!=='fulfilled'||s.value.schemaVersion!==1;
      if(!stale)ops=s.value;
      if(updateBiz){
        lastBiz=Date.now();
        business=b.status==='fulfilled'?b.value:null;
        runtime=r.status==='fulfilled'?r.value:null;
      }
      render();
    }finally{
      pending=false;
      clearTimeout(timer);timer=setTimeout(refresh,again?250:ops?.active.length?4000:12000);again=false;
    }
  }
  function entry(){
    const visible=game.classList.contains('active');
    if(entered===visible)return;
    entered=visible;generation++;
    if(visible){
      if(new URLSearchParams(location.search).get('view')==='chat')chat();
      else move('Operations');
      refresh(true);
    }else{
      clearTimeout(timer);dlg.close();document.body.classList.remove('hq-on','hq-chat');
      ops=null;business=null;runtime=null;current=null;selectedId='';
    }
  }
  new MutationObserver(entry).observe(game,{attributes:true,attributeFilter:['class']});
  for(const type of ['agent.run.start','agent.run.end','cron.result','workshop.built','workshop.decided','operations.changed']){
    U.bus.on(type,()=>{clearTimeout(due);due=setTimeout(()=>refresh(type!=='operations.changed'),250);});
  }
  document.addEventListener('visibilitychange',()=>refresh(true));
  window.addEventListener('online',()=>refresh(true));
  document.addEventListener('close',e=>{if(entered&&e.target!==dlg)refresh(true);},true);
  setInterval(()=>{
    if(!entered||document.hidden)return;
    for(const el of game.querySelectorAll('time[data-start]')){
      const elapsed=Math.max(0,Math.floor((Date.now()-Number(el.dataset.start))/1000));
      el.textContent=Math.floor(elapsed/60)+'m '+(elapsed%60)+'s';
    }
  },1000);
  entry();
})();

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { fresh,view,accept,createBusiness } = require('../sidecar/business');
const { LANES,readFinance,summarize } = require('../sidecar/business-finance');
const { rank, DAY } = require('../sidecar/business-trial');
const now = Date.UTC(2026,11,15,13);
const rules = {currency:'USD',monthly_budget_cap_per_lane:Object.fromEntries(LANES.map(k=>[k,100])),
  cap_counts_types:['tool','ad_spend','other'],cap_counts_cogs_for_lanes:['arbitrage']};
const ctx={now,roster:new Set(['agent','scout']),verified:[],reports:[],finance:{}};
function act(s,type,x={},overrides={}){return accept(s,{type,rev:s.rev,...x},{...ctx,...overrides});}
const item={url:'https://example.org/item?utm_source=demo',title:'Demo',comp:'https://example.org/comparison',
  seen:'2026-12-15',soldAt:'2026-12-14',ask:'9.99',sold:'19.99',fees:2,shipping:3,returns:1,notes:'No known defects',quality:'limited'};
const unpriced={...item,fees:null,shipping:null,returns:null};
const terms={feesPct:'12.50',fixedFee:'0.30',shipping:'2.75',returnsPct:'1.25',note:'Example paper costs',confirmed:true};
const trial=s=>view(s,now,{},[]).trial;
test('paper trial excludes unverified and incomplete records, normalizes URLs and uses integer cents',()=>{
  const s=act(fresh(),'start');
  act(s,'add',{...item,fees:''});
  const id=s.trial.rows[0].id;
  assert.throws(()=>act(s,'add',{...item,url:'https://example.org/item#section'}),/already/);
  assert.throws(()=>act(s,'add',{...item,url:'javascript:alert(1)'}),/HTTPS/);
  assert.throws(()=>act(s,'add',{...item,seen:'2026-02-31'}),/date/);
  assert.throws(()=>act(s,'review',{id}),/Complete/);
  act(s,'add',{...item,replace:id});
  assert.deepEqual(rank(s.trial.rows),[]);
  act(s,'review',{id});
  assert.equal(rank(s.trial.rows)[0].net,400);
  assert.equal(rank(s.trial.rows)[0].margin,20.01);
  assert.throws(()=>act(s,'review',{id}),/reviewed/);
  act(s,'outcome',{id,outcome:'10.01'});
  assert.equal(s.trial.rows[0].outcome.net,-598);
  assert.equal(s.credits,10);
  assert.throws(()=>act(s,'add',item,{now:now+14*DAY}),/closed/);
  act(s,'start',{},{now:now+14*DAY});
  assert.equal(s.trials.length,1);
  assert.equal(s.trial.rows.length,0);
});
test('trial capacity, repeat protection and weekly awards are independent of cash',()=>{
  const s=act(fresh(),'start');
  for(let i=0;i<30;i++){
    act(s,'add',{...item,url:'https://www.ebay.com/itm/'+(412345678900+i)});
    act(s,'review',{id:s.trial.rows.at(-1).id});
  }
  assert.throws(()=>act(s,'add',item),/30/);
  assert.equal(s.credits,315);
  act(s,'buy',{item:'floor'});
  act(s,'train',{tree:'research'});
  assert.equal(view(s,now,{},[]).desks,4);
  assert.equal(s.credits,265);
  assert.throws(()=>act(s,'buy',{item:'floor'}),/unavailable/);
  assert.throws(()=>act(s,'buy',{item:'__proto__'}),/unavailable/);
  assert.equal(view(s,now,{},[]).finance.realized,null);
});
test('existing trials expose evidence and cost gaps separately from ranking and settlement',()=>{
  const rows=Array.from({length:30},(_,i)=>({...unpriced,url:'https://example.org/listing/'+i,
    ...(i<6?{comp:null,soldAt:null,sold:null,quality:'unknown'}:{})}));
  const s=act(fresh(),'start',{rows}), before=structuredClone(s);
  const snapshot=trial(s);
  assert.equal(snapshot.rows.filter(r=>r.stage==='sources').length,6);
  assert.equal(snapshot.rows.filter(r=>r.stage==='costs').length,24);
  assert.equal(snapshot.rows[0].compAgeDays,null);
  assert.equal(snapshot.rows[0].spread,null);
  assert.equal(snapshot.rows[6].compAgeDays,1);
  assert.equal(snapshot.rows[6].spread,1000);
  assert.equal(snapshot.rows[6].net,null);
  assert.deepEqual(s,before);
  const ids=snapshot.rows.slice(6).map(r=>r.id);
  act(s,'estimate',{...terms,ids});
  const result=trial(s);
  assert.deepEqual(result.rows.slice(0,6),snapshot.rows.slice(0,6));
  assert.ok(result.rows.slice(6).every(r=>r.stage==='ready' && r.net===420 && r.estimate.note===terms.note));
  assert.deepEqual(result.ranks,[]);
  assert.equal(s.credits,0);
  assert.deepEqual(s.receipts,{});
  assert.equal(view(s,now,{},[]).finance.realized,null);
  const id=ids[0];
  act(s,'review',{id});
  assert.equal(trial(s).rows[6].stage,'reviewed');
  assert.equal(trial(s).ranks[0].net,420);
  act(s,'outcome',{id,outcome:'0'});
  assert.equal(trial(s).rows[6].stage,'settled');
  assert.equal(trial(s).rows[6].outcome.net,-1579);
  assert.equal(trial(s).rows[6].net,420);
  assert.equal(view(s,now,{},[]).finance.realized,null);
});
test('cost assumptions round half cents up, keep explicit zeroes and leave review notes to the operator',()=>{
  const s=act(fresh(),'start',{rows:[
    {...unpriced,sold:'10.04',notes:''},
    {...unpriced,url:'https://example.org/other',shipping:0,fees:0,sold:'10.00'},
    {...unpriced,url:'https://example.org/final',fees:'1.12',returns:0}
  ]});
  const ids=s.trial.rows.map(r=>r.id);
  act(s,'estimate',{ids,...terms});
  const [a,b,c]=trial(s).rows;
  assert.equal(a.fees,156);
  assert.equal(a.returns,13);
  assert.equal(a.stage,'notes');
  assert.deepEqual(a.missing,['notes']);
  assert.throws(()=>act(s,'review',{id:a.id}),/Complete/);
  assert.deepEqual(a.estimate,{at:now,fields:['fees','shipping','returns'],feesPct:12.5,fixedFee:30,shipping:275,returnsPct:1.25,note:terms.note});
  assert.deepEqual([b.fees,b.shipping,b.returns],[0,0,13]);
  assert.deepEqual(b.estimate.fields,['returns']);
  assert.deepEqual([c.fees,c.shipping,c.returns],[112,275,0]);
  assert.deepEqual(c.estimate.fields,['shipping']);
});
test('estimates reject stale, partial, unconfirmed and invalid selections atomically',()=>{
  const s=act(fresh(),'start',{rows:[
    unpriced,{...unpriced,url:'https://example.org/no-comp',comp:null},
    {...item,url:'https://example.org/complete'},{...item,url:'https://example.org/reviewed'},
    {...unpriced,url:'https://example.org/overflow',sold:'9999999.99'}
  ]});
  const [id,gap,ready,reviewed,overflow]=s.trial.rows.map(r=>r.id);
  act(s,'review',{id:reviewed});
  const before=structuredClone(s);
  for(const ids of [null,[],id,[id,id],[id,'unknown'],[id,gap],[id,ready],[id,reviewed],Array.from({length:31},(_,i)=>String(i))])
    assert.throws(()=>act(s,'estimate',{...terms,ids}),{status:400});
  for(const patch of [{confirmed:'true'},{confirmed:false},{note:'   too short   '},{note:'a'.repeat(161)},{note:'first line\nsecond'},
    {feesPct:'0.101'},{feesPct:true},{feesPct:''},{returnsPct:-1},{returnsPct:100.01},{returnsPct:NaN},
    {fixedFee:0.001},{fixedFee:null},{shipping:''},{shipping:-1},{ids:[id,overflow],feesPct:100}])
    assert.throws(()=>act(s,'estimate',{ids:[id],...terms,...patch}),{status:400});
  const body={...terms,ids:[id]};
  assert.throws(()=>act(s,'estimate',{...body,rev:s.rev-1}),{status:409});
  for(const time of [now-1,now+14*DAY]) assert.throws(()=>act(s,'estimate',body,{now:time}),/window/);
  assert.deepEqual(s,before);
  act(s,'estimate',{...body,feesPct:0,fixedFee:0,shipping:0,returnsPct:0});
  assert.equal(trial(s).rows[0].net,1000);
  assert.throws(()=>act(s,'estimate',body),/missing costs/);
});
test('edits preserve only active paper assumptions and invalidate charges tied to an old price',()=>{
  const s=act(fresh(),'start',{rows:[{...unpriced,estimate:{note:'forged'}}]});
  const id=s.trial.rows[0].id;
  assert.equal(s.trial.rows[0].estimate,undefined);
  act(s,'estimate',{...terms,ids:[id]});
  const edit={...item,replace:id,shipping:'2.75',fees:'2.80',returns:'0.25',notes:'Checked physical edition'};
  act(s,'add',edit);
  assert.deepEqual(s.trial.rows[0].estimate.fields,['fees','shipping','returns']);
  act(s,'add',{...edit,sold:21});
  assert.deepEqual(trial(s).rows[0].missing,['fees','returns']);
  assert.deepEqual(s.trial.rows[0].estimate.fields,['shipping']);
  act(s,'estimate',{...terms,ids:[id],shipping:9,note:'Revised sale assumptions'},{now:now+1});
  const row=trial(s).rows[0];
  assert.equal(row.shipping,275);
  assert.deepEqual(row.estimate.fields,['fees','returns']);
  assert.deepEqual(row.estimate.earlier[0].fields,['shipping']);
  assert.equal(row.estimate.earlier[0].note,terms.note);
  act(s,'add',{...edit,sold:21,fees:1,shipping:1,returns:0});
  assert.equal(s.trial.rows[0].estimate,undefined);
});
test('a confirmed estimate persists once across concurrent submissions and controller restart',async t=>{
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sy-trial-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const open=()=>createBusiness({root,operations:async()=>({}),roster:ctx.roster,clock:()=>now,
    readBody:async r=>JSON.stringify(r.body),respond:(res,code,data)=>({code,data})});
  const api=open();
  const {data}=await api({method:'POST',body:{type:'start',rev:0,rows:[unpriced]}});
  const body={type:'estimate',ids:[data.trial.rows[0].id],rev:data.rev,...terms};
  const replies=await Promise.all([api({method:'POST',body}),api({method:'POST',body})]);
  assert.deepEqual(replies.map(x=>x.code).sort(),[200,409]);
  const resumed=await open()({method:'GET'});
  assert.equal(resumed.data.rev,2);
  assert.equal(resumed.data.credits,0);
  assert.equal(resumed.data.trial.rows[0].stage,'ready');
  assert.equal(resumed.data.trial.rows[0].estimate.note,terms.note);
  assert.deepEqual(resumed.data.trial.ranks,[]);
});
test('mission credits require operator review of dated evidence from the assigned specialist',()=>{
  const s=fresh();
  const request={lane:'pod',tree:'research',agentId:'scout',tier:0,objective:'Compare three products'};
  assert.throws(()=>act(s,'plan',request),/Assign/);
  act(s,'staff',request);
  assert.throws(()=>act(s,'plan',{...request,tier:1}),/Unlock/);
  act(s,'plan',request);
  assert.throws(()=>act(s,'staff',{...request,lane:'affiliate'}),/release/);
  assert.throws(()=>act(s,'plan',request),/active/);
  const body={id:s.plans[0].id,reportId:'r',review:'Verified three prices.'};
  const r={id:'r',agentId:'scout',runId:'execution-1',at:now,result:'partial',evidence:[{kind:'citation',label:'example.org · 321'}]};
  for(const bad of [{at:now-1},{agentId:'agent'},{result:'blocked'},{evidence:[{kind:'artifact',label:'scorer.js'}]}])
    assert.throws(()=>act(s,'complete',body,{reports:[{...r,...bad}]}),/sourced/);
  act(s,'complete',body,{reports:[r]});
  const verified=[{id:'quest-1',runId:r.runId}];
  assert.throws(()=>act(s,'collect',{id:'quest-1'},{verified}),/already/);
  assert.deepEqual(view(s,now,{},verified).rewards,[]);
  assert.equal(s.credits,10);
  act(s,'plan',request);
  assert.throws(()=>act(s,'complete',{...body,id:s.plans.find(p=>!p.closed).id},{reports:[r]}),/already/);
  assert.throws(()=>act(s,'staff',{...request,rev:0}),/changed/);
});
test('finance reads private monthly rows only, recognizes marketing spend once, declines unsafe inputs',t=>{
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sy-accounts-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir=path.join(root,'agent','profit-ledger');
  assert.equal(readFinance(root,now).available,false);
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'rules.json'),JSON.stringify(rules));
  const file=path.join(dir,'ledger.db');
  const db=new DatabaseSync(file);
  db.exec("CREATE TABLE entries(id INTEGER,date TEXT,lane TEXT,platform TEXT,type TEXT,amount REAL,ref TEXT,campaign TEXT,estimated INTEGER)");
  for(const [i,[lane,type,amount]] of [['arbitrage','sale',50],['arbitrage','cogs',25],['marketing','ad_spend',5]].entries())
    db.prepare("INSERT INTO entries VALUES(?,'2026-12-03',?,'example',?,?,'private','secret',0)").run(i,lane,type,amount);
  db.close();
  const bytes=fs.readFileSync(file),finance=readFinance(root,now);
  assert.equal(finance.recordedNet,20);
  assert.equal(finance.lanes.find(x=>x.id==='arbitrage').spent,25);
  assert.equal(view(fresh(),now,finance,[]).finance.realized,null);
  const s=act(fresh(),'reconcile',{digest:finance.digest,confirmed:true},{finance});
  assert.equal(view(s,now,finance,[]).finance.realized,20);
  assert.equal(view(s,now,{...finance,digest:'changed'},[]).finance.realized,null);
  assert.equal(summarize([{lane:'arbitrage',estimated:1,type:'platform_fee',amount:2}],rules,'2026-12').eligible,false);
  assert.doesNotMatch(JSON.stringify(finance),/secret|private/);
  assert.deepEqual(fs.readFileSync(file),bytes);
  fs.renameSync(file,file+'.real');
  fs.symlinkSync(file+'.real',file);
  assert.equal(readFinance(root,now).available,false);
});
test('business writes survive controller recreation and serialize stale revisions',async t=>{
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sy-hq-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const open=()=>createBusiness({root,operations:async()=>({}),roster:ctx.roster,clock:()=>now,
    readBody:async r=>JSON.stringify(r.body),respond:(res,code,data)=>({code,data})});
  const api=open();
  const calls=await Promise.all([0,1].map(()=>api({method:'POST',body:{type:'start',rev:0}})));
  assert.deepEqual(calls.map(x=>x.code).sort(),[200,409]);
  const resumed=await open()({method:'GET'});
  assert.equal(resumed.data.trial.start,now);
  assert.equal(resumed.data.rev,1);
  const assignment={lane:'arbitrage',agentId:'scout',tree:'research',tier:0,objective:'Inspect pricing'};
  await api({method:'POST',body:{...assignment,type:'staff',rev:1}});
  await api({method:'POST',body:{...assignment,type:'plan',rev:2}});
  await api.dropAgent('scout');
  await api.dropAgent('scout');
  const {data}=await open()({method:'GET'});
  assert.equal(data.rev,4);
  assert.equal(data.plans[0].reason,'Agent removed');
  assert.equal(data.plans[0].closed,now);
  assert.deepEqual(data.staff,{});
  assert.equal(data.trial.start,now);
});
test('paper batch validates all rows before accepting any, strips review and outcome claims',()=>{
  const rows=Array.from({length:30},(_,i)=>({...item,url:'https://www.target.com/p/-/A-'+(1000+i),reviewed:now,outcome:{net:1000}}));
  const s=act(fresh(),'start',{rows:rows.slice(0,1)});
  assert.throws(()=>act(s,'import',{rows:[rows[1],{...item,url:'https://target.com/p/name/-/A-1000?ref=foo'}]}),/Duplicate/);
  assert.throws(()=>act(s,'import',{rows:[rows[1],null]}),/object/);
  assert.equal(s.trial.rows.length,1);
  act(s,'import',{rows:rows.slice(1)});
  assert.equal(s.trial.rows.length,30);
  assert.equal(s.credits,0);
  assert.equal(s.trial.rows[0].outcome,undefined);
  assert.deepEqual(rank(s.trial.rows),[]);
  assert.throws(()=>act(s,'import',{rows:[item]}),/30/);
});
test('manual chat finding needs this specialist, a recent run, dated public evidence and operator confirmation',()=>{
  const s=fresh(),request={lane:'pod',tree:'research',agentId:'scout',tier:0,objective:'Compare products'};
  act(s,'staff',request); act(s,'plan',request);
  const run={kind:'run',agentId:'scout',runId:'r1',execution:'succeeded',result:'unverified',at:now};
  const proof={runId:'r1',id:s.plans[0].id,seen:item.seen,url:'https://example.org/info?private=hidden',review:'Observed the posted unit price.',checked:true};
  for(const x of [{agentId:'agent'},{startedAt:now-1},{source:'routine'},{result:'blocked'},{execution:'failed'}])
    assert.throws(()=>act(s,'confirmFinding',proof,{timeline:[{...run,...x}]}),/dated/);
  for(const x of [{url:'http://localhost'},{seen:'2026-12-14'},{checked:false},{review:'OK'}])
    assert.throws(()=>act(s,'confirmFinding',{...proof,...x},{timeline:[run]}),/dated/);
  act(s,'confirmFinding',proof,{timeline:[run]});
  assert.equal(s.credits,10);
  assert.equal(s.plans[0].receipt.verifiedBy,'operator');
  assert.doesNotMatch(JSON.stringify(s), /private=hidden/);
});

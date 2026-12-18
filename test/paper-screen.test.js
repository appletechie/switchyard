'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {screen}=require('../shared/paper-screen');
const {accept,fresh,view}=require('../sidecar/business');
const {DAY,project}=require('../sidecar/business-trial');
const {targets}=require('../sidecar/paper-research');
const now=Date.UTC(2026,11,17,12);
const row={url:'https://example.org/item',title:'Sealed sample',category:'building',seen:'2026-12-17',ask:20,
  sold:24,soldAt:'2026-12-15',comp:'https://example.org/sold',quality:'limited'};
const confirm={checked:true,review:'Verified the same sealed set sold for $24.'};
function act(s,type,input={},at=now){
  return accept(s,{type,rev:s.rev,...input},{now:at,verified:[],jobs:[],reports:[],finance:{}});
}

test('model costs round per charge and never override explicit zeroes',()=>{
  const m=screen({sold:4825,ask:3399});
  assert.deepEqual([m.fees,m.shipping,m.returns,m.net,m.meets],[749,979,241,-1065,false]);
  assert.deepEqual(m.assumed,['fees','shipping','returns']);
  const free=screen({sold:10000,ask:8000,fees:0,returns:0,shipping:0,overhead:0,taxBps:0});
  assert.deepEqual(free.assumed,[]);
  assert.equal(free.maxBuy,8000);
  assert.equal(free.meets,true);
  assert.equal(screen({sold:100}).maxBuy,null);
  // $21 supports $16.80 in costs but even a free item costs $16.82 to sell.
  assert.equal(screen({sold:2100}).maxBuy,null);
  for(const input of [{sold:null},{sold:0},{sold:-1},{sold:0.1},{sold:100,shipping:-1},{sold:100,taxBps:10001}])
    assert.equal(screen(input),null);
});

test('maximum price is feasible at the exact cent and the next cent fails',()=>{
  for(const sold of [2200,3571,4825,4999,6500,999999999])for(const taxBps of [0,1,799,800,10000]){
    const {maxBuy}=screen({sold,taxBps});
    assert.ok(maxBuy>0);
    for(const ask of [maxBuy,maxBuy+1]){
      const {meets,net}=screen({sold,taxBps,ask});
      assert.equal(meets,net*5>=sold && net*4>=sold-net);
      assert.equal(meets,ask===maxBuy);
    }
  }
});

test('a confirmed exclusion needs a fresh, dated sale and a decisive cost floor',()=>{
  for(const patch of [{sold:25},{sold:50,fees:10},{quality:'unknown'},{comp:null},{soldAt:null},
    {soldAt:'2026-08-01'},{seen:'2026-12-10'},{ask:null},{sold:null}]){
    const s=act(fresh(),'start',{rows:[{...row,...patch}]});
    const id=s.trial.rows[0].id;
    assert.throws(()=>act(s,'pass',{id,...confirm}),/dated/);
    assert.equal(s.credits,0);
  }
  assert.throws(()=>act(fresh(),'start',{rows:[{...row,category:'constructor'}]}),/category/);
  const s=act(fresh(),'start',{rows:[{...row,pass:confirm,screen:{meets:true},canPass:false}]});
  const original=s.trial.rows[0], id=original.id;
  assert.equal(original.pass,undefined);
  assert.equal(original.screen,undefined);
  assert.equal(project(original,now).canPass,true);
  for(const bad of [{checked:'yes'},{review:'OK'}])
    assert.throws(()=>act(s,'pass',{id,...confirm,...bad}),/Confirm/);
  assert.throws(()=>act(s,'pass',{id,...confirm,rev:0}),/changed/);
  act(s,'pass',{id,...confirm});
  const t=view(s,now,{},[]).trial;
  assert.equal(t.rows[0].stage,'passed');
  assert.equal(t.rows[0].pass.reason,'price');
  assert.equal(t.rows[0].fees,null);
  assert.deepEqual(t.ranks,[]);
  assert.deepEqual(targets(s.trial,now),[]);
  for(const type of ['pass','outcome','review'])assert.throws(()=>act(s,type,{id,...confirm}),/passed/);
  assert.throws(()=>act(s,'add',{...row,replace:id}),/already/);
  act(s,'start',{rows:[row]},now+14*DAY);
  act(s,'pass',{id,...confirm},now+14*DAY);
  assert.equal(s.credits,10);
  assert.equal(view(s,now+14*DAY,{},[]).archives[0].passed[0].pass.review,confirm.review);
});

test('aged comparisons return to source review before new estimates, credit or ranking',()=>{
  const s=act(fresh(),'start',{rows:[{...row,fees:0,shipping:0,returns:0,soldAt:'2026-09-18'}]});
  const r=view(s,now,{},[]).trial.rows[0];
  assert.equal(r.stage,'sources');
  assert.equal(r.stale,true);
  assert.equal(r.screen,undefined);
  assert.throws(()=>act(s,'review',{id:r.id}),/current comparison/);
  assert.deepEqual(targets(s.trial,now)[0].fields,['sale']);
  assert.equal(s.credits,0);
});

test('sorting puts viable leads ahead of larger raw spreads with high known costs',()=>{
  const s=act(fresh(),'start',{rows:[
    {...row,ask:60,sold:115,shipping:50},
    {...row,url:'https://example.org/other',ask:15,sold:60}
  ]});
  const list=targets(s.trial,now);
  assert.equal(list[0].screen.meets,true);
  assert.equal(list[1].canPass,true);
  assert.ok(list[0].spread<list[1].spread);
});

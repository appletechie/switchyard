'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const dashboard = new vm.Script(readFileSync(join(__dirname,'../frontend/app/headquarters.js'),'utf8'));
const now = Date.UTC(2026, 11, 16);

// Run the real renderer and delegated controls against a read-only snapshot.
// Keep rendering separate from browser QA and the paper desk's own tests.
async function fixture(overrides={},trial=null){
  const operations={
    schemaVersion:1,at:now,active:[],timeline:[],loops:[],night:{},nextWork:[],workshop:[],
    localBrief:{},usage:{},reports:[],quests:[],queues:[],health:{},...overrides
  };
  const business={
    trial,staff:{},plans:[],trees:{},cosmetics:[],prices:{},rewards:[],archives:[],finance:{lanes:[]}
  };
  const nodes=new Map(),events={},calls=[],filters=[];
  const noop=()=>{};
  function element(key){
    if(!nodes.has(key))nodes.set(key,{
      dataset:{},classList:{add:noop,remove:noop,toggle:noop,contains:()=>true},
      insertAdjacentHTML:noop,setAttribute:noop,querySelectorAll:()=>[],querySelector:()=>null,
      focus:noop,contains:()=>false,addEventListener:noop,close:noop
    });
    return nodes.get(key);
  }
  const context={
    document:{body:element('body'),querySelector:element,querySelectorAll:()=>[],
      dispatchEvent:noop,addEventListener:(key,fn)=>{events[key]=fn;}},
    window:{dispatchEvent:noop,addEventListener:noop},location:{search:''},
    MutationObserver:class {observe(){}},CustomEvent:class {},Event:class {},URLSearchParams,
    setInterval:noop,setTimeout:noop,clearTimeout:noop,AbortSignal:{timeout:noop},
    U:{bus:{on:noop}},App:{agents:()=>[{id:'agent',name:'Scout <A>'}],agentName:()=> 'Scout <A>'},
    WorkspaceUI:{lookNow:()=>({backdrop:'foundry'}),openTerm:(...args)=>calls.push(args)},HarnessPicker:{},
    createPaperDesk:()=>({setFilter:(...args)=>filters.push(args),overview:()=>'',checks:()=>''}),
    fetch:async(path,init)=>{
      assert.equal(init.method,undefined);
      return {ok:true,json:async()=>({'/api/operations/status':operations,'/api/business':business,'/api/runtimes':{}})[path]};
    }
  };
  dashboard.runInNewContext(context);
  await new Promise(setImmediate);
  async function click(hq,id=''){
    await events.click({target:{closest:()=>({dataset:{hq,id}})}});
    await new Promise(setImmediate);
    assert.equal(element('#hq-notice').textContent,undefined);
  }
  return {click,calls,filters,html:id=>element('#hq-'+id).innerHTML};
}

test('the opportunity funnel keeps passes out of gaps and links to the right trial',async()=>{
  const trial={start:now,ranks:[{id:'r'}],rows:[
    {stage:'sources',missing:['sold']},
    {stage:'costs',missing:['fees'],screen:{meets:false}},
    {stage:'notes',missing:['notes']},
    {stage:'reviewed',reviewed:now,missing:[]},
    {stage:'passed',pass:{at:now},missing:['fees'],screen:{meets:false}}
  ]};
  const ui=await fixture({},trial);
  assert.match(ui.html('strip'),/<strong>3<\/strong><span class="hq-sub">trial gaps/);
  await ui.click('issues');
  assert.match(ui.html('inspector'),/5 listings · 3 open/);
  await ui.click('page','Missions');
  assert.match(ui.html('page'),/1 below target/);
  for(const stage of ['sources','costs','ready','ranked','passed']){
    assert.match(ui.html('page'),new RegExp('data-hq="stage" data-id="'+stage+'"[^>]*><span>[^<]+</span><strong>1</strong>'));
  }
  await ui.click('stage','passed');
  assert.deepEqual(ui.filters,[['passed',now]]);
  assert.match(ui.html('page'),/Realized profit/);
});

test('agent metrics count each recent run once, excluding decisions and other agents',async()=>{
  const run={at:now,agentId:'agent',kind:'run',runId:'one',result:'partial',execution:'succeeded'};
  const ui=await fixture({timeline:[
    {...run,kind:'decision',result:'blocked'},run,{...run,kind:'routine'},
    {...run,runId:'two',kind:'routine',result:'verified'},
    {...run,runId:'three',result:'blocked',at:now-86400001},
    {...run,runId:'four',result:'blocked',agentId:'other'},
    {...run,runId:'five',result:undefined}
  ]});
  await ui.click('page','Team');
  assert.match(ui.html('page'),/Scout &lt;A&gt;/);
  assert.doesNotMatch(ui.html('page'),/Scout <A>/);
  assert.deepEqual(Array.from(ui.html('page').matchAll(/<dd>(\d+)<\/dd>/g),m=>Number(m[1])),[1,1,0,1]);
  await ui.click('select','agent');
  assert.match(ui.html('inspector'),/Last 24h · timeline sample/);
  const partial=await fixture({unavailable:['runs']});
  await partial.click('page','Team');
  assert.match(partial.html('page'),/Recent run data unavailable/);
});

test('blocked agents and constrained shifts link to manual controls only',async()=>{
  const ui=await fixture({loops:[{agentId:'agent',state:'paused',reason:'Missing evidence'}],
    constraints:[{active:true,id:'budget',label:'Budget exhausted'},{active:false,id:'posture',label:'Inactive'}]});
  await ui.click('issues');
  assert.match(ui.html('inspector'),/Budget exhausted/);
  assert.doesNotMatch(ui.html('inspector'),/data-id="autonomy"/);
  assert.match(ui.html('inspector'),/data-hq="settings" data-id="budget"/);
  await ui.click('select','agent');
  assert.match(ui.html('inspector'),/Missing evidence/);
  assert.match(ui.html('inspector'),/data-hq="term" data-id="loops"/);
  assert.deepEqual(ui.calls,[]);
  await ui.click('term','loops');
  await ui.click('settings','budget');
  assert.deepEqual(ui.calls,[['loops'],['settings','budget']]);
});

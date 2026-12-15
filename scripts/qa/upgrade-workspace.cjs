'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {SidecarFixture}=require('../../test/helpers/sidecar-fixture');
// Supply a trusted prior checkout with its own installed dependencies.
// Every boot uses the same disposable profile, isolated by SidecarFixture.
if(!process.argv[2]) throw Error('Pass the prior Switchyard checkout directory.');
const previous=path.resolve(process.argv[2],'sidecar/index.js');
fs.accessSync(previous,fs.constants.R_OK);
const f=SidecarFixture.create(), current=f.entry;
if(fs.realpathSync(current)===fs.realpathSync(previous))throw Error('Use two distinct checkouts.');
const write=(file,data)=>fs.writeFileSync(path.join(f.workspace,file),JSON.stringify(data));
const read=(file)=>JSON.parse(fs.readFileSync(path.join(f.workspace,file),'utf8'));
const check=async(method,route,b)=>{let r=await f.json(method,'/api/'+route,b);assert.equal(r.status,200,route);return r.body};
const rows=Array.from({length:30},(_,i)=>({url:'https://example.org/item/'+i,title:'Synthetic listing '+i,seen:new Date().toISOString().slice(0,10),ask:'10.99'}));
(async()=>{
  try{
    write('agent.roster.json',{version:1,updatedAt:Date.now(),agents:['agent','scout'].map(agentId=>({agentId,name:agentId,system:'Disposable migration test',approvalMode:'ask'}))});
    write('cron.jobs.json',{version:1,jobs:[{id:'recovery-check',name:'Paused sample',enabled:false,state:'paused',schedule:'every 1h',agentId:'scout',prompt:'Synthetic'}]});
    fs.mkdirSync(path.join(f.workspace,'transcript-history-v2'),{recursive:true});
    write('transcript-history-v2/test.jsonl',{role:'user',text:'Synthetic, preserve this'});
    for(const [i,app] of [previous,current,previous,current].entries()){
      f.entry=app;await f.start();
      const jobs=(await check('GET','cron')).jobs;
      assert.ok(jobs.some(x=>x.id==='recovery-check'&&!x.enabled));
      assert.ok(read('agent.roster.json').agents.some(a=>a.agentId==='scout'));
      assert.equal(read('transcript-history-v2/test.jsonl').text,'Synthetic, preserve this');
      if(i===1){
        const t=await check('POST','business',{type:'start',rows,rev:0});
        assert.equal(t.trial.rows.length,30);
        assert.equal(t.trial.ranks.length,0);
        await check('POST','business',{type:'staff',agentId:'scout',lane:'arbitrage',rev:1});
        const reg=await check('POST','runtimes/assign',{agentId:'scout',createdAt:1,runtime:'switchyard',model:''});
        assert.ok(reg.revision);
      }
      if(i===3){
        let b=await check('GET','business');
        assert.equal(b.trial.rows.length,30);
        assert.equal(b.rev,2);assert.equal(b.credits,0);assert.equal(b.staff.scout,'arbitrage');
        assert.equal((await check('GET','runtimes')).assignments.length,1);
        assert.equal((await check('GET','operations/status')).schemaVersion,1);
      }
      console.log(['Baseline boot','Alpha upgrade','Rollback','Second upgrade'][i],'PASS');
      await f.stop();
    }
  }finally{await f.dispose()}
})().catch(e=>{console.error(e.message.slice(0,180));process.exitCode=1})

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
function fixture({job:patch={},order:orderPatch={},authorized=true,lookupError=false,sendOk=true}={}) {
  const job={id:569,customer:'Kingdom Support Services',mo_number:'Chadd Webb',po_number:'3116748',facility_name:'Warwick',contact_name:'Ian Wormser',service_type:'Delivery',vehicle:'BMW X3',complete:true,...patch};
  const order={id:265,mo_number:'Order name',completion_notification_sent_at:null,...orderPatch};
  const updates=[],emails=[];
  const admin={from(table){return {select(){return this},eq(){return this},single:async()=>({data:job}),maybeSingle:async()=>({data:order,error:lookupError?{message:'failed'}:null}),update(data){updates.push({table,data});return this},then(resolve){resolve({})}}}};
  function load(file) {
    const filename=path.resolve(__dirname,'..',file),mod=new Module(filename,module);mod.paths=module.paths;
    mod.require=id=>id==='@/lib/supabase/admin'?{createAdminClient:()=>admin,requireApiUser:async()=>authorized?{id:'staff'}:null}:id.startsWith('@/')?load(id.slice(2)+'.ts'):require(id);
    mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,filename);return mod.exports;
  }
  const route=load('app/api/notifications/job-completed/route.ts');
  return {emails,updates,async send(mode) {
    const originalFetch=global.fetch,originalKey=process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY='TEST_ONLY';global.fetch=async(url,init)=>{emails.push({url,payload:JSON.parse(init.body)});return {ok:sendOk,json:async()=>sendOk?{id:'test'}:{message:'provider failed'}}};
    try{return await route.POST(new Request('https://example.test',{method:'POST',body:JSON.stringify({jobId:569,mode})}))}
    finally{global.fetch=originalFetch;if(originalKey===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=originalKey}
  }};
}
test('delivery prominently identifies the person from MO, not the facility contact',async()=>{
  const f=fixture();assert.equal((await f.send()).status,200);
  const {payload}=f.emails[0];assert.match(payload.subject,/DELIVERED.*For \/ MO: Chadd Webb.*3116748/);
  assert.match(payload.html,/For \/ MO Number \/ Description:[\s\S]*Chadd Webb/);
  assert.match(payload.html,/Facility:<\/strong> Warwick/);assert.match(payload.html,/Facility contact:<\/strong> Ian Wormser/);
  assert.match(payload.text,/For \/ MO Number \/ Description: Chadd Webb/);
  assert.equal(f.updates[0].table,'customer_orders');assert.ok(f.updates[0].data.completion_notification_sent_at);
});
test('delivery falls back to linked order MO, preserves numeric MO, and never invents a name from contact',async()=>{
  for(const [mo,orderMo,expected] of [['','Chad Webb','Chad Webb'],['00906600','Other','00906600'],[null,null,'Not provided']]) {
    const f=fixture({job:{mo_number:mo},order:{mo_number:orderMo}});await f.send();
    assert.ok(f.emails[0].payload.subject.includes(`For / MO: ${expected}`));assert.ok(!f.emails[0].payload.subject.includes('Ian Wormser'));
  }
});
test('dynamic name, facility and contact values are escaped and subject stays one line',async()=>{
  const f=fixture({job:{mo_number:'<Chad & Webb>\nName',facility_name:'<script>',contact_name:'"Contact"'}});await f.send();
  const {html,subject}=f.emails[0].payload;assert.match(html,/&lt;Chad &amp; Webb&gt;/);assert.match(html,/&lt;script&gt;/);assert.match(html,/&quot;Contact&quot;/);assert.doesNotMatch(subject,/[\r\n]/);
});
test('installation and pickup retain completion wording; HPR delivery retains HPR recipient routing',async()=>{
  for(const service_type of ['Installed','Pickup']){const f=fixture({job:{service_type}});await f.send();assert.match(f.emails[0].payload.subject,/^COMPLETED/);assert.doesNotMatch(f.emails[0].payload.html,/tires delivered/)}
  const f=fixture({job:{customer:'HPR'}});await f.send();assert.match(f.emails[0].payload.html,/HPR tires delivered/);assert.deepEqual(f.emails[0].payload.to,[process.env.HPR_NOTIFICATION_EMAIL||'HPRVM.US@jw.org']);
});
test('authorization, unfinished jobs, duplicate guard and lookup failures prevent any outgoing email',async()=>{
  for(const options of [{authorized:false},{job:{complete:false}},{order:{completion_notification_sent_at:'2026-12-08'}},{lookupError:true}]){
    const f=fixture(options);await f.send();assert.equal(f.emails.length,0);assert.equal(f.updates.length,0);
  }
  const f=fixture({sendOk:false});assert.equal((await f.send()).status,502);assert.equal(f.updates.length,0);
});

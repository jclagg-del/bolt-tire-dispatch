const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript'), React = require('react');
function load(file, stubs={}) {
  const filename=path.resolve(__dirname,'..',file), mod=new Module(filename,module); mod.paths=module.paths;
  mod.require=id=>Object.hasOwn(stubs,id)?stubs[id]:id.startsWith('@/')?load(id.slice(2)+(fs.existsSync(path.resolve(__dirname,'..',id.slice(2)+'.ts'))?'.ts':'.tsx'),stubs):require(id);
  mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,filename);return mod.exports;
}
function nodes(tree) { if(!tree||typeof tree!=='object')return [];if(Array.isArray(tree))return tree.flatMap(nodes);return [tree,...nodes(tree.props?.children)]; }
const {jobBillingSection:section,invoiceActionBlockReason:block}=load('lib/job-billing.ts');
test('paid completed jobs belong only to Paid, independently of completion job_status',()=>{
  for(const job_status of ['completed','paid','scheduled','billed',null]) {
    assert.equal(section({complete:true,payment_status:'paid',job_status}),'paid');
    assert.equal(section({complete:false,payment_status:'paid',job_status}),'paid');
  }
});
test('partial/pending/unpaid jobs are not paid and linked invoices never reenter Ready to bill',()=>{
  for(const payment_status of ['unpaid','partial','pending','refunded',null]) {
    assert.equal(section({complete:true,payment_status}),'ready');
    assert.equal(section({complete:false,payment_status}),null);
    assert.equal(section({complete:true,payment_status,quickbooks_invoice_id:'123',job_status:'completed'}),'billed');
    assert.equal(section({complete:true,payment_status,invoice_number:'456'}),'billed');
  }
  assert.equal(section({complete:true,payment_status:'unpaid',job_status:'paid',quickbooks_balance:0}),'ready');
  assert.equal(section({complete:true,payment_status:'paid',archived:true}),null);
});
function harness(options={}) {
  const values=[];let cursor=0,tree,created=0;const requests=[];
  const hooks={...React,useRef(initial){const i=cursor++;return values[i] ||= {current:initial}},useState(initial){const i=cursor++;if(!(i in values))values[i]=initial;return [values[i],v=>{values[i]=v}]}};
  const Button=load('components/JobInvoiceButton.tsx',{react:hooks,'@/lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:options.noSession?null:{access_token:'TEST'}}})}}},'@/components/QuickBooksInvoicePreview':{__esModule:true,default:'preview'}}).default;
  const original=global.fetch;
  global.fetch=async(url,init)=>{requests.push({url,init});if(options.wait)await options.wait;if(options.networkError)throw Error('Network failed');return {ok:options.ok!==false,status:options.status||200,json:async()=>options.result||{invoice:{Id:'QB-123',DocNumber:'123'}}}};
  const render=()=>{cursor=0;tree=Button({job:{id:123,complete:true,...options.job},disabledReason:options.disabledReason,onCreated:async()=>{created++}});return tree};
  return {render,requests,get created(){return created},find:predicate=>nodes(tree).find(predicate),button:()=>nodes(tree).find(n=>n.type==='button'),confirm:()=>nodes(tree).find(n=>n.type==='button'&&n.props.children==='Create invoice in QuickBooks'),restore(){global.fetch=original}};
}
test('job invoice requires saved changes, and paid jobs direct staff to receipts',()=>{
  assert.match(block({complete:true,payment_status:'paid'}),/receipt/);
  for(const options of [{job:{payment_status:'paid'}},{job:{invoice_number:'123'}},{disabledReason:'Save Changes before creating an invoice'}]) {
    const h=harness(options);try{h.render();assert.equal(h.button().props.disabled,true);assert.equal(h.requests.length,0);}finally{h.restore()}
  }
});
test('unfinished job enables Create invoice and opens confirmation without completing the job',()=>{
  const h=harness({job:{complete:false}});try{
    h.render();assert.equal(h.button().props.disabled,false);h.button().props.onClick();h.render();assert.ok(h.confirm());assert.equal(h.requests.length,0);
  }finally{h.restore()}
});
test('confirmation is required; double click creates only once with the authenticated job ID',async()=>{
  let release;const wait=new Promise(r=>release=r),h=harness({wait});
  try {
    h.render();let stopped=false;h.render().props.onClick({stopPropagation(){stopped=true}});assert.equal(stopped,true);
    await h.button().props.onClick();assert.equal(h.requests.length,0);h.render();
    const click=h.confirm().props.onClick,first=click();await click();await new Promise(r=>setImmediate(r));
    assert.equal(h.requests.length,1);assert.equal(h.requests[0].init.headers.Authorization,'Bearer TEST');assert.deepEqual(JSON.parse(h.requests[0].init.body),{jobId:123});
    release();await first;h.render();assert.equal(h.created,1);assert.equal(h.button().props.children,'View invoice');assert.ok(h.find(n=>n.type==='preview'));
  } finally {release();h.restore()}
});
test('installation choice is requested before retry, preserving the job price payload',async()=>{
  const opts={ok:false,status:422,result:{code:'INSTALLATION_ITEM_REQUIRED',installationItems:[{id:'install',name:'Passenger installation'}]}};
  const h=harness(opts);try{
    h.render();h.button().props.onClick();h.render();await h.confirm().props.onClick();h.render();assert.equal(h.confirm().props.disabled,true);assert.equal(h.created,0);
    h.find(n=>n.type==='select').props.onChange({target:{value:'install'}});opts.ok=true;opts.result={invoice:{Id:'QB-123'}};h.render();await h.confirm().props.onClick();
    assert.deepEqual(JSON.parse(h.requests[1].init.body),{jobId:123,installationItemId:'install'});assert.equal(h.created,1);
  }finally{h.restore()}
});
test('existing invoice is read only, and ambiguous network errors block blind retries',async()=>{
  const linked=harness({job:{quickbooks_invoice_id:'QB-123'}});try{linked.render();await linked.button().props.onClick();assert.equal(linked.requests[0].init.method,'GET');assert.equal(linked.created,0)}finally{linked.restore()}
  for(const opts of [{networkError:true},{ok:false,status:500,result:{error:'Save failed'}},{noSession:true}]) {
    const h=harness(opts);try{h.render();h.button().props.onClick();h.render();await h.confirm().props.onClick();h.render();assert.equal(h.created,0);assert.ok(h.find(n=>n.props?.role==='alert'));if(!opts.noSession)assert.equal(h.confirm().props.disabled,true);else assert.equal(h.requests.length,0)}finally{h.restore()}
  }
});
test('all job card surfaces expose the action and the editor protects unsaved changes',()=>{
  for(const file of ['app/jobs/page.tsx','app/jobs/[id]/page.tsx','app/completed/page.tsx'])assert.match(fs.readFileSync(path.resolve(__dirname,'..',file),'utf8'),/<JobInvoiceButton/);
  const detail=fs.readFileSync(path.resolve(__dirname,'../app/jobs/[id]/page.tsx'),'utf8');
  assert.match(detail,/JSON.stringify\(form\) !== JSON.stringify\(savedForm\)/);
  assert.match(detail,/<fieldset disabled=\{invoicing\}/);
});

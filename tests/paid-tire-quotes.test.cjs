const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function load(file,stubs={}) {
 const filename=path.resolve(__dirname,'..',file),mod=new Module(filename,module);mod.paths=module.paths;
 mod.require=id=>Object.hasOwn(stubs,id)?stubs[id]:id.startsWith('@/')?load(id.slice(2)+'.ts',stubs):require(id);
 mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,filename);return mod.exports;
}
const quote=(id,extra={})=>({id,quote_number:77,customer:'Paid customer',payment_status:'paid',converted_job_id:null,amount_paid:1646.01,requested_date:'2026-12-10',requested_time:null,...extra});
function fixture(tables,failTable) {
 const queries=[];
 const supabase={from(table){let rows=tables[table]||[];const filters=[];let range;
   const q={select(fields){queries.push({table,fields,filters});return q},eq(k,v){filters.push(['eq',k,v]);rows=rows.filter(r=>r[k]===v);return q},is(k,v){filters.push(['is',k,v]);rows=rows.filter(r=>r[k]===v);return q},in(k,values){rows=rows.filter(r=>values.includes(r[k]));return q},order(){return q},range(a,b){range=[a,b];return q},then(resolve){resolve(failTable===table?{error:{message:'Query failed'}}:{data:range?rows.slice(range[0],range[1]+1):rows})}};return q;
 }};
 return {queries,fetch:load('lib/paid-tire-quotes.ts',{'@/lib/supabase':{supabase}}).fetchPaidTireQuotes};
}
test('includes paid quote 77 with no conversion or appointment time, not unpaid/pending/refunded/converted',async()=>{
 const f=fixture({quotes:[quote('q77'),quote('unpaid',{payment_status:'unpaid'}),quote('pending',{payment_status:'pending'}),quote('refund',{payment_status:'refunded'}),quote('converted',{converted_job_id:12})]});
 assert.deepEqual((await f.fetch()).map(q=>q.id),['q77']);
 assert.deepEqual(f.queries[0].filters,[['eq','payment_status','paid'],['is','converted_job_id',null]]);
});
test('linked jobs cannot double count or revive an ordered/archived purchase',async()=>{
 const f=fixture({quotes:[quote('open'),quote('ordered'),quote('archived'),quote('q77')],jobs:[{source_quote_id:'open'},{source_quote_id:'ordered',tires_ordered:true},{source_quote_id:'archived',archived:true}]});
 assert.deepEqual((await f.fetch()).map(q=>q.id),['q77']);
});
test('pending organization order links to Orders; ordered, approved and cancelled requests are excluded',async()=>{
 const ids=['pending','ordered','approved','cancelled'];
 const f=fixture({quotes:ids.map(id=>quote(id)),customer_orders:ids.map((id,i)=>({id:i+1,source_quote_id:id,tires_ordered:id==='ordered',approved_job_id:id==='approved'?8:null,order_status:id==='cancelled'?'cancelled':'new'}))});
 const rows=await f.fetch();assert.equal(rows.length,1);assert.equal(rows[0].orderId,1);
});
test('pagination includes quotes beyond the first page and lookup failures never report an empty success',async()=>{
 const f=fixture({quotes:Array.from({length:201},(_,i)=>quote('q'+i,{quote_number:i}))});assert.equal((await f.fetch()).length,201);
 for(const table of ['quotes','jobs','customer_orders'])await assert.rejects(fixture({quotes:[quote('q77')]},table).fetch(),/Query failed/);
});
test('queue displays quote number, paid amount, requested date, missing time and a usable quote link',()=>{
 const states=[[quote('q77')],false,''];let i=0;
 const Component=load('components/PaidTireQuotes.tsx',{
   react:{...React,useEffect(){},useState:()=>[states[i++],()=>{}]},
   'next/link':{__esModule:true,default:({children,...props})=>React.createElement('a',props,children)},
   '@/lib/paid-tire-quotes':{fetchPaidTireQuotes:async()=>[]}
 }).default;
 const html=renderToStaticMarkup(React.createElement(Component,{search:'77'}));
 for(const text of ['Quote #77','1646.01','2026-12-10','Time not selected','href="/quotes/q77"'])assert.ok(html.includes(text),text);
});
test('dashboard and job queue use the same reader, and converting records the queue link',()=>{
 const dashboard=fs.readFileSync(path.resolve(__dirname,'../app/page.tsx'),'utf8');
 assert.match(dashboard,/await fetchPaidTireQuotes\(\)/);assert.match(dashboard,/\(count \|\| 0\) \+ quotes.length/);
 const detail=fs.readFileSync(path.resolve(__dirname,'../app/quotes/[id]/page.tsx'),'utf8');
 assert.match(detail,/source_quote_id: quote.id/);assert.match(detail,/tires_ordered: false/);assert.match(detail,/archived: false/);
});

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
function load(file){const m=new Module(file,module);m.paths=module.paths;m.require=id=>id.startsWith('.')?load(path.resolve(path.dirname(file),id+'.ts')):require(id);m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);return m.exports}
const {defaultTireSupplier}=load(path.resolve(__dirname,'../lib/tire-supplier-default.ts'));
const offer=(supplier,cost,local,transfer=0,nationwide=0)=>({id:supplier+'-continental',supplier,cost,availability:{local,localPlus:transfer,nationwide}});

test('cheaper local Continental wins regardless of which supplier card appears first',()=>{
  const atd=offer('ATD',300,4),usaf=offer('USAF',320,0,12,60);
  for(const rows of [[usaf,atd],[atd,usaf]])assert.equal(defaultTireSupplier(rows,4),atd);
});
test('lowest FET-inclusive cost wins among suppliers with enough local stock, without supplier bias',()=>{
  const atd=offer('ATD',350,8),usaf={...offer('USAF',340,4),baseCost:300,fet:40};
  assert.equal(defaultTireSupplier([atd,usaf],4),usaf);
  const cheaperAtd={...atd,cost:330,baseCost:325,fet:5};
  assert.equal(defaultTireSupplier([usaf,cheaperAtd],4),cheaperAtd);
});
test('local full quantity takes priority over cheaper transfer stock; partial local stock is not a full order',()=>{
  const atd=offer('ATD',300,2,20,40),usaf=offer('USAF',310,4);
  assert.equal(defaultTireSupplier([atd,usaf],4),usaf);
  assert.equal(defaultTireSupplier([atd,usaf],2),atd);
  assert.equal(defaultTireSupplier([offer('ATD',400,4),offer('USAF',200,0,10,20)],4).supplier,'ATD');
});
test('if no supplier can fill locally, available full quantity wins before partial or zero stock, then cost',()=>{
  const partial=offer('ATD',100,1),available=offer('USAF',300,0,4,4);
  assert.equal(defaultTireSupplier([partial,available],4),available);
  assert.equal(defaultTireSupplier([offer('ATD',250,0,4,8),available],4).supplier,'ATD');
  assert.equal(defaultTireSupplier([offer('USAF',50,0),partial],4),partial);
});
test('unpriced, invalid cost and QA/unsupported offers cannot become automatic purchase defaults',()=>{
  const good=offer('ATD',300,4);
  for(const cost of [undefined,null,0,-1,NaN,Infinity])assert.equal(defaultTireSupplier([offer('USAF',cost,100),good],4),good);
  assert.equal(defaultTireSupplier([{...offer('USAF',1,100),qaOnly:true},offer('NTW',1,100),good],4),good);
  assert.equal(defaultTireSupplier([],4),undefined);
  assert.equal(defaultTireSupplier([good],0),undefined);
});
test('ranking does not mutate offers or prices, treats malformed stock as unknown, and ties are stable',()=>{
  const atd=offer('ATD',300,4),usaf=offer('USAF',300,4),rows=[usaf,atd],before=JSON.stringify(rows);
  assert.equal(defaultTireSupplier(rows,4),defaultTireSupplier([...rows].reverse(),4));
  assert.equal(JSON.stringify(rows),before);
  assert.equal(defaultTireSupplier([offer('USAF',1,Infinity),atd],4),atd);
});
test('manual and saved quote suppliers retain priority; selected offer is passed to purchase and quantity is axle-aware',()=>{
  const source=fs.readFileSync(path.resolve(__dirname,'../components/TireShoppingBeta.tsx'),'utf8');
  const line=source.split('\n').find(line=>line.includes('const offer = priced.find'));
  assert.ok(line.indexOf('draft?.offerId') < line.indexOf('defaultTireSupplier'));
  assert.ok(line.indexOf('quoted &&') < line.indexOf('defaultTireSupplier'));
  assert.match(line,/defaultTireSupplier\(priced, staggered \? 2 : quantity\)/);
  assert.match(source,/withQuotePrice\(\{ \.\.\.offer,/);
  assert.match(source,/orderSelectedTire\(display, staggered \? 2 : quantity\)/);
});

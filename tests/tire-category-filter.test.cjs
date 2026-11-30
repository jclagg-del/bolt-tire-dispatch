const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),Module=require('node:module'),ts=require('typescript');
const mod=new Module(__filename,module);
mod._compile(ts.transpileModule(fs.readFileSync(require.resolve('../lib/tire-category-filter.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,__filename);
const {tireCategories,tireCategoryLabel,matchesTireCategory}=mod.exports;
const options=values=>tireCategories(values.map(category=>({category})));

test('screenshot categories combine spelling duplicates into one consistent sorted option',()=>{
  assert.deepEqual(options(['All-Season','All Season','All-Weather','Winter','All Weather','Summer','passenger tires','Highway Terrain(H/T)','PASSENGER/CUV/SUV']),
    ['All','All-Season','All-Weather','Highway Terrain (H/T)','Passenger / CUV / SUV','Summer','Winter']);
});
test('all supplier aliases remain visible when the canonical category is selected',()=>{
  for(const [label,variants] of Object.entries({
    'All-Season':['All Season','ALL-SEASON',' all  season ','All–Season','AllSeason'],
    'All-Weather':['All Weather','ALL-WEATHER','All‑Weather'],
    'All-Terrain (A/T)':['All Terrain','All-Terrain (A/T)','A/T'],
    'Mud-Terrain (M/T)':['Mud Terrain','Mud-Terrain(M/T)','M/T'],
    'Highway Terrain (H/T)':['Highway','Highway Terrain(H/T)','H/T'],
    'Passenger / CUV / SUV':['passenger tires','PASSENGER/CUV/SUV'],
  }))for(const value of variants){assert.equal(tireCategoryLabel(value),label);assert.equal(matchesTireCategory(value,label),true);assert.equal(matchesTireCategory(label,value),true)}
});
test('real classifications and specializations stay separate, with no invented LT or snow capability',()=>{
  const categories=['All-Season','All-Weather','Winter','Summer','Performance All-Season','Touring All-Season','Light Truck','passenger tires'];
  assert.equal(options(categories).length,categories.length+1);
  for(const value of categories.filter(v=>v!=='All-Season'))assert.equal(matchesTireCategory(value,'All-Season'),false);
  assert.equal(matchesTireCategory('XL','Light Truck'),false);
  const rows=[{category:'all season',snowRated:false,cost:123,size:'2155517',loadRange:'XL'}],snapshot=JSON.stringify(rows);
  tireCategories(rows);assert.equal(JSON.stringify(rows),snapshot);
});
test('unknown and empty labels do not clutter options; All still includes uncategorized tires',()=>{
  assert.deepEqual(options([null,undefined,'',' ','Unknown','N/A','All','Industrial Tires','industrial tires','Industrial   Tires']),['All','Industrial Tires']);
  for(const value of [null,'','unrecognized supplier category'])assert.equal(matchesTireCategory(value,'All'),true);
  assert.equal(matchesTireCategory(null,'All-Season'),false);
  assert.deepEqual(options([]),['All']);
});
test('shared staff/public shop builds and matches the same normalized categories, including resumed sessions',()=>{
  const source=fs.readFileSync(require.resolve('../components/TireShoppingBeta.tsx'),'utf8');
  assert.match(source,/tireCategories\(products\)/);
  assert.match(source,/matchesTireCategory\(tire\.category, category\)/);
  assert.match(source,/setCategory\(tireCategoryLabel\(saved\.category\) \|\| "All"\)/);
  assert.doesNotMatch(source,/tire\.category === category|new Set\(products\.map\(\(item\) => item\.category\)/);
});

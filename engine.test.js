const test = require('node:test')
const assert = require('node:assert/strict')
const compare = require('./engine')
const {spawnSync} = require('node:child_process')
for (const [name,a,b,expected] of [
  ['ignore values',{x:2},{x:4},[]],
  ['nested removal',{x:[{id:1}]},{x:[{}]},['Breaking']],
  ['nullable',1,null,['Breaking']],
  ['empty array',[],[1],['Review']],
  ['reordering',[1,'a'],['b',2],[]],
  ['union narrowing',[1,false],[1],['Review']],
  ['union widening',[1],[1,false],['Breaking']],
  ['new field',{}, {x:1},['Added']],
  ['prototype key', JSON.parse('{"__proto__":1}'),{},['Breaking']]
]) test(name,()=>assert.deepEqual(compare(a,b).map(c=>c.risk),expected))
test('quoted paths',()=>assert.equal(compare({}, {'a.b':1})[0].path,'$["a.b"]'))
test('depth limit',()=>assert.throws(()=>compare(JSON.parse('['.repeat(151)+'0'+']'.repeat(151)),[])))
test('CLI exit codes',()=>{
  const run = file=>spawnSync(process.execPath,['cli.js','examples/v1.json',file]).status
  assert.equal(run('examples/v1.json'),0)
  assert.equal(run('examples/v2.json'),1)
  assert.equal(run('cli.js'),2)
})
test('CLI can fail on added fields without changing its JSON report', t=>{
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shapelens-cli-'))
  t.after(()=>fs.rmSync(dir, {recursive:true, force:true}))
  const baseline = path.join(dir, 'before.json')
  const candidate = path.join(dir, 'after.json')
  fs.writeFileSync(baseline, '{"id":1}')
  fs.writeFileSync(candidate, '{"id":1,"name":"test"}')
  const run = (...args)=>spawnSync(process.execPath, ['cli.js', ...args], {encoding:'utf8'})
  const normal = run(baseline, candidate)
  const strict = run('--fail-on-added', baseline, candidate)
  assert.equal(normal.status, 0)
  assert.equal(strict.status, 1)
  assert.deepEqual(JSON.parse(normal.stdout).map(c=>c.risk), ['Added'])
  assert.equal(strict.stdout, normal.stdout)
  assert.equal(strict.stderr, '')
  assert.equal(run('--fail-on-added', baseline, baseline).status, 0)
  assert.equal(run('--fail-on-added', candidate, baseline).status, 1)
  const invalid = run('--fail-on-added', baseline)
  assert.equal(invalid.status, 2)
  assert.match(invalid.stderr, /Usage: .*\[--fail-on-added\]/)
})

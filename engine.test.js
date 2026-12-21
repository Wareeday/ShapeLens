const test = require('node:test')
const assert = require('node:assert/strict')
const compare = require('./engine')
const {spawnSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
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
for (const [name,a,b,path,before,after] of [
  ['object to array',{a:{x:1}},{a:[1]},'$.a','object','array'],
  ['array to object',{a:[1]},{a:{x:1}},'$.a','array','object'],
  ['root container',{x:1},[1],'$','object','array'],
  ['root primitive','x',1,'$','string','number'],
  ['nested array elements',[[1]],[['x']],'$[][]','number','string']
]) test(name,()=>{
  assert.deepEqual(compare(a,b),[{path,risk:'Breaking',reason:'Type changed',before,after}])
})
test('quoted paths',()=>assert.equal(compare({}, {'a.b':1})[0].path,'$["a.b"]'))
test('depth limit',()=>assert.throws(()=>compare(JSON.parse('['.repeat(151)+'0'+']'.repeat(151)),[])))
test('CLI exit codes',()=>{
  const run = file=>spawnSync(process.execPath,['cli.js','examples/v1.json',file]).status
  assert.equal(run('examples/v1.json'),0)
  assert.equal(run('examples/v2.json'),1)
  assert.equal(run('cli.js'),2)
})
test('CLI accepts one leading UTF-8 BOM in either input',()=>{
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shapelens-'))
  const baseline = path.join(directory, 'baseline.json')
  const candidate = path.join(directory, 'candidate.json')
  const run = () => spawnSync(process.execPath, ['cli.js', baseline, candidate], {encoding: 'utf8'})
  try {
    fs.writeFileSync(baseline, '\uFEFF{"x":1}')
    fs.writeFileSync(candidate, '{"x":1}')
    const same = run()
    assert.equal(same.status, 0)
    assert.deepEqual(JSON.parse(same.stdout), [])

    fs.writeFileSync(baseline, '{"x":1}')
    fs.writeFileSync(candidate, '\uFEFF{"\uFEFFx":1}')
    const changed = run()
    assert.equal(changed.status, 1)
    assert.deepEqual(JSON.parse(changed.stdout), compare({x:1}, {'\uFEFFx':1}))

    fs.writeFileSync(candidate, '\uFEFF\uFEFF{}')
    const invalid = run()
    assert.equal(invalid.status, 2)
    assert.equal(invalid.stdout, '')
    assert.ok(invalid.stderr.includes(candidate))
  } finally {
    fs.rmSync(directory, {recursive: true, force: true})
  }
})
test('CLI identifies the file with invalid JSON',()=>{
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shapelens-'))
  const candidate = path.join(directory, 'candidate.json')
  try {
    fs.writeFileSync(candidate, '{"x":1,}')
    const result = spawnSync(process.execPath, ['cli.js', 'examples/v1.json', candidate], {encoding: 'utf8'})
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /Invalid JSON input/)
    assert.ok(result.stderr.includes(candidate))
  } finally {
    fs.rmSync(directory, {recursive: true, force: true})
  }
})
test('CLI can fail on added fields without changing its JSON report', t=>{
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
  fs.writeFileSync(candidate, '{"id":')
  const malformed = run('--fail-on-added', baseline, candidate)
  assert.equal(malformed.status, 2)
  assert.equal(malformed.stdout, '')
  assert.ok(malformed.stderr.includes(candidate))
  fs.writeFileSync(candidate, '\uFEFF{"id":1,"name":"test"}')
  const withBom = run('--fail-on-added', baseline, candidate)
  assert.equal(withBom.status, 1)
  assert.equal(withBom.stdout, normal.stdout)
  assert.equal(withBom.stderr, '')
})

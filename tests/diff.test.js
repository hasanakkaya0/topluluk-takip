// Kayıt düzeyinde fark: iki hâl arasında yalnız değişen kayıt ve alanlar
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'diff.js'), 'utf8') + ';this.diffData = diffData;', ctx);
const { diffData } = ctx;
const plain = v => JSON.parse(JSON.stringify(v));
// Bulutun yaptığını taklit eder: belgeye alan bazında birleştirerek yazar
const applyOps = (state, ops) => {
  const out = JSON.parse(JSON.stringify(state));
  ops.forEach(op => {
    if (op.col === 'config') { Object.assign(out.config, op.set); op.unset.forEach(k => delete out.config[k]); return; }
    const list = out[op.col], i = list.findIndex(r => r.id === op.id);
    if (op.kind === 'create') list.push(op.rec);
    else if (op.kind === 'remove') list.splice(i, 1);
    else { Object.assign(list[i], op.set); op.unset.forEach(k => delete list[i][k]); }
  });
  return out;
};

const base = () => ({
  people: [{ id: 'p1', name: 'Ayşe' }],
  tasks: [{ id: 't1', title: 'Afiş', status: 'todo', note: 'x' }, { id: 't2', title: 'Salon', status: 'todo' }],
  events: [], speakers: [], meetings: [], expenses: [],
  sponsors: [{ id: 's1', company: 'Acme', deals: [{ id: 'd1', amount: 100 }] }],
  config: { phases: [{ id: 'a', name: 'A' }], accounts: [{ id: 'x', name: 'X' }] }
});

test('diff: nothing changed gives no ops', () => {
  assert.deepEqual(plain(diffData(base(), base())), []);
});

test('diff: a new task is a create', () => {
  const n = base(); n.tasks.push({ id: 't3', title: 'Yeni' });
  assert.deepEqual(plain(diffData(base(), n)), [{ col: 'tasks', id: 't3', kind: 'create', rec: { id: 't3', title: 'Yeni' } }]);
});

test('diff: one changed field is an update of only that field', () => {
  const n = base(); n.tasks[0].status = 'done';
  assert.deepEqual(plain(diffData(base(), n)), [{ col: 'tasks', id: 't1', kind: 'update', set: { status: 'done' }, unset: [] }]);
});

test('diff: a removed field is unset', () => {
  const n = base(); delete n.tasks[0].note;
  assert.deepEqual(plain(diffData(base(), n)), [{ col: 'tasks', id: 't1', kind: 'update', set: {}, unset: ['note'] }]);
});

test('diff: a removed task is a remove', () => {
  const n = base(); n.tasks.splice(1, 1);
  assert.deepEqual(plain(diffData(base(), n)), [{ col: 'tasks', id: 't2', kind: 'remove' }]);
});

test('diff: changing a sponsor deal sends the whole deals array', () => {
  const n = base(); n.sponsors[0].deals[0].amount = 250;
  assert.deepEqual(plain(diffData(base(), n)),
    [{ col: 'sponsors', id: 's1', kind: 'update', set: { deals: [{ id: 'd1', amount: 250 }] }, unset: [] }]);
});

test('diff: config changes per list', () => {
  const n = base(); n.config.phases.push({ id: 'b', name: 'B' });
  assert.deepEqual(plain(diffData(base(), n)),
    [{ col: 'config', id: 'config', kind: 'update', set: { phases: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }, unset: [] }]);
});

test('diff: two devices edit different fields of one task', () => {
  const a = base(); a.tasks[0].status = 'done';
  const b = base(); b.tasks[0].note = 'yeni not';
  let cloud = base();
  cloud = applyOps(cloud, diffData(base(), a));
  cloud = applyOps(cloud, diffData(base(), b));
  assert.equal(cloud.tasks[0].status, 'done');
  assert.equal(cloud.tasks[0].note, 'yeni not');
});

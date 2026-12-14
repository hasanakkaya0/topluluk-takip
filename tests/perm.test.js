// Yetkiler (Faz 1B): kim hangi görevi, harcamayı değiştirebilir. Kurallar sunucuda da aynı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

// p0 başkan, p1 komite üyesi (Finans), p2 YK (Finans), p3 YK (Sponsorluk)
const seed = () => ({
  people: [{ id: 'p0', name: 'Hasan', uid: 'U0', role: 'chair' },
    { id: 'p1', name: 'Ayşe', uid: 'U1', role: 'member', committeeId: 'finans' },
    { id: 'p2', name: 'Mert', uid: 'U2', role: 'board', committeeId: 'finans' },
    { id: 'p3', name: 'Ece', uid: 'U3', role: 'board', committeeId: 'sponsorluk' }],
  tasks: [
    { id: 'mine', title: 'Bana atanan', assignees: ['p1'], due: iso(3), status: 'todo', createdBy: 'p0' },
    { id: 'other', title: 'Başkasının', assignees: ['p3'], due: iso(3), status: 'todo', createdBy: 'p0' },
    { id: 'opened', title: 'Benim açtığım', assignees: ['p3'], due: iso(3), status: 'todo', createdBy: 'p1' },
    { id: 'free', title: 'Atanmamış', assignees: [], due: iso(3), status: 'todo', createdBy: 'p0' },
    { id: 'old', title: 'Eski görev', assignees: ['p1'], due: iso(3), status: 'todo' }
  ],
  expenses: [{ id: 'x1', title: 'Afiş', qty: 1, unit: 100, vat: 20 }]
});
// uid: kim olarak açılıyor; rol: o kişinin rolü (sunucudaki harita gibi)
function as(uid, role) {
  const a = boot(seed());
  a.w.TT_UID = uid; a.w.TT_ROLE = role;
  a.w.eval('applyRole(); render()');
  return a;
}
const can = (a, fn, id) => a.get(`${fn}(data.tasks.find(t => t.id === '${id}'))`);

test('perm: a committee member edits tasks they are on or opened, nothing else', () => {
  const a = as('U1', 'member');
  assert.equal(can(a, 'canEditTask', 'mine'), true);
  assert.equal(can(a, 'canEditTask', 'opened'), true, 'açtığı görev');
  assert.equal(can(a, 'canEditTask', 'other'), false);
  assert.equal(can(a, 'canEditTask', 'free'), false, 'atanmamışa komite dokunamaz');
});

test('perm: a committee member adds nobody, not even themselves', () => {
  const a = as('U1', 'member');
  for (const id of ['mine', 'opened', 'free']) assert.equal(can(a, 'canAddPeople', id), false, id);
});

test('perm: a board member adds people to their own and to unassigned tasks', () => {
  const a = as('U2', 'board');
  assert.equal(can(a, 'canEditTask', 'free'), true);
  assert.equal(can(a, 'canAddPeople', 'free'), true);
  assert.equal(can(a, 'canEditTask', 'other'), false, 'başkasının görevi');
  assert.equal(can(a, 'canAddPeople', 'other'), false);
  const b = as('U3', 'board');
  assert.equal(can(b, 'canAddPeople', 'other'), true, 'kendi görevi');
});

test('perm: only the chair removes people and deletes tasks', () => {
  for (const [uid, role] of [['U1', 'member'], ['U2', 'board']]) {
    const a = as(uid, role);
    assert.equal(a.get('canRemovePeople()'), false, role);
    assert.equal(a.get('canDeleteTask()'), false, role);
  }
  const c = as('U0', 'chair');
  assert.equal(c.get('canRemovePeople()'), true);
  assert.equal(c.get('canDeleteTask()'), true);
  assert.equal(can(c, 'canEditTask', 'other'), true);
});

test('perm: the due date is locked unless you opened the task yourself', () => {
  const a = as('U1', 'member');
  assert.equal(can(a, 'dueLocked', 'mine'), true, 'başkanın açtığı');
  assert.equal(can(a, 'dueLocked', 'old'), true, 'açanı bilinmeyen eski görev');
  assert.equal(can(a, 'dueLocked', 'opened'), false, 'kendi açtığı');
  assert.equal(can(as('U0', 'chair'), 'dueLocked', 'mine'), false, 'başkan için kilit yok');
});

test('perm: only the chair and finance board members change expenses', () => {
  assert.equal(as('U0', 'chair').get('canEditExpense()'), true);
  assert.equal(as('U2', 'board').get('canEditExpense()'), true, 'Finans YK');
  assert.equal(as('U3', 'board').get('canEditExpense()'), false, 'başka komitenin YK’sı');
  assert.equal(as('U1', 'member').get('canEditExpense()'), false, 'Finans komite üyesi');
});

test('perm: previewing as a member applies the member rules', () => {
  const a = as('U0', 'chair');
  a.w.eval("setPreview('member')");
  assert.equal(can(a, 'canEditTask', 'opened'), false, 'başkanın ne açtığı ne üstünde olduğu görev');
  assert.equal(can(a, 'canAddPeople', 'free'), false);
  assert.equal(a.get('canDeleteTask()'), false);
  assert.equal(a.get('canEditExpense()'), false);
});

test('perm: every new task records who opened it', () => {
  const a = as('U1', 'member');
  a.show('all');
  a.$('fTitle').value = 'Yeni iş';
  a.fire(a.$('taskForm'), 'submit');
  const t = a.get("data.tasks.find(t => t.title === 'Yeni iş')");
  assert.equal(t.createdBy, 'p1');
  assert.equal(a.get("newTask({title:'x'}).createdBy"), 'p1');
  assert.ok(a.get("newTask({title:'x'}).id"));
});

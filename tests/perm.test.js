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

// ---------- ekran ----------
const row = (a, id) => a.w.document.querySelector(`#list li.task[data-id="${id}"]`);
const has = (a, id, sel) => !!row(a, id).querySelector(sel);
function inTasks(uid, role) { const a = as(uid, role); a.show('all'); return a; }

test('screen: someone else’s task is read-only for a committee member', () => {
  const a = inTasks('U1', 'member');
  assert.equal(row(a, 'other').querySelector('.chk').disabled, true);
  for (const sel of ['[data-act="assignee"]', '[data-act="due"]', '[data-act="doing"]', '[data-act="note"]', '[data-act="del"]', '[data-act="unwho"]'])
    assert.equal(has(a, 'other', sel), false, sel);
});

test('screen: on their own task a member works but adds or removes nobody', () => {
  const a = inTasks('U1', 'member');
  assert.equal(row(a, 'mine').querySelector('.chk').disabled, false);
  assert.equal(has(a, 'mine', '[data-act="doing"]'), true);
  assert.equal(has(a, 'mine', '[data-act="note"]'), true);
  assert.equal(has(a, 'mine', '[data-act="assignee"]'), false, 'kişi ekleyemez');
  assert.equal(has(a, 'mine', '[data-act="unwho"]'), false, 'kişi çıkaramaz');
  assert.equal(has(a, 'mine', '[data-act="del"]'), false, 'silemez');
  assert.equal(has(a, 'mine', '[data-act="due"]'), false, 'başkanın açtığı işte tarih kilitli');
  assert.equal(has(a, 'opened', '[data-act="due"]'), true, 'kendi açtığında tarih açık');
});

test('screen: a board member can assign people to an unassigned task', () => {
  const a = inTasks('U2', 'board');
  assert.equal(has(a, 'free', '[data-act="assignee"]'), true);
  assert.equal(has(a, 'other', '[data-act="assignee"]'), false);
});

test('screen: the chair keeps every control', () => {
  const a = inTasks('U0', 'chair');
  for (const sel of ['[data-act="assignee"]', '[data-act="due"]', '[data-act="del"]', '[data-act="unwho"]'])
    assert.equal(has(a, 'other', sel), true, sel);
});

test('screen: blocked actions do nothing even if triggered', () => {
  const a = inTasks('U1', 'member');
  const click = (id, act) => a.fire(row(a, id).querySelector(`[data-act="${act}"]`) || (() => {
    // düğme çizilmediyse elle eklenmiş gibi davran (ekranı atlatma denemesi)
    const b = a.w.document.createElement('button'); b.dataset.act = act; b.dataset.who = 'p3'; row(a, id).appendChild(b); return b;
  })(), 'click');
  click('other', 'toggle');
  assert.equal(a.get("data.tasks.find(t => t.id === 'other').status"), 'todo');
  click('mine', 'unwho');
  click('mine', 'del');
  assert.deepEqual(a.get("data.tasks.find(t => t.id === 'mine').assignees"), ['p1']);
  click('other', 'del');
  assert.equal(a.get('data.tasks.length'), 5);
  assert.deepEqual(a.errors, []);
});

test('screen: expenses are read-only for members, adding stays open', () => {
  const a = boot(Object.assign(seed(), { events: [{ id: 'e1', title: 'Zirve', date: iso(20) }] }));
  a.w.eval("data.expenses[0].eventId = 'e1'; TT_UID = 'U1'; TT_ROLE = 'member'; applyRole(); openEvent('e1', 'expenses')");
  const r = a.$('evDetail').querySelector('li.rec');
  assert.equal(r.querySelector('[data-rec-edit]'), null);
  assert.equal(r.querySelector('[data-rec-del]'), null);
  assert.ok(a.$('evDetail').querySelector('[data-rec-add="expenses"]'));
  a.w.eval("TT_UID = 'U2'; TT_ROLE = 'board'; applyRole(); render()");
  assert.ok(a.$('evDetail').querySelector('li.rec [data-rec-edit]'), 'Finans YK düzenler');
});

test('screen: deleting a meeting leaves its action tasks untouched', () => {
  const a = as('U1', 'member');
  a.w.eval("data.meetings.push({id:'m1', title:'Toplantı', presentIds:[], agenda:[], decisions:[]}); data.tasks.find(t => t.id === 'other').meetingId = 'm1'; mtSel = 'm1'; view = 'meeting'; render()");
  a.fire(a.w.document.querySelector('[data-mrm]'), 'click');
  assert.equal(a.get('data.meetings.length'), 0);
  assert.equal(a.get("data.tasks.find(t => t.id === 'other').meetingId"), 'm1', 'başkasının görevine dokunmaz');
  assert.deepEqual(a.errors, []);
});

test('screen: a member deleting a sponsor is not offered to delete its tasks', () => {
  const a = as('U1', 'member');
  let asked = false;
  a.w.confirm = m => { if (/görev var/.test(m)) asked = true; return true; };
  a.w.eval("data.sponsors.push({id:'s1', company:'Acme'}); data.tasks.find(t => t.id === 'other').srcId = 's1'; dropWithTasks('sponsors', 's1')");
  assert.equal(asked, false);
  assert.equal(a.get('data.tasks.length'), 5);
});

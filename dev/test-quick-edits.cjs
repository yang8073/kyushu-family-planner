// Run from test-planner.cjs. Submit edit B before the acknowledgement of edit A.
const assert = require('node:assert/strict');

module.exports = async function ({page, initial, JsonfileDatabase, Database}) {
  for (const backend of ['jsonfile', 'firebase']) {
    const db = backend === 'jsonfile' ? new JsonfileDatabase() : new Database();
    const p = page({db, backend});
    await initial(p);
    p.run('assignSpot("zoo", 0)');
    const first = p.run('flushPending()');
    assert(p.run('sync.busy'));
    p.run('assignSpot("tower", 1)');
    await first;
    await p.run('flushPending()');
    const saved = db.read(['kyushu2027', 'state']);
    assert.equal(saved.rev, 3, backend + ' must save both consecutive changes');
    assert(saved.plan.days[0].items.includes('zoo'));
    assert(saved.plan.days[1].items.includes('tower'));
    assert.equal(p.run('stored("kyushuPlanner.conflicts",[]).length'), 0);

    // A remote edit between the two saves still wins. The pending edit is backed up.
    p.run('assignSpot("zoo", 2)');
    const next = p.run('flushPending()');
    p.run('assignSpot("tower", 3)');
    await next;
    const remote = db.read(['kyushu2027', 'state']);
    remote.rev++;
    remote.byId = 'otherclient1';
    remote.plan.days[1].label = '家人改過的名稱';
    db.set(['kyushu2027', 'state'], remote);
    await p.run('flushPending()');
    assert.equal(p.run('S.days[1].label'), remote.plan.days[1].label);
    assert.equal(db.read(['kyushu2027', 'state']).rev, remote.rev);
    assert(p.run('stored("kyushuPlanner.conflicts",[]).at(-1).plan.days[3].items.includes("tower")'));
    p.close();
  }
  console.log('PASS quick edits while saving, real conflicts still preserve both versions');
};

'use strict';

const assert = require('node:assert/strict');
const arrange = require('../../app/webroot/js/pivot-attack-flow.js');

const nodes = Array.from('abcdefgh', id => ({ id }));
function link(from, to, relationship_type) {
    return {
        from: { id: from }, to: { id: to },
        getData: () => ({ kind: 'object-reference', relationship_type })
    };
}
const links = [
    link('a', 'b', 'followed-by'), link('c', 'b', 'preceded-by'),
    link('c', 'd', 'led-to'), link('b', 'e', 'led-to'),
    link('f', 'e', 'mitigates'), link('g', 'f', 'related-to')
];
const plan = arrange(nodes, links);
const ids = result => result.path.map(item => item.node.id).join('');
assert.equal(ids(plan), 'abcd');
assert.equal(ids(arrange(nodes, links, 'e')), 'e');
assert.equal(ids(arrange(nodes, links, 'b')), 'bcd');
assert.equal(ids(arrange(nodes, [link('a', 'b', 'references')])), 'ab');
assert.equal(ids(arrange([], [])), '');
assert.equal(plan.items.get('g').x, plan.items.get('e').x);
assert.equal(plan.items.get('e').x, plan.items.get('c').x);
assert.notEqual(plan.items.get('e').y, 0);
assert.ok(plan.path.every((step, i) => step.y === 0 && (!i || step.x > plan.path[i - 1].x)));

const cycle = links.concat(link('d', 'a', 'led-to'));
for (const edges of [links, cycle, [], [link('a', 'a', 'led-to')]]) {
    const result = arrange(nodes, edges);
    assert.equal(result.items.size, nodes.length);
    for (const a of result.items.values()) {
        for (const b of result.items.values()) {
            if (a === b) continue;
            assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
                      Math.abs(a.y - b.y) >= (a.height + b.height) / 2);
        }
    }
}

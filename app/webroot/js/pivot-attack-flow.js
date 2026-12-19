// Event Pivot Explorer: a directed layout of the visible graph.
(function () {
    'use strict';

    // Only relationships with known direction impose an order. In a graph
    // without sequence data, use the direction of the explicit references.
    var direction = new Map([
        ['followed-by', 1], ['led-to', 1], ['precedes', 1], ['causes', 1],
        ['follows', -1], ['preceded-by', -1], ['caused-by', -1]
    ]);

    function arrange(nodes, edges, startId) {
        var items = new Map();
        nodes.forEach(function (node) {
            var box = node.getBorderBox && node.getBorderBox();
            items.set(node.id, {
                node: node, adjacent: [], next: [], rank: 0, depth: 0, cursor: 0,
                width: Math.max(218, box ? box.halfWidth * 2 : 0),
                height: Math.max(110, box ? box.halfHeight * 2 : 0)
            });
        });
        var ordered = [], references = [];
        edges.forEach(function (edge) {
            var from = items.get(edge.from.id), to = items.get(edge.to.id);
            if (!from || !to || from === to) return;
            from.adjacent.push(to);
            to.adjacent.push(from);
            var data = edge.getData() || {};
            var sign = direction.get(String(data.relationship_type || data.label || '').trim().toLowerCase());
            if (sign) ordered.push(sign > 0 ? [from, to] : [to, from]);
            else if (data.kind === 'object-reference' || data.kind === 'analyst-relationship') {
                references.push([from, to]);
            }
        });
        var links = ordered.length ? ordered : references;
        links.forEach(function (pair) {
            pair[0].next.push(pair[1]);
            pair[0].sequence = pair[1].sequence = true;
            pair[1].incoming = true;
        });

        // Stable depth-first finish order. Ignore back edges for ranking only,
        // keeping loops visible. An explicit start gets first choice of branch.
        var start = items.get(startId);
        var finished = [];
        function visit(root) {
            if (root.seen) return;
            var stack = [root];
            root.seen = true;
            while (stack.length) {
                var current = stack[stack.length - 1];
                var child = current.next[current.cursor];
                if (!child) {
                    finished.push(stack.pop());
                    continue;
                }
                current.cursor++;
                if (!child.seen) {
                    child.seen = true;
                    stack.push(child);
                }
            }
        }
        if (start) visit(start);
        items.forEach(function (item) { if (item.sequence && !item.incoming) visit(item); });
        items.forEach(function (item) { if (item.sequence) visit(item); });
        var longest = start;
        finished.forEach(function (item, index) {
            item.order = index;
            item.next.forEach(function (child) {
                if (child.order < index && child.depth + 1 > item.depth) {
                    item.depth = child.depth + 1;
                    item.continuation = child;
                }
            });
            if (!start && (!longest || item.depth > longest.depth)) longest = item;
        });
        var path = [];
        for (var step = longest; step; step = step.continuation) {
            step.main = true;
            path.push(step);
        }
        finished.reverse().forEach(function (item) {
            item.next.forEach(function (child) {
                if (child.order < item.order && child !== start) {
                    child.rank = Math.max(child.rank, item.rank + 1);
                }
            });
        });

        // Reserve a continuous lane for each branch, starting with the main
        // path. Grow the remaining lanes alternately above and below it.
        var queue = [], occupied = new Map(), columns = [];
        function place(item, lane) {
            item.lane = lane;
            occupied.set(lane, item.rank);
            if (!columns[item.rank]) columns[item.rank] = [];
            columns[item.rank].push(item);
            queue.push(item);
        }
        path.forEach(function (item) { place(item, 0); });
        function branch(item, near) {
            if (item.lane !== undefined) return;
            var lane = near || 1;
            // A fork of a secondary branch must stay on its parent's
            // side, otherwise its connectors cut across the main path.
            while (occupied.get(lane) >= item.rank) {
                if (near) lane += Math.sign(near);
                else lane = lane > 0 ? -lane : 1 - lane;
            }
            while (item && item.lane === undefined) {
                place(item, lane);
                item = item.continuation;
            }
        }
        for (var i = 0; i < queue.length; i++) {
            var parent = queue[i];
            parent.next.forEach(function (child) { branch(child, parent.lane); });
        }
        finished.forEach(function (item) { branch(item, 1); });

        // Breadth-first attachment keeps multi-hop evidence by its nearest
        // sequence step. Pack disconnected records separately below the flow.
        for (var j = 0; j < queue.length; j++) {
            var owner = queue[j];
            owner.adjacent.forEach(function (item) {
                if (item.lane !== undefined) return;
                item.rank = owner.rank;
                item.support = true;
                place(item, owner.lane);
            });
        }
        var loose = 0;
        var wrap = Math.max(1, Math.ceil(Math.sqrt(items.size - queue.length)));
        items.forEach(function (root) {
            if (root.lane !== undefined) return;
            var group = [root];
            root.queued = true;
            for (var k = 0; k < group.length; k++) {
                var item = group[k];
                item.rank = loose++ % wrap;
                item.support = true;
                place(item, 0);
                item.adjacent.forEach(function (other) {
                    if (other.queued || other.lane !== undefined) return;
                    other.queued = true;
                    group.push(other);
                });
            }
        });

        var x = 0;
        columns.forEach(function (column) {
            var width = column.reduce(function (max, item) { return Math.max(max, item.width); }, 0);
            var above = 0, below = 0;
            column.sort(function (a, b) {
                return Number(!!a.support) - Number(!!b.support) || Math.abs(a.lane) - Math.abs(b.lane);
            });
            column.forEach(function (item) {
                item.x = x + width / 2;
                if (item.main) {
                    item.y = 0;
                    above = below = item.height / 2 + 52;
                } else if (item.lane < 0 || (!item.lane && above < below)) {
                    item.y = -above - item.height / 2;
                    above += item.height + 52;
                } else {
                    item.y = below + item.height / 2;
                    below += item.height + 52;
                }
            });
            x += width + 100;
        });
        return { items: items, path: path };
    }

    if (typeof module !== 'undefined' && module.exports) module.exports = arrange;
    else window.MispAttackFlow = install;

    function install(graph, selectedNodes) {
        var root = graph.UIManager.getRootContainer();
        var layouts = root.querySelector('.pvt-physicsflyout-layouts');
        if (!layouts) return;
        var panel = layouts.parentElement;
        var simulation = graph.simulation;
        var active = false, resume = false, startId, plan, frame;
        var controls = document.createElement('div');
        controls.className = 'pe-flow-controls';
        controls.hidden = true;
        layouts.after(controls);

        function button(container, label, action) {
            var el = document.createElement('button');
            el.type = 'button';
            el.className = 'pvt-physicsflyout-layout';
            el.textContent = label;
            el.addEventListener('click', action);
            container.appendChild(el);
            return el;
        }
        var trigger = button(layouts, 'Attack Flow', function () {
            if (!active) {
                resume = simulation.isEnabled();
                simulation.disable();
                active = true;
                panel.classList.add('pe-flow-active');
                layouts.querySelectorAll('[data-layout]').forEach(function (el) {
                    el.classList.remove('active');
                    el.setAttribute('aria-pressed', 'false');
                });
                trigger.classList.add('active');
                trigger.setAttribute('aria-pressed', 'true');
                controls.hidden = false;
                simulation.getSimulation().force('mispFlow', watch);
                sizes.observe(root, { subtree: true, attributes: true, attributeFilter: ['height'] });
            }
            startId = undefined;
            draw();
            focus(false);
        });
        trigger.style.gridColumn = '1 / -1';
        trigger.setAttribute('aria-pressed', 'false');
        trigger.title = 'Follow directed relationships from left to right';
        button(controls, 'Go to start', function () { focus(false); });
        button(controls, 'Fit main path', function () { focus(true); });
        button(controls, 'Fit all', function () {
            closePanel();
            graph.renderer.fitAndCenter();
        });
        var fromSelection = button(controls, 'Start from selection', function () {
            var selected = selectedNodes();
            if (selected.length !== 1 || !plan.items.has(selected[0].id)) {
                hint.textContent = 'Select one visible node to start a path.';
                return;
            }
            startId = selected[0].id;
            draw();
            focus(false);
        });
        fromSelection.style.gridColumn = '1 / -1';
        var hint = document.createElement('div');
        hint.setAttribute('role', 'status');
        controls.appendChild(hint);

        // D3 calls initialize whenever Pivotick replaces the visible nodes.
        // Wait until it has also refreshed the links, preserving the viewport.
        function watch() {}
        watch.initialize = function () {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(draw);
        };
        function draw() {
            if (!active) return;
            cancelAnimationFrame(frame);
            plan = arrange(graph.getCanvasNodes(), graph.getDrawnEdges(), startId);
            plan.items.forEach(function (item) {
                var node = item.node;
                node.x = item.x;
                node.y = item.y;
                node.vx = node.vy = 0;
                var element = node.getGraphElement();
                if (element) element.classList.toggle('pe-flow-main', !!item.main);
            });
            graph.nextTick();
            hint.textContent = plan.path.length > 1 ? '' : 'No directed path found. Showing grouped records.';
        }
        function closePanel() {
            var toggle = root.querySelector('[data-mode="physics"][aria-pressed="true"]');
            if (toggle) toggle.click();
        }
        function focus(fit) {
            closePanel();
            var first = plan.path[0] || plan.items.values().next().value;
            if (!first) return;
            var bounds = graph.renderer.getVisibleBounds();
            if (!bounds) return;
            var width = bounds.width * graph.renderer.getZoomTransform().k;
            var last = plan.path[plan.path.length - 1] || first;
            var left = first.x - first.width / 2;
            var span = last.x + last.width / 2 - left;
            var inset = Math.min(112, width * 0.16);
            var available = width - inset - Math.min(210, width * 0.2);
            var scale = fit ? Math.min(1, available / span) : 1;
            graph.renderer.setViewport({
                x: left + (width / 2 - inset) / scale,
                y: first.y, scale: scale
            });
        }
        layouts.addEventListener('click', function (event) {
            if (!active || !event.target.closest('[data-layout]')) return;
            active = false;
            sizes.disconnect();
            simulation.getSimulation().force('mispFlow', null);
            if (resume) simulation.enable();
            controls.hidden = true;
            panel.classList.remove('pe-flow-active');
            trigger.classList.remove('active');
            trigger.setAttribute('aria-pressed', 'false');
            root.querySelectorAll('.pe-flow-main').forEach(function (el) { el.classList.remove('pe-flow-main'); });
        }, true);
        // Card content is measured asynchronously, after the click and
        // sometimes after the first frame. React to the final SVG box.
        var sizes = new MutationObserver(function (changes) {
            if (changes.some(function (change) { return change.target.matches('.node-content'); })) {
                watch.initialize();
            }
        });
    }
}());

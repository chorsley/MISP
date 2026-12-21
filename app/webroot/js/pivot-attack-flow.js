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
            var name = String(data.relationship_type || data.label || '').trim().toLowerCase();
            var sign = direction.get(name);
            // Hints apply only to attachments, never to sequence selection.
            if (['mitigates', 'prevents', 'detects', 'responds-to'].includes(name)) from.control = true;
            if (['mitigated-by', 'prevented-by', 'detected-by', 'responded-to-by'].includes(name)) to.control = true;
            if (['uses', 'exploits', 'supported-by'].includes(name)) to.evidence = true;
            if (['used-by', 'exploited-by', 'supports'].includes(name)) from.evidence = true;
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
                var lane = owner.lane;
                if (ordered.length) {
                    var data = item.node.getData && item.node.getData();
                    var template = data && data.name;
                    if (template === 'course-of-action' || item.control) lane = 1;
                    else if (item.evidence || ['vulnerability', 'file', 'network-traffic', 'log'].includes(template)) lane = -1;
                    // Centre shared attachments among the sequence steps they
                    // touch. Ignore other attachments and disconnected nodes.
                    var ranks = item.adjacent.filter(function (n) { return n.sequence; })
                        .map(function (n) { return n.rank; }).sort(function (a, b) { return a - b; });
                    if (ranks.length > 1) {
                        var mid = Math.floor(ranks.length / 2);
                        item.rank = Math.round((ranks[mid] + ranks[ranks.length - 1 - mid]) / 2);
                    }
                }
                place(item, lane);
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

        // Give each parallel sequence a consistent row even when the
        // neighbouring branch ends or a card expands in just one column.
        var heights = new Map(), centres = new Map();
        if (ordered.length) {
            items.forEach(function (item) {
                if (item.sequence) heights.set(item.lane, Math.max(heights.get(item.lane) || 0, item.height));
            });
            [-1, 1].forEach(function (side) {
                var offset = (heights.get(0) || 0) / 2 + 52;
                for (var lane = side; heights.has(lane); lane += side) {
                    centres.set(lane, side * (offset + heights.get(lane) / 2));
                    offset += heights.get(lane) + 52;
                }
            });
        }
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
                } else if (item.sequence && centres.has(item.lane)) {
                    item.y = centres.get(item.lane);
                    if (item.lane < 0) above = -item.y + item.height / 2 + 52;
                    else below = item.y + item.height / 2 + 52;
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

    // Keep the layout independent of routing. Test centre lines against
    // padded boxes, then clip the chosen route to the actual node borders.
    function routes(nodes, edges, drawer) {
        var boxes = nodes.map(function (n) {
            var b = n.getBorderBox() || {};
            return { n: n, x: n.x, y: n.y, w: b.halfWidth || 24, h: b.halfHeight || 24 };
        });
        var lookup = new Map(boxes.map(function (b) { return [b.n.id, b]; }));
        var result = new Map(), used = [], ports = new Map();
        function blocked(a, b, source, target) {
            return boxes.some(function (box) {
                if (box === source || box === target) return false;
                var low = 0, high = 1;
                function clip(start, delta, radius) {
                    if (!delta) return Math.abs(start) <= radius;
                    var u = (-radius - start) / delta, v = (radius - start) / delta;
                    low = Math.max(low, Math.min(u, v));
                    high = Math.min(high, Math.max(u, v));
                    return low <= high;
                }
                return clip(a[0] - box.x, b[0] - a[0], box.w + 12)
                    && clip(a[1] - box.y, b[1] - a[1], box.h + 12);
            });
        }
        function tracks(b, axis) {
            var values = [], size = axis === 'x' ? b.w : b.h;
            [24, 36, 48, 60, 72].forEach(function (gap) {
                values.push(b[axis] - size - gap, b[axis] + size + gap);
            });
            return values;
        }
        edges.forEach(function (edge) {
            var s = lookup.get(edge.from.id), t = lookup.get(edge.to.id);
            if (!s || !t || s === t) return;
            var a = [s.x, s.y], b = [t.x, t.y];
            if (!blocked(a, b, s, t)) return;
            var best, cost = Infinity;
            function consider(points) {
                var score = points.length * 34, segments = [], label, longest = -Infinity;
                for (var i = 1; i < points.length; i++) {
                    var p = points[i - 1], q = points[i], last = i === points.length - 1;
                    var dx = q[0] - p[0], dy = q[1] - p[1], len = Math.abs(dx || dy);
                    if (len < 16 || blocked(p, q, i === 1 ? s : null, last ? t : null)) return;
                    var u = dx / len, v = dy / len;
                    if (i === 1 || last) {
                        var reach = drawer.borderReach(i === 1 ? s.n : t.n, i === 1 ? u : -u, i === 1 ? v : -v, last ? 8 : 4);
                        if (len - reach < 10) return;
                        if (last) q = points[i] = [q[0] - reach*u, q[1] - reach*v];
                        else p = points[0] = [p[0] + reach*u, p[1] + reach*v];
                        len -= reach;
                    }
                    score += len;
                    if (score >= cost) return;
                    var axis = dx ? 0 : 1;
                    var seg = [axis, p[1-axis], Math.min(p[axis], q[axis]), Math.max(p[axis], q[axis])];
                    used.forEach(function (other) {
                        if (other[0] === axis && Math.abs(other[1] - seg[1]) < 9
                            && Math.min(other[3], seg[3]) > Math.max(other[2], seg[2])) score += 160;
                    });
                    segments.push(seg);
                    var space = len + (dx && len > 90 ? 80 : 0);
                    if (space > longest) {
                        longest = space;
                        label = [(p[0]+q[0])/2, (p[1]+q[1])/2];
                    }
                }
                if (score < cost) {
                    cost = score;
                    best = { points: points, segments: segments, label: label };
                }
            }
            var sx = tracks(s, 'x'), tx = tracks(t, 'x');
            var sy = tracks(s, 'y'), ty = tracks(t, 'y');
            sx.concat(tx).forEach(function (x) { consider([a, [x,s.y], [x,t.y], b]); });
            sy.concat(ty).forEach(function (y) { consider([a, [s.x,y], [t.x,y], b]); });
            if (!best || s.x !== t.x && s.y !== t.y) {
                sx.forEach(function (x) {
                    ty.forEach(function (y) { consider([a, [x,s.y], [x,y], [t.x,y], b]); });
                });
                sy.forEach(function (y) {
                    tx.forEach(function (x) { consider([a, [s.x,y], [x,y], [x,t.y], b]); });
                });
            }
            if (!best) return;
            used.push.apply(used, best.segments);
            var pts = best.points, path;
            // Leave the centre of each side free for direct arrows.
            function offsetPort(box, end, near, far) {
                if (box.w < 70 || box.h < 36) return;
                var axis = end[0] === near[0] ? 0 : 1;
                var sign = Math.sign(far[axis] - near[axis]);
                var key = [box.n.id, axis, Math.sign(end[1-axis] - box[axis ? 'x' : 'y']), sign].join(':');
                var count = ports.get(key) || 0;
                var shift = Math.min(22 + count * 12, (axis ? box.h : box.w) - 14);
                if (Math.abs(far[axis] - near[axis]) < shift + 18) return;
                ports.set(key, count + 1);
                end[axis] += shift * sign;
                near[axis] += shift * sign;
            }
            offsetPort(s, pts[0], pts[1], pts[2]);
            offsetPort(t, pts[pts.length-1], pts[pts.length-2], pts[pts.length-3]);
            path = 'M' + pts[0];
            // Centre vertical labels in a gap between rows.
            var x = best.label[0], y = best.label[1];
            for (var k = 1; k < pts.length - 2; k++) {
                var start = pts[k], finish = pts[k+1];
                if (start[0] !== x || finish[0] !== x) continue;
                for (var delta = 0; delta < 120; delta += 6) {
                    var slot = [y - delta, y + delta].find(function (candidate) {
                        return candidate > Math.min(start[1], finish[1]) + 14
                            && candidate < Math.max(start[1], finish[1]) - 14
                            && !boxes.some(function (box) {
                                return Math.abs(box.x - x) < box.w + 54 && Math.abs(box.y - candidate) < box.h + 12;
                            });
                    });
                    if (slot !== undefined) { best.label[1] = slot; break; }
                }
            }
            for (var i = 1; i < pts.length - 1; i++) {
                var corner = pts[i];
                function inset(p) {
                    return corner.map(function (value, j) { return value + 7 * Math.sign(p[j] - value); });
                }
                path += ' L' + inset(pts[i-1]) + ' Q' + corner + ' ' + inset(pts[i+1]);
            }
            result.set(edge.id, { path: path + ' L' + pts[pts.length-1], label: best.label });
        });
        return result;
    }

    function relationshipRole(edge) {
        var data = edge.getData() || {};
        var name = String(data.relationship_type || data.label || '').trim().toLowerCase();
        if (direction.has(name)) return 'branch';
        if (['detects', 'detected-by'].includes(name)) return 'detection';
        if (['mitigates', 'mitigated-by', 'prevents', 'prevented-by', 'responds-to', 'responded-to-by'].includes(name)) return 'response';
        if (['exploits', 'exploited-by', 'uses', 'used-by'].includes(name)) return 'use';
        return 'support';
    }

    // Work in graph coordinates so gaps and labels follow pan and zoom.
    // Only straight runs participate. Leave Bézier bends and loops intact.
    function straightRuns(path) {
        var runs = [], last;
        (path.match(/[MLQAC][^MLQAC]*/g) || []).forEach(function (command) {
            var numbers = command.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi);
            if (!numbers || numbers.length < 2) return;
            var x = Number(numbers[numbers.length - 2]), y = Number(numbers[numbers.length - 1]);
            if (last && command[0] === 'L') {
                var dx = x - last.x, dy = y - last.y, length = Math.hypot(dx, dy);
                if (length) runs.push({ x: last.x, y: last.y, dx: dx, dy: dy, length: length });
            }
            last = { x: x, y: y };
        });
        return runs;
    }

    function crossing(a, b) {
        var det = a.dx * b.dy - a.dy * b.dx;
        if (!det) return;
        var x = b.x - a.x, y = b.y - a.y;
        var t = (x * b.dy - y * b.dx) / det;
        var u = (x * a.dy - y * a.dx) / det;
        // Never cut back an arrowhead or imply a gap at a shared end.
        if (Math.min(t, 1-t) * a.length < 9 || Math.min(u, 1-u) * b.length < 5) return;
        return { x: a.x + t * a.dx, y: a.y + t * a.dy };
    }

    function svgChild(parent, tag, attrs) {
        var child = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.keys(attrs).forEach(function (key) { child.setAttribute(key, attrs[key]); });
        parent.appendChild(child);
        return child;
    }

    function clearBridges(root) {
        root.querySelectorAll('.pe-flow-mask').forEach(function (el) { el.remove(); });
        root.querySelectorAll('[data-flow-gap]').forEach(function (el) {
            el.removeAttribute('mask');
            el.removeAttribute('data-flow-gap');
        });
    }

    function decorateFlow(root, nodes, edges) {
        clearBridges(root);
        var lines = [], obstacles = [], gaps = [], occupied = [];
        nodes.forEach(function (node) {
            var box = node.getBorderBox() || {};
            obstacles.push({ x: node.x, y: node.y, w: box.halfWidth || 24, h: box.halfHeight || 24 });
        });
        edges.forEach(function (edge) {
            var group = edge.getGraphElement(), path = group && group.querySelector('path');
            if (!path) return;
            var runs = straightRuns(path.getAttribute('d') || '');
            if (!runs.length) return;
            var role = group.dataset.flowRole;
            lines.push({ group: group, path: path, runs: runs, label: group.querySelector('g.label-container'),
                priority: role === 'spine' ? 2 : role === 'branch' ? 1 : 0 });
        });
        lines.sort(function (a, b) { return b.priority - a.priority; });
        lines.forEach(function (line, index) {
            var mask;
            for (var j = 0; j < index; j++) {
                var over = lines[j];
                line.runs.forEach(function (a) {
                    over.runs.forEach(function (b) {
                        var point = crossing(a, b);
                        if (!point) return;
                        if (!mask) {
                            var defs = line.path.ownerSVGElement.querySelector('defs');
                            var id = line.group.id + '-flow-gap';
                            var box = line.path.getBBox();
                            var bounds = { x: box.x - 18, y: box.y - 18, width: box.width + 36, height: box.height + 36 };
                            mask = svgChild(defs, 'mask', Object.assign({ id: id, class: 'pe-flow-mask', maskUnits: 'userSpaceOnUse' }, bounds));
                            svgChild(mask, 'rect', Object.assign({ fill: 'white' }, bounds));
                            line.path.setAttribute('mask', 'url(#' + id + ')');
                            line.path.setAttribute('data-flow-gap', '');
                        }
                        svgChild(mask, 'circle', { cx: point.x, cy: point.y, r: 5, fill: 'black' });
                        gaps.push({ x: point.x, y: point.y, w: 5, h: 5 });
                    });
                });
            }
        });

        // Allocate scarce slots first. Try centred positions before shifting
        // along a run, penalising any label that would hide another line.
        var labels = lines.filter(function (line) { return line.label && line.label.querySelector('rect'); });
        labels.forEach(function (line) {
            var rect = line.label.querySelector('rect');
            var w = Number(rect.getAttribute('width')) / 2, h = Number(rect.getAttribute('height')) / 2;
            line.slots = [];
            function overlaps(box, x, y) {
                return Math.abs(box.x - x) < box.w + w + 3 && Math.abs(box.y - y) < box.h + h + 3;
            }
            line.runs.forEach(function (run) {
                var count = Math.ceil(run.length / 10);
                for (var i = -count + 1; i < count; i++) {
                    var t = .5 + i / (2 * count);
                    var x = run.x + run.dx*t, y = run.y + run.dy*t;
                    if (obstacles.some(function (box) { return overlaps(box, x, y); })) continue;
                    var score = Math.abs(i) * 5 - Math.min(run.length, 250) / 8;
                    if (gaps.some(function (box) { return overlaps(box, x, y); })) score += 1000;
                    lines.forEach(function (other) {
                        if (other === line) return;
                        if (other.runs.some(function (r) {
                            // Separating axes of a rectangle and a segment.
                            return Math.abs(x-r.x-r.dx/2) < w+2+Math.abs(r.dx)/2 &&
                                Math.abs(y-r.y-r.dy/2) < h+2+Math.abs(r.dy)/2 &&
                                Math.abs((x-r.x)*r.dy-(y-r.y)*r.dx) < (w+2)*Math.abs(r.dy)+(h+2)*Math.abs(r.dx);
                        })) score += 500;
                    });
                    line.slots.push({ x: x, y: y, w: w, h: h, score: score });
                }
            });
            line.slots.sort(function (a, b) { return a.score - b.score; });
            line.free = function (slot) {
                return !occupied.some(function (box) { return overlaps(box, slot.x, slot.y); });
            };
        });
        labels.sort(function (a, b) { return a.slots.length - b.slots.length; });
        labels.forEach(function (line) {
            var slot = line.slots.find(line.free);
            if (!slot) return;
            occupied.push(slot);
            line.label.setAttribute('transform', 'translate(' + slot.x + ',' + slot.y + ')');
        });
    }

    function install(graph, selectedNodes) {
        var root = graph.UIManager.getRootContainer();
        var layouts = root.querySelector('.pvt-physicsflyout-layouts');
        if (!layouts) return;
        var panel = layouts.parentElement;
        var simulation = graph.simulation;
        var active = false, resume = false, startId, plan, frame;
        // Pivotick also refreshes individual labels on zoom. Apply the same
        // geometry to the visible stroke and hit area after each refresh.
        var drawer = graph.renderer.edgeDrawer;
        var original = drawer && drawer.updatePositions;
        var signature, paths, decorationFrame;
        function position(selection) {
            original.call(drawer, selection);
            if (!active || !plan) return;
            var nodes = graph.getCanvasNodes(), edges = graph.getDrawnEdges();
            var key = nodes.map(function (n) {
                var box = n.getBorderBox() || {};
                return [n.id, n.x, n.y, box.halfWidth, box.halfHeight].join(',');
            }).join('|');
            if (signature !== key) {
                paths = routes(nodes, edges, drawer);
                signature = key;
                selection = graph.renderer.edgeSelection || selection;
            }
            selection.each(function (edge) {
                var route = paths.get(edge.id);
                if (!route) return;
                this.querySelectorAll('path').forEach(function (el) { el.setAttribute('d', route.path); });
                var label = this.querySelector('g.label-container');
                if (label) label.setAttribute('transform', 'translate(' + route.label + ')');
            });
            // Coalesce partial label refreshes and wait for SVG text measurement.
            cancelAnimationFrame(decorationFrame);
            decorationFrame = requestAnimationFrame(function () {
                if (active) decorateFlow(root, nodes, edges);
            });
        }
        // Delegate across SVG paths, labels and the HTML inside each card.
        // Keep Pivotick's selection, drag and context menu behaviour intact.
        var hovered, highlighted = [];
        function clearFocus() {
            hovered = null;
            root.classList.remove('pe-flow-tracing');
            highlighted.forEach(function (el) { el.classList.remove('pe-flow-related'); });
            highlighted = [];
        }
        function highlight(el) {
            if (!el || el.classList.contains('pe-flow-related')) return;
            el.classList.add('pe-flow-related');
            highlighted.push(el);
        }
        function trace(target) {
            if (!active || !plan) return;
            var el = target && target.closest && target.closest('.pvt-node, .pvt-edge-group');
            if (el === hovered) return;
            clearFocus();
            if (!el || !root.contains(el)) return;
            hovered = el;
            graph.getDrawnEdges().forEach(function (edge) {
                var link = edge.getGraphElement();
                var from = edge.from.getGraphElement(), to = edge.to.getGraphElement();
                if (el !== link && el !== from && el !== to) return;
                highlight(link);
                highlight(from);
                highlight(to);
            });
            if (highlighted.length) root.classList.add('pe-flow-tracing');
        }
        root.addEventListener('pointerover', function (event) {
            if (!event.buttons && event.pointerType !== 'touch') trace(event.target);
        });
        root.addEventListener('pointerout', function (event) {
            if (hovered && !event.buttons) trace(event.relatedTarget);
        });
        root.addEventListener('pointerdown', clearFocus, true);
        root.addEventListener('pointerleave', clearFocus);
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
                if (original) drawer.updatePositions = position;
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
            clearFocus();
            signature = null;
            plan = arrange(graph.getCanvasNodes(), graph.getDrawnEdges(), startId);
            plan.items.forEach(function (item) {
                var node = item.node;
                node.x = item.x;
                node.y = item.y;
                node.vx = node.vy = 0;
                var element = node.getGraphElement();
                if (element) element.classList.toggle('pe-flow-main', !!item.main);
            });
            graph.getDrawnEdges().forEach(function (edge) {
                var el = edge.getGraphElement();
                var a = plan.items.get(edge.from.id), b = plan.items.get(edge.to.id);
                if (!el) return;
                var spine = !!(a && b && a.main && b.main && Math.abs(a.rank - b.rank) === 1);
                el.classList.toggle('pe-flow-spine', spine);
                el.dataset.flowRole = spine ? 'spine' : relationshipRole(edge);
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
            clearFocus();
            active = false;
            cancelAnimationFrame(decorationFrame);
            clearBridges(root);
            if (original) {
                drawer.updatePositions = original;
                if (graph.renderer.edgeSelection) original.call(drawer, graph.renderer.edgeSelection);
            }
            sizes.disconnect();
            simulation.getSimulation().force('mispFlow', null);
            if (resume) simulation.enable();
            controls.hidden = true;
            panel.classList.remove('pe-flow-active');
            trigger.classList.remove('active');
            trigger.setAttribute('aria-pressed', 'false');
            root.querySelectorAll('[data-flow-role]').forEach(function (el) {
                el.classList.remove('pe-flow-spine');
                delete el.dataset.flowRole;
            });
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

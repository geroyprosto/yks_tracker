import assert from 'node:assert/strict';
import test from 'node:test';
import {netGeometry, netScale} from '../src/lib/net-plot';

const series = (values: (number | null)[]) => values.map((value, i) => ({
  value, key: String(i), count: value === null ? 0 : 1, date: '2026-12-' + String(i * 3 + 2).padStart(2, '0'), label: String(i),
}));

test('small variations, negative nets and identical results have a finite readable scale', () => {
  assert.deepEqual(netScale([72, 86.5]).ticks, [70, 80, 90]);
  for (const values of [[0], [-3.5, -3.5], [54.5], [10, 10.25], [-8.25, 0, 3.25]]) {
    const {min, max, ticks} = netScale(values);
    assert.ok(min <= Math.min(...values) && max >= Math.max(...values));
    assert.ok(max > min && ticks.length >= 3);
    assert.equal(ticks.at(-1), max);
  }
});

test('a single result is centered, with no artificial trend or zero', () => {
  assert.equal(netGeometry(series([null]), 370, 190, true), null);
  const graph = netGeometry(series([54.5]), 370, 190, true)!;
  assert.equal(graph.marks[0].x, 185);
  assert.equal(graph.ribbons.length, 0);
});

test('missing values split curves and their decorative strands, while zero stays visible', () => {
  const graph = netGeometry(series([8, 0, null, -2, 12]), 760, 230, false)!;
  assert.equal(graph.ribbons.length, 2);
  assert.equal(graph.ribbons[0].end, graph.marks[1].x);
  assert.equal(graph.ribbons[1].start, graph.marks[3].x);
  assert.equal(graph.marks[2].y, null);
  assert.equal(graph.marks[1].y, graph.grid.find(tick => tick.tick === 0)?.y);
  for (const ribbon of graph.ribbons) {
    for (const path of [ribbon.line, ...ribbon.strands]) assert.doesNotMatch(path, /NaN|Infinity/);
  }
});

test('a narrow chart keeps all eight results and both edge dates, without crowded labels', () => {
  const data = series([72, 78, 75, 82, 79, 84, 81, 86.5]);
  const graph = netGeometry(data, 260, 176, true)!;
  assert.ok(graph.spacing >= 24);
  assert.equal(graph.marks.length, 8);
  assert.equal(graph.labels[0].date, '2026-12-02');
  assert.equal(graph.labels.at(-1)?.date, '2026-12-23');
  assert.ok(graph.labels.every(({x}, i, labels) => !i || x - labels[i - 1].x >= 50));
  assert.equal(netGeometry(data, 900, 230, true)!.labels.length, 8);
});

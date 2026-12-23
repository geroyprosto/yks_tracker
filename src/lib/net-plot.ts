import type {ExamPoint} from './exam-analysis';

type Vertex = {x: number; y: number};

/** Keep a readable vertical scale even for a flat series, fractional or negative nets. */
export function netScale(values: number[]) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const target = Math.max(1, (high - low) / 2.8);
  const power = 10 ** Math.floor(Math.log10(target));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * power >= target) ?? 10) * power;
  let min = Math.floor(low / step) * step;
  let max = Math.ceil(high / step) * step;
  if (max === min) { min -= step; max += step; }
  else if (max - min < step * 2) {
    if (low - min < max - high) min -= step;
    else max += step;
  }
  const ticks = Array.from({length: Math.round((max - min) / step) + 1}, (_, i) => min + i * step);
  return {min, max, ticks};
}

// Horizontal tangents at every turning point keep the curve inside the observed range.
// The lower strands progressively flatten towards the baseline, leaving the data untouched.
export function ribbonPath(vertices: Vertex[], bottom: number, depth = 0) {
  const coords = vertices.map(({x, y}, index) => {
    const amount = depth * (.8 + .12 * Math.sin(index * 1.6));
    return {x, y: y + (bottom - y) * amount};
  });
  const round = (value: number) => Math.round(value * 100) / 100;
  const slopes = coords.slice(1).map((p, i) => (p.y - coords[i].y) / (p.x - coords[i].x));
  const tangents = coords.map((_, i) => {
    if (!i) return slopes[0];
    if (i === slopes.length) return slopes[i - 1];
    const before = slopes[i - 1], after = slopes[i];
    return before * after <= 0 ? 0 : 2 * before * after / (before + after);
  });
  return coords.map(({x, y}, i) => {
    if (!i) return `M${round(x)} ${round(y)}`;
    const prev = coords[i - 1];
    const dx = (x - prev.x) / 3;
    return `C${round(prev.x + dx)} ${round(prev.y + dx * tangents[i - 1])} ${round(x - dx)} ${round(y - dx * tangents[i])} ${round(x)} ${round(y)}`;
  }).join(' ');
}

export function netGeometry(points: ExamPoint[], width: number, height: number, daily: boolean) {
  const values = points.flatMap(p => p.value === null ? [] : [p.value]);
  if (!values.length) return null;
  const {min, max, ticks} = netScale(values);
  const single = points.length === 1;
  const narrow = width < 420;
  const tickWidth = Math.max(...ticks.map(tick => String(tick).length)) * (narrow ? 8 : 10);
  const left = Math.max(narrow ? 38 : 54, tickWidth + (narrow ? 14 : 22));
  const right = width - (narrow ? 26 : 34);
  const axis = height - 31;
  const top = daily ? 20 : 32;
  const bottom = axis - 21;
  const y = (value: number) => top + (max - value) / (max - min) * (bottom - top);

  // The monthly plot uses calendar distances. On dense days share the available
  // space evenly so adjacent points can still be selected independently.
  const days = points.map(point => Number(point.date.slice(-2)));
  const dayStep = (right - left) / Math.max(1, days[days.length - 1] - days[0]);
  const calendar = daily && days.every((day, i) => !i || (day - days[i - 1]) * dayStep >= 32);
  const marks = points.map((point, index) => ({
    ...point,
    x: single ? width / 2 : left + (calendar ? (days[index] - days[0]) * dayStep : index * (right - left) / (points.length - 1)),
    y: point.value === null ? null : single ? axis * .52 : y(point.value),
  }));
  // Always retain the first and last date. Omit only intervening labels that would collide.
  let previous = -Infinity;
  const labels = marks.filter(({x}, i) => {
    const clearance = width < 670 ? 51 : 66;
    if (i && i < marks.length - 1 && (x - previous < clearance || right - x < clearance)) return false;
    previous = x;
    return true;
  });
  const segments: Vertex[][] = [];
  let segment: Vertex[] = [];
  for (const mark of marks) {
    if (mark.y === null) { segment = []; continue; }
    if (!segment.length) segments.push(segment);
    segment.push({x: mark.x, y: mark.y});
  }
  const ribbons = segments.filter(part => part.length > 1).map(part => ({
    line: ribbonPath(part, axis),
    start: part[0].x, end: part[part.length - 1].x,
    strands: Array.from({length: 20}, (_, i) => ribbonPath(part, axis, ((i + 1) / 20) ** 1.3)),
  }));
  const spacing = Math.min(44, ...marks.slice(1).map((point, i) => point.x - marks[i].x));
  return {marks, labels, ribbons, single, spacing, left, right, axis, grid: ticks.map(tick => ({tick, y: y(tick)}))};
}

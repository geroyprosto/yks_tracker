'use client';

import {type CSSProperties, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {ExamGrouping, ExamPoint} from '@/lib/exam-analysis';
import type {ExamRecord} from '@/lib/domain/types';
import {netGeometry} from '@/lib/net-plot';
import {formatDay} from '@/lib/ui';
import {ChartPoint, useChartTooltip, type ChartDetail} from './chart-tooltip';
import {NetHorizon} from './net-panel';

const number = new Intl.NumberFormat('tr-TR', {maximumFractionDigits: 2});

export function ExamPlot({points, exams, grouping, sectionLabel, title}: {
  points: ExamPoint[]; exams: ExamRecord[]; grouping: ExamGrouping | 'day'; sectionLabel: string; title?: string;
}) {
  const id = useId();
  const tooltip = useChartTooltip('net-tooltip');
  const daily = grouping === 'day';
  const canvas = useRef<HTMLDivElement>(null);
  const [{width, height}, setSize] = useState({width: 720, height: 220});

  // One coordinate system for the line, the labels and the HTML touch targets.
  useLayoutEffect(() => {
    const node = canvas.current!;
    const scroller = node.parentElement!;
    let first = true;
    const observer = new ResizeObserver(([entry]) => {
      const {width, height} = entry.contentRect;
      if (!width || !height) return; // inactive tab
      setSize({width, height});
      if (first) scroller.scrollLeft = scroller.scrollWidth - scroller.clientWidth;
      first = false;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const graph = useMemo(() => netGeometry(points, width, height, daily), [points, width, height, daily]);
  const names = useMemo(() => {
    const byKey = new Map<string, string[]>();
    for (const exam of exams) {
      if (daily && exam.total_net === null) continue;
      const key = daily ? exam.exam_date : exam.id;
      const group = byKey.get(key) ?? [];
      group.push(exam.name);
      byKey.set(key, group);
    }
    return byKey;
  }, [exams, daily]);

  function detail(point: ExamPoint): ChartDetail {
    const date = formatDay(point.date, grouping === 'month' ? {month: 'long', year: 'numeric'} : {day: 'numeric', month: 'long', year: 'numeric'});
    return {
      title: grouping === 'week' ? `${date} haftası` : date,
      value: `${number.format(point.value!)} net`,
      context: daily || grouping === 'exam' ? names.get(point.key)?.join(' · ')
        : `${point.count} denemenin ${grouping === 'month' ? 'aylık' : 'haftalık'} ortalaması`,
      note: daily ? `${sectionLabel} · ${point.count > 1 ? `${point.count} denemenin günlük ortalaması` : '1 deneme'}` : sectionLabel,
    };
  }

  if (!graph) return null;
  const {marks, labels, ribbons, single, spacing, left, right, axis, grid} = graph;
  const activeKey = tooltip.activeKey ?? marks.findLast(p => p.value !== null)?.key;
  const variant = daily ? `monthly-exam-plot-${width <= 480 ? 'mobile' : 'desktop'}` : 'exam-plot-canvas';
  const minWidth = (points.length - 1) * 26 + 76;
  const crowded = !single && (right - left) / (points.length - 1) < 54;
  return <div className="net-plot-scroll">
    <div ref={canvas} className={`net-plot-canvas ${variant}`} style={{minWidth, '--target-size': `${spacing}px`} as CSSProperties}
      role="group" aria-label={daily ? 'Günlük net ayrıntıları' : 'Deneme noktalarının ayrıntıları'}>
      {single && <NetHorizon single/>}
      <svg className="net-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={id + '-title'} aria-describedby={id + '-desc'}>
        <title id={id + '-title'}>{title ?? `${points.length} dönemlik net grafiği`}</title>
        <desc id={id + '-desc'}>{daily ? 'Yatay eksen AYIN GÜNÜ, dikey eksen NET. Aynı günün sonuçları ortalanır. Boş günler sıfır sayılmaz.' : 'Yatay eksen tarih, dikey eksen net. Eksik sonuçlar birleştirilmez.'}</desc>
        <defs>
          <linearGradient id={id + '-tide'} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--net-line)" stopOpacity=".25"/>
            <stop offset=".62" stopColor="var(--net-tide)" stopOpacity=".075"/>
            <stop offset="1" stopColor="var(--net-tide)" stopOpacity="0"/>
          </linearGradient>
          <radialGradient id={id + '-light'}>
            <stop stopColor="var(--net-line)" stopOpacity=".55"/>
            <stop offset="1" stopColor="var(--net-line)" stopOpacity="0"/>
          </radialGradient>
        </defs>
        {!single && grid.map(({tick, y}) => <g key={tick}>
          <line x1={left - 12} x2={right + 12} y1={y} y2={y} className="net-gridline"/>
          <text x={left - (width < 420 ? 12 : 20)} y={y} textAnchor="end" dy=".35em">{number.format(tick)}</text>
        </g>)}
        {ribbons.map(({start, end, line, strands}) => <g key={start}>
          <g className="net-strands">
            <path d={`${line} L${end} ${axis} H${start}Z`} fill={`url(#${id}-tide)`}/>
            {strands.map((d, i) => <path key={i} d={d} fill="none" stroke="var(--net-tide)"
              strokeWidth=".8" opacity={.52 * (1 - i / strands.length)}/>)}
          </g>
          <path d={line} fill="none" stroke="var(--net-line)" strokeWidth="2.6" strokeLinecap="round"/>
        </g>)}
        <line x1={single ? 10 : left} y1={axis} x2={single ? width - 10 : right} y2={axis} className="net-axis"/>
        {labels.map(({key, x, label}) => <g key={key}>
          <line x1={x} x2={x} y1={axis - 3} y2={axis + 4} className="net-tick"/>
          <text x={x} y={axis + 24} textAnchor="middle" className={activeKey === key ? 'net-current' : undefined}>{label}</text>
        </g>)}
        {marks.map(({key, value, x, y}) => y === null ? null : <g key={key}>
          {key === activeKey && <>
            <line x1={x} x2={x} y1={y} y2={axis} className="net-guide"/>
            <circle cx={x} cy={y} r={single ? 44 : 18} fill={`url(#${id}-light)`}/>
            <circle cx={x} cy={y} r={single ? 13 : 10} fill="var(--net-line)" opacity=".24"/>
          </>}
          <circle cx={x} cy={y} r={single ? 6 : 4.5} className={daily ? 'monthly-exam-point' : 'exam-plot-dot'}
            fill={key === activeKey ? 'var(--net-tip)' : 'var(--net-line)'}/>
          {!daily && (!crowded || key === activeKey) && <text x={x} y={y - 14} textAnchor="middle" className="exam-plot-value">{number.format(value!)}</text>}
        </g>)}
      </svg>
      {marks.map(point => point.y === null ? null : <ChartPoint key={point.key} pointKey={point.key}
        x={point.x / width * 100} y={point.y / height * 100} detail={detail(point)} tooltip={tooltip}/>)}
    </div>
    {tooltip.tooltip}
  </div>;
}

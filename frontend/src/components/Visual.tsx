import { Background, Controls, MarkerType, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import mermaid from 'mermaid';
import { useEffect, useId, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Fail } from './ui';

mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base',
  themeVariables: { primaryColor: '#fdf8ea', primaryBorderColor: '#1d1a14', primaryTextColor: '#1d1a14', lineColor: '#6f6650', fontFamily: 'Instrument Sans Variable' } });

interface Graph { title: string; nodes: { id: string; label: string; detail: string }[]; edges: { source: string; target: string; label: string }[] }

/** Layered layout: depth = shortest distance from a root. */
function layout(g: Graph) {
  const depth = new Map<string, number>();
  const targets = new Set(g.edges.map((e) => e.target));
  const queue = g.nodes.filter((n) => !targets.has(n.id)).map((n) => n.id);
  if (!queue.length) queue.push(g.nodes[0].id);
  queue.forEach((id) => depth.set(id, 0));
  for (let i = 0; i < queue.length; i++)
    for (const e of g.edges)
      if (e.source === queue[i] && !depth.has(e.target)) { depth.set(e.target, depth.get(queue[i])! + 1); queue.push(e.target); }
  const rows: string[][] = [];
  g.nodes.forEach((n) => (rows[depth.get(n.id) ?? 0] ??= []).push(n.id));
  const pos = new Map<string, { x: number; y: number }>();
  let y = 0;
  rows.filter(Boolean).forEach((row) => {
    for (let from = 0; from < row.length; from += 3) {
      const line = row.slice(from, from + 3);
      line.forEach((id, i) => pos.set(id, { x: (i - (line.length - 1) / 2) * 190, y }));
      y += 120;
    }
  });
  return pos;
}

function MapView({ g }: { g: Graph }) {
  const pos = layout(g);
  return (
    <div className="canvas">
      <ReactFlow fitView minZoom={0.2} nodesConnectable={false}
        nodes={g.nodes.map((n) => ({ id: n.id, position: pos.get(n.id)!, data: { label: <span title={n.detail}>{n.label}</span> } }))}
        edges={g.edges.map((e, i) => ({ id: String(i), source: e.source, target: e.target, label: e.label, markerEnd: { type: MarkerType.ArrowClosed } }))}>
        <Background gap={24} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

/** Mermaid source is built here from validated data; model text is only ever a sanitised label. */
function Flow({ g }: { g: Graph }) {
  const id = 'm' + useId().replace(/\W/g, '');
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const clean = (s: string) => s.replace(/["\[\]{}()<>|`#;\\]/g, ' ').trim() || ' ';
    const key = new Map(g.nodes.map((n, i) => [n.id, `n${i}`]));
    const src = ['flowchart TD', ...g.nodes.map((n, i) => `n${i}["${clean(n.label)}"]`),
      ...g.edges.map((e) => `${key.get(e.source)} -->${e.label ? `|"${clean(e.label)}"|` : ''} ${key.get(e.target)}`)].join('\n');
    mermaid.render(id, src).then((r) => setSvg(r.svg)).catch(() => setError('This flowchart could not be drawn.'));
  }, [g]);
  return error ? <Fail error={error} /> : <div className="mermaid-host" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export default function Visual({ type, spec }: { type: string; spec: any }) {
  return (
    <figure className="visual">
      <figcaption>{spec.title}</figcaption>
      {type === 'flowchart' && <Flow g={spec} />}
      {(type === 'concept_map' || type === 'tree') && <MapView g={spec} />}
      {type === 'comparison' && (
        <div className="scroll"><table>
          <thead><tr>{spec.columns.map((c: string, i: number) => <th key={i}>{c}</th>)}</tr></thead>
          <tbody>{spec.rows.map((r: string[], i: number) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table></div>
      )}
      {type === 'chart' && (
        <ResponsiveContainer width="100%" height={340}>
          <BarChart data={spec.data} margin={{ left: 8, right: 8 }}>
            <CartesianGrid vertical={false} stroke="#e3d9bd" />
            <XAxis dataKey="label" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} label={spec.unit ? { value: spec.unit, angle: -90, position: 'insideLeft' } : undefined} />
            <Tooltip />
            <Bar dataKey="value" fill="#9a7419" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </figure>
  );
}

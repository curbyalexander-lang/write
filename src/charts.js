// Column charts for the progress view: one measure per chart, one shared tooltip.
const SVG = 'http://www.w3.org/2000/svg';
const HEIGHT = 220;
const MARGIN = { top: 14, right: 8, bottom: 26, left: 48 };

function svg(name, attributes = {}, text) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function niceStep(max) {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((size) => size * power >= rough) * power;
  return Math.max(1, step);
}

const tooltip = document.getElementById('tooltip');

function showTooltip(event, text) {
  tooltip.textContent = text;
  tooltip.hidden = false;
  const { width, height } = tooltip.getBoundingClientRect();
  const x = Math.min(event.clientX + 12, window.innerWidth - width - 8);
  const above = event.clientY - height - 12;
  tooltip.style.left = `${Math.max(8, x)}px`;
  tooltip.style.top = `${above < 8 ? event.clientY + 16 : above}px`;
}

// points: [{ label, value, goal, detail }]
export function drawColumns(container, points, { color, label }) {
  tooltip.hidden = true;
  const width = Math.max(280, container.clientWidth - 24);
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const base = MARGIN.top + plotHeight;
  const highest = Math.max(4, ...points.map((point) => Math.max(point.value, point.goal ?? 0)));
  const step = niceStep(highest);
  const top = Math.ceil(highest / step) * step;
  const y = (value) => base - (value / top) * plotHeight;
  const band = plotWidth / points.length;
  const barWidth = Math.max(1.5, Math.min(24, band - 2, band * 0.7));

  const chart = svg('svg', { viewBox: `0 0 ${width} ${HEIGHT}`, height: HEIGHT, role: 'img', 'aria-label': label });

  for (let value = 0; value <= top; value += step) {
    chart.append(
      svg('line', { class: 'grid', x1: MARGIN.left, x2: width - MARGIN.right, y1: y(value), y2: y(value) }),
      svg('text', { x: MARGIN.left - 8, y: y(value) + 4, 'text-anchor': 'end' }, value.toLocaleString()),
    );
  }

  const labelEvery = Math.ceil(points.length / Math.floor(plotWidth / 64));
  points.forEach((point, index) => {
    const left = MARGIN.left + band * index;
    const group = svg('g');
    if (point.value > 0) {
      const x = left + (band - barWidth) / 2;
      const height = base - y(point.value);
      const radius = Math.min(4, barWidth / 2, height);
      group.append(
        svg('path', {
          class: 'bar-mark',
          fill: color,
          d: `M${x} ${base}v${radius - height}q0 ${-radius} ${radius} ${-radius}h${barWidth - 2 * radius}q${radius} 0 ${radius} ${radius}V${base}z`,
        }),
      );
    }
    const hit = svg('rect', { class: 'hit', x: left, y: MARGIN.top, width: band, height: plotHeight });
    hit.addEventListener('pointermove', (event) => showTooltip(event, point.detail));
    hit.addEventListener('pointerleave', () => { tooltip.hidden = true; });
    group.append(hit);
    chart.append(group);
    if ((points.length - 1 - index) % labelEvery === 0) {
      const last = index === points.length - 1;
      chart.append(
        svg('text', { x: last ? left + band : left + band / 2, y: HEIGHT - 6, 'text-anchor': last ? 'end' : 'middle' }, point.label),
      );
    }
  });

  // The goal can change from day to day, so its line steps with it.
  let path = '';
  points.forEach((point, index) => {
    const x = MARGIN.left + band * index;
    if (!point.goal) return;
    path += points[index - 1]?.goal ? `V${y(point.goal)}` : `M${x} ${y(point.goal)}`;
    path += `H${x + band}`;
  });
  if (path) chart.append(svg('path', { class: 'goal', d: path, 'pointer-events': 'none' }));

  container.replaceChildren(chart);
}

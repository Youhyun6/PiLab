// All SVG tools share this scale. Browser resizing scales the whole scene together.
export const PX_PER_CM = 24;
export const THREAD_START = { x: 170, y: 252 };
export const CIRCLE_CENTER = { x: 500, y: 252 };
export const MIN_LENGTH = 5;
export const MAX_LENGTH = 30;
export const DEFAULT_LENGTH = 10;
// The largest supported circle has a diameter under 10 cm.
export const RULER_LENGTH = 10;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const cmToPx = value => value * PX_PER_CM;
export const pxToCm = value => value / PX_PER_CM;
export const roundTo = (value, places = 2) => Number(value.toFixed(places));
export const radiusFromLength = length => cmToPx(length) / (2 * Math.PI);

// Round only for display. Geometry and calculator operands retain their values.
export function formatMeasurement(value) {
  const [whole, fraction] = value.toFixed(6).split('.');
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`;
}

// Use the inverse SVG transform: zoom, scrolling, and responsive scaling all work.
export function svgPoint(svg, clientX, clientY) {
  return new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM().inverse());
}

export function toRulerLocal(point, ruler) {
  const angle = ruler.angle * Math.PI / 180;
  const dx = point.x - ruler.x;
  const dy = point.y - ruler.y;
  return { x: dx * Math.cos(angle) + dy * Math.sin(angle), y: -dx * Math.sin(angle) + dy * Math.cos(angle) };
}

// Intersections with the ruler's actual measuring edge, including off-center
// chords. A nearby marker can attach to the visible line without revealing an
// ideal diameter or changing an unrelated measurement.
export function rulerCircleIntersections(ruler, circle) {
  if (!circle) return [];
  const center = toRulerLocal(circle, ruler);
  if (Math.abs(center.y) > circle.radius) return [];
  const halfChord = Math.sqrt(Math.max(0, circle.radius ** 2 - center.y ** 2));
  return [center.x - halfChord, center.x + halfChord]
    .filter(x => x >= -1e-8 && x <= cmToPx(RULER_LENGTH) + 1e-8)
    .map(x => clamp(pxToCm(x), 0, RULER_LENGTH));
}

export function snapMarkerToCircle(value, ruler, circle, tolerance) {
  const nearby = rulerCircleIntersections(ruler, circle)
    .filter(candidate => cmToPx(Math.abs(candidate - value)) <= tolerance)
    .sort((a, b) => Math.abs(a - value) - Math.abs(b - value));
  return nearby.length ? nearby[0] : value;
}

export function snapRulerToCenter(ruler, circle, tolerance) {
  if (!circle) return ruler;
  const center = toRulerLocal(circle, ruler);
  if (Math.abs(center.y) > tolerance || center.x < 0 || center.x > cmToPx(RULER_LENGTH)) return ruler;
  const angle = ruler.angle * Math.PI / 180;
  const zeroOffset = center.x - circle.radius;
  const along = Math.abs(zeroOffset) <= tolerance ? zeroOffset : 0;
  return { ...ruler,
    x: ruler.x - center.y * Math.sin(angle) + along * Math.cos(angle),
    y: ruler.y + center.y * Math.cos(angle) + along * Math.sin(angle)
  };
}

// Keep the rotated ruler and all its handles inside the SVG workbench.
export function constrainRuler(ruler, bounds = { x: 0, y: 0, width: 1000, height: 530 }) {
  const angle = ruler.angle * Math.PI / 180;
  const corners = [[-18, -37], [cmToPx(RULER_LENGTH) + 58, -37], [-18, 50], [cmToPx(RULER_LENGTH) + 58, 50]];
  const rotated = corners.map(([x, y]) => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) }));
  const xs = rotated.map(point => point.x);
  const ys = rotated.map(point => point.y);
  ruler.x = clamp(ruler.x, bounds.x + 12 - Math.min(...xs), bounds.x + bounds.width - 12 - Math.max(...xs));
  ruler.y = clamp(ruler.y, bounds.y + 14 - Math.min(...ys), bounds.y + bounds.height - 14 - Math.max(...ys));
  return ruler;
}

// A straight segment gradually becomes two exact SVG arcs, each no longer than
// half a circle. radius × angle always equals the original thread length.
export function threadArc(lengthCm, progress) {
  const length = cmToPx(lengthCm);
  const t = clamp(progress, 0, 1);
  const straightCenter = THREAD_START.x + length / 2;
  const cx = straightCenter + (CIRCLE_CENTER.x - straightCenter) * t;
  const cy = CIRCLE_CENTER.y;
  if (t < 0.00001) return `M ${THREAD_START.x} ${cy} L ${THREAD_START.x + length} ${cy}`;
  const halfAngle = Math.PI * t;
  const radius = length / (2 * halfAngle);
  // Keep the mean height fixed while bending; this avoids a jump at t = 0.
  const meanOffset = radius * Math.sin(halfAngle) / halfAngle;
  const halfWidth = radius * Math.sin(halfAngle);
  const edgeY = cy + radius * Math.cos(halfAngle) - meanOffset;
  const middleY = cy + radius - meanOffset;
  return `M ${cx - halfWidth} ${edgeY} A ${radius} ${radius} 0 0 0 ${cx} ${middleY} A ${radius} ${radius} 0 0 0 ${cx + halfWidth} ${edgeY}`;
}

export function validObservation(value) {
  return /^(?:\d+\.?\d*|\.\d+)$/.test(value.trim()) && Number(value) > 0 && Number(value) <= 10000;
}

// A tiny recursive-descent parser. It handles precedence and unary minus without
// eval(), Function(), or executing any student-entered text.
export function calculate(expression) {
  const source = expression.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s/g, '');
  if (!source || source.length > 120) throw new Error('식을 다시 확인해 주세요.');
  // Scientific notation permits chaining a very large/small prior result.
  const tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[+*/()-]/gi);
  if (!tokens || tokens.join('') !== source) throw new Error('숫자와 계산 기호를 확인해 주세요.');
  let cursor = 0;
  function factor() {
    const token = tokens[cursor++];
    if (token === '-') return -factor();
    if (token === '+') return factor();
    if (token === '(') {
      const result = sum();
      if (tokens[cursor++] !== ')') throw new Error('괄호를 확인해 주세요.');
      return result;
    }
    if (token === undefined || !/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) throw new Error('식을 끝까지 입력해 주세요.');
    return Number(token);
  }
  function product() {
    let result = factor();
    while (tokens[cursor] === '*' || tokens[cursor] === '/') {
      const operator = tokens[cursor++];
      const next = factor();
      if (operator === '/' && next === 0) throw new Error('0으로 나눌 수 없어요.');
      result = operator === '*' ? result * next : result / next;
    }
    return result;
  }
  function sum() {
    let result = product();
    while (tokens[cursor] === '+' || tokens[cursor] === '-') {
      const operator = tokens[cursor++];
      const next = product();
      result = operator === '+' ? result + next : result - next;
    }
    return result;
  }
  const result = sum();
  if (cursor !== tokens.length || !Number.isFinite(result)) throw new Error('식을 다시 확인해 주세요.');
  return result;
}


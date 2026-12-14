import { PX_PER_CM, RULER_LENGTH, CIRCLE_CENTER, clamp, cmToPx, pxToCm, roundTo, formatMeasurement, svgPoint, toRulerLocal, constrainRuler, rulerCircleIntersections, snapMarkerToCircle, snapRulerToCenter } from './math.js?v=20261214.1';

export function createRuler(svg, { onMeasure, hasCircle, getCircle, onChange = () => {} }) {
  const layer = document.querySelector('#ruler-layer');
  const panel = document.querySelector('#ruler-panel');
  const ns = 'http://www.w3.org/2000/svg';
  const state = { x: 305, y: 365, angle: 0, a: 0, b: 1, measured: false };
  const aInput = document.querySelector('#marker-a');
  const bInput = document.querySelector('#marker-b');
  const angleInput = document.querySelector('#ruler-angle');
  const output = document.querySelector('#measurement-output');
  const bubble = document.querySelector('#measurement-bubble');
  const canvas = document.querySelector('#canvas-wrap');
  const guidance = document.querySelector('#ruler-guidance');
  const snapInput = document.querySelector('#ruler-snap');
  const settings = document.querySelector('#ruler-settings');
  let drag = null;
  let keyboardDraft = null;
  const width = cmToPx(RULER_LENGTH);
  function element(tag, attrs, parent = layer, text) {
    const node = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }
  const body = element('g', { class: 'svg-draggable', tabindex: 0, role: 'group', 'aria-label': '자 몸통. 방향키로 이동하세요.' });
  element('rect', { x: -12, y: 0, width: width + 24, height: 50, rx: 5, class: 'ruler-body' }, body);
  for (let mm = 0; mm <= RULER_LENGTH * 10; mm++) {
    const x = mm * PX_PER_CM / 10;
    element('line', { x1: x, x2: x, y1: 0, y2: mm % 10 === 0 ? 20 : mm % 5 === 0 ? 13 : 8, class: 'ruler-tick' }, body);
    if (mm % 10 === 0) element('text', { x, y: 36, 'text-anchor': 'middle', class: 'ruler-number' }, body, mm / 10);
  }
  element('text', { x: width - 6, y: 46, 'text-anchor': 'end', 'font-size': 9, fill: '#718063' }, body, 'cm');
  const measureLine = element('line', { y1: 0, y2: 0, stroke: '#bc773e', 'stroke-width': 2.5, 'pointer-events': 'none' });
  function createMarker(key, label) {
    const marker = element('g', { class: 'svg-draggable', tabindex: 0, role: 'slider', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': RULER_LENGTH });
    element('rect', { x: -18, y: -37, width: 36, height: 55, fill: 'transparent' }, marker);
    element('path', { d: 'M0 0V-11', stroke: '#bc773e', 'stroke-width': 2.5 }, marker);
    element('circle', { cx: 0, cy: 0, r: 3.5, class: 'measurement-contact' }, marker);
    element('circle', { cx: 0, cy: -23, r: 12, class: 'ruler-marker' }, marker);
    element('circle', { cx: 0, cy: -23, r: 3, fill: '#fffefa' }, marker);
    marker.addEventListener('pointerdown', event => startDrag(event, key, marker));
    marker.addEventListener('keydown', event => {
      let next = keyboardDraft?.key === key ? keyboardDraft.value : state[key];
      if (['ArrowRight', 'ArrowUp'].includes(event.key)) next += event.shiftKey ? 1 : .1;
      else if (['ArrowLeft', 'ArrowDown'].includes(event.key)) next -= event.shiftKey ? 1 : .1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = RULER_LENGTH;
      else return;
      event.preventDefault();
      next = roundTo(clamp(next, 0, RULER_LENGTH), 8);
      keyboardDraft = { key, value: next };
      state[key] = snapInput.checked && !event.altKey ? snapMarkerToCircle(next, state, getCircle(), snapTolerance()) : next;
      state.measured = true;
      render();
      onMeasure();
    });
    marker.addEventListener('blur', () => { keyboardDraft = null; });
    return marker;
  }
  const markerA = createMarker('a', '첫 번째 측정 표시');
  const markerB = createMarker('b', '두 번째 측정 표시');
  const rotate = element('g', { transform: `translate(${width + 35} 0)`, class: 'svg-draggable', tabindex: 0, role: 'slider', 'aria-label': '자 회전. 방향키로 각도를 조절하세요.', 'aria-valuemin': -180, 'aria-valuemax': 180 });
  element('line', { x1: -23, x2: -13, y1: 0, y2: 0, stroke: '#a4b48b' }, rotate);
  element('circle', { r: 23, fill: 'transparent' }, rotate);
  element('circle', { r: 13, class: 'ruler-knob' }, rotate);
  element('path', { d: 'M-5 2a5 5 0 1 1 8 2M-5-3v5h5', fill: 'none', stroke: '#718b65', 'stroke-width': 1.5 }, rotate);
  function render() {
    constrainRuler(state, svg.viewBox.baseVal);
    layer.setAttribute('transform', `translate(${state.x} ${state.y}) rotate(${state.angle})`);
    markerA.setAttribute('transform', `translate(${cmToPx(state.a)} 0)`);
    markerB.setAttribute('transform', `translate(${cmToPx(state.b)} 0)`);
    markerA.setAttribute('aria-valuenow', state.a);
    markerB.setAttribute('aria-valuenow', state.b);
    markerA.setAttribute('aria-valuetext', `${formatMeasurement(state.a)} 센티미터`);
    markerB.setAttribute('aria-valuetext', `${formatMeasurement(state.b)} 센티미터`);
    rotate.setAttribute('aria-valuenow', state.angle);
    measureLine.setAttribute('x1', cmToPx(state.a));
    measureLine.setAttribute('x2', cmToPx(state.b));
    aInput.value = state.a;
    bInput.value = state.b;
    angleInput.value = state.angle;
    output.innerHTML = `${state.measured ? formatMeasurement(Math.abs(state.b - state.a)) : '—'}<span> cm</span>`;
    document.querySelector('#angle-output').textContent = `${state.angle}°`;
    const { centered, aOnLine, bOnLine, bothEnds } = alignment();
    markerA.classList.toggle('snapped', aOnLine);
    markerB.classList.toggle('snapped', bOnLine);
    guidance.textContent = centered ? (bothEnds ? '중심과 양 끝에 맞았어요 ✓' : Math.abs(state.a) < 1e-7 && aOnLine ? '0은 맞췄어요. 끝점을 오른쪽 끝으로 옮겨요.' : '중심을 지나요 · 두 점을 선에 맞춰요') : '자를 원의 중심에 맞춰요.';
    guidance.style.color = centered ? '#4f6e45' : '';
    onChange();
    positionBubble();
  }
  function alignment() {
    const center = toRulerLocal(CIRCLE_CENTER, state);
    const centered = hasCircle() && Math.abs(center.y) < 1e-7 && center.x >= 0 && center.x <= width;
    const intersections = rulerCircleIntersections(state, getCircle());
    const aOnLine = intersections.some(value => Math.abs(state.a - value) < 1e-7);
    const bOnLine = intersections.some(value => Math.abs(state.b - value) < 1e-7);
    const bothEnds = aOnLine && bOnLine && Math.abs(state.a - state.b) > 1e-7;
    return { centered, aOnLine, bOnLine, bothEnds, valid: state.measured && centered && bothEnds };
  }
  function positionBubble() {
    if (bubble.hidden || !layer.getScreenCTM()) return;
    // HTML keeps the value large and upright while the SVG ruler turns or scales.
    const matrix = layer.getScreenCTM();
    const anchor = new DOMPoint(cmToPx((state.a + state.b) / 2), 0).matrixTransform(matrix);
    const box = canvas.getBoundingClientRect();
    const angle = state.angle * Math.PI / 180;
    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    const gap = 32 + Math.abs(Math.sin(angle)) * width / 2 + Math.abs(Math.cos(angle)) * height / 2;
    const left = anchor.x - box.left + Math.sin(angle) * gap - width / 2;
    const top = anchor.y - box.top - Math.cos(angle) * gap - height / 2;
    const candidates = [{ left, top }];
    const circle = getCircle();
    let circleBox = null;
    if (circle) {
      const sceneMatrix = svg.getScreenCTM();
      const circleCenter = new DOMPoint(circle.x, circle.y).matrixTransform(sceneMatrix);
      const radius = circle.radius * Math.hypot(sceneMatrix.a, sceneMatrix.b) + 16;
      circleBox = { left: circleCenter.x - box.left - radius, top: circleCenter.y - box.top - radius, width: radius * 2, height: radius * 2 };
      // Prefer a nearby position, then try outside each side of the circle.
      candidates.push(
        { left: circleBox.left + radius - width / 2, top: circleBox.top - height - 8 },
        { left: circleBox.left + circleBox.width + 8, top: circleBox.top + radius - height / 2 },
        { left: circleBox.left - width - 8, top: circleBox.top + radius - height / 2 },
        { left: circleBox.left + radius - width / 2, top: circleBox.top + circleBox.height + 8 }
      );
    }
    const overlap = (a, b) => Math.max(0, Math.min(a.left + width, b.left + b.width) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + height, b.top + b.height) - Math.max(a.top, b.top));
    const positions = candidates.map(candidate => ({
      left: clamp(candidate.left, 8, Math.max(8, canvas.clientWidth - width - 8)),
      top: clamp(candidate.top, 8, Math.max(8, canvas.clientHeight - height - 8))
    }));
    positions.sort((a, b) => (circleBox ? overlap(a, circleBox) - overlap(b, circleBox) : 0) || Math.hypot(a.left - left, a.top - top) - Math.hypot(b.left - left, b.top - top));
    bubble.style.left = `${positions[0].left}px`;
    bubble.style.top = `${positions[0].top}px`;
  }
  function snapTolerance() {
    const matrix = svg.getScreenCTM();
    const circle = getCircle();
    // A larger screen-sized target helps touch users; the radius cap keeps the
    // two ends of small circles distinct.
    return Math.min(clamp(12 / Math.hypot(matrix.a, matrix.b), 2, 16), circle ? circle.radius * .45 : 16);
  }
  function startDrag(event, mode, target) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    keyboardDraft = null;
    const point = svgPoint(svg, event.clientX, event.clientY);
    const markerOffset = mode === 'a' || mode === 'b' ? toRulerLocal(point, state).x - cmToPx(state[mode]) : 0;
    drag = { mode, pointerId: event.pointerId, point, x: state.x, y: state.y, markerOffset, snapTarget: null };
    target.setPointerCapture(event.pointerId);
    target.focus({ preventScroll: true });
  }
  body.addEventListener('pointerdown', event => startDrag(event, 'body', body));
  rotate.addEventListener('pointerdown', event => startDrag(event, 'rotate', rotate));
  layer.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const point = svgPoint(svg, event.clientX, event.clientY);
    if (drag.mode === 'body') {
      state.x = clamp(drag.x + point.x - drag.point.x, 30, 940);
      state.y = clamp(drag.y + point.y - drag.point.y, 65, 460);
      if (snapInput.checked && !event.altKey) Object.assign(state, snapRulerToCenter(state, getCircle(), snapTolerance()));
    } else if (drag.mode === 'rotate') {
      state.angle = Math.round(Math.atan2(point.y - state.y, point.x - state.x) * 180 / Math.PI);
    } else {
      const value = clamp(pxToCm(toRulerLocal(point, state).x - drag.markerOffset), 0, RULER_LENGTH);
      if (snapInput.checked && !event.altKey) {
        const tolerance = snapTolerance();
        const held = drag.snapTarget !== null && cmToPx(Math.abs(value - drag.snapTarget)) <= tolerance * 1.4;
        state[drag.mode] = held ? drag.snapTarget : snapMarkerToCircle(value, state, getCircle(), tolerance);
        drag.snapTarget = rulerCircleIntersections(state, getCircle()).find(candidate => Math.abs(candidate - state[drag.mode]) < 1e-10) ?? null;
      } else {
        state[drag.mode] = value;
        drag.snapTarget = null;
      }
      state.measured = true;
      onMeasure();
    }
    render();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) layer.addEventListener(type, () => { drag = null; });
  body.addEventListener('keydown', event => {
    const distance = event.shiftKey ? 24 : 2.4;
    const next = keyboardDraft?.key === 'body' ? { ...keyboardDraft } : { key: 'body', x: state.x, y: state.y };
    if (event.key === 'ArrowLeft') next.x -= distance;
    else if (event.key === 'ArrowRight') next.x += distance;
    else if (event.key === 'ArrowUp') next.y -= distance;
    else if (event.key === 'ArrowDown') next.y += distance;
    else return;
    event.preventDefault();
    keyboardDraft = next;
    state.x = clamp(next.x, 30, 940);
    state.y = clamp(next.y, 65, 460);
    if (snapInput.checked && !event.altKey) Object.assign(state, snapRulerToCenter(state, getCircle(), snapTolerance()));
    render();
  });
  body.addEventListener('blur', () => { keyboardDraft = null; });
  rotate.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(event.key)) return;
    event.preventDefault();
    state.angle = event.key === 'Home' ? 0 : clamp(state.angle + (['ArrowRight', 'ArrowUp'].includes(event.key) ? 1 : -1) * (event.shiftKey ? 15 : 1), -180, 180);
    render();
  });
  for (const [input, key] of [[aInput, 'a'], [bInput, 'b']]) input.addEventListener('input', () => {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || value < 0 || value > RULER_LENGTH) { input.setAttribute('aria-invalid', 'true'); return; }
    input.removeAttribute('aria-invalid');
    keyboardDraft = null;
    state[key] = value;
    state.measured = true;
    // Keep typing natural: don't overwrite the active field until it loses focus.
    const draft = input.value;
    render();
    input.value = draft;
    onMeasure();
  });
  for (const [input, key] of [[aInput, 'a'], [bInput, 'b']]) input.addEventListener('blur', () => {
    if (snapInput.checked) state[key] = snapMarkerToCircle(state[key], state, getCircle(), snapTolerance());
    input.removeAttribute('aria-invalid');
    render();
  });
  snapInput.addEventListener('change', render);
  angleInput.addEventListener('input', () => { state.angle = Number(angleInput.value); render(); });
  function show() { layer.removeAttribute('hidden'); panel.hidden = false; bubble.hidden = false; render(); }
  function hide() { layer.setAttribute('hidden', ''); panel.hidden = true; bubble.hidden = true; drag = null; }
  function alignZero() {
    const circle = getCircle();
    if (!circle) return false;
    keyboardDraft = null;
    Object.assign(state, { x: circle.x - circle.radius, y: circle.y, angle: 0, a: 0, b: 1, measured: false });
    render();
    return true;
  }
  function placeBelow() {
    const circle = getCircle();
    if (!circle) return;
    keyboardDraft = null;
    Object.assign(state, { x: circle.x - circle.radius - 28, y: circle.y + circle.radius + 52, angle: 0, a: 0, b: 1, measured: false });
    render();
  }
  function reset(restoreDefaults = false) {
    hide();
    keyboardDraft = null;
    aInput.removeAttribute('aria-invalid');
    bInput.removeAttribute('aria-invalid');
    if (restoreDefaults) {
      snapInput.checked = snapInput.defaultChecked;
      settings.open = false;
    }
    Object.assign(state, { x: 305, y: 365, angle: 0, a: 0, b: 1, measured: false });
    render();
  }
  new ResizeObserver(positionBubble).observe(canvas);
  render();
  return {
    show, hide, reset, alignZero, placeBelow,
    focusEnd: () => markerB.focus({ preventScroll: true }),
    focusMeasurement: () => (alignment().centered ? markerB : body).focus({ preventScroll: true }),
    getMeasurement: () => state.measured ? Math.abs(state.b - state.a) : null,
    isDiameterAligned: () => alignment().valid,
    isPrecisionEnabled: () => snapInput.checked,
    isVisible: () => !panel.hidden
  };
}


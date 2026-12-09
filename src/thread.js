import { PX_PER_CM, THREAD_START, MIN_LENGTH, MAX_LENGTH, DEFAULT_LENGTH, cmToPx, pxToCm, clamp, roundTo, svgPoint, threadArc } from './math.js?v=20261209.2';
import { animate } from './animation.js?v=20261209.2';

export function createThread(svg, { onLengthChange, onCircleReady }) {
  const path = document.querySelector('#thread-path');
  const endpoint = document.querySelector('#thread-end');
  const scale = document.querySelector('#thread-scale');
  const spool = document.querySelector('#spool');
  const label = document.querySelector('#thread-label');
  const hint = document.querySelector('#drag-hint');
  const center = document.querySelector('#circle-center');
  const cutMark = document.querySelector('#cut-mark');
  let length = DEFAULT_LENGTH;
  let phase = 'pull';
  let pointerId = null;
  let cancelAnimation = () => {};
  let cutTimer;

  // Ruler ticks use the very same PX_PER_CM as the circle and movable ruler.
  const ns = 'http://www.w3.org/2000/svg';
  const backing = document.createElementNS(ns, 'rect');
  Object.entries({ x: THREAD_START.x, y: 290, width: cmToPx(30), height: 36, rx: 3, fill: '#f0f1e7' }).forEach(([k, v]) => backing.setAttribute(k, v));
  scale.append(backing);
  for (let mm = 0; mm <= 300; mm++) {
    const x = THREAD_START.x + mm * PX_PER_CM / 10;
    const tick = document.createElementNS(ns, 'line');
    Object.entries({ x1: x, x2: x, y1: 290, y2: 290 + (mm % 10 === 0 ? 12 : mm % 5 === 0 ? 8 : 4), stroke: '#99a68c', 'stroke-width': .8 }).forEach(([k, v]) => tick.setAttribute(k, v));
    scale.append(tick);
    if (mm % 20 === 0) {
      const text = document.createElementNS(ns, 'text');
      Object.entries({ x, y: 319, 'text-anchor': 'middle', fill: '#7b886e', 'font-size': 12 }).forEach(([k, v]) => text.setAttribute(k, v));
      text.textContent = mm / 10;
      scale.append(text);
    }
  }

  function render() {
    label.removeAttribute('hidden');
    path.setAttribute('d', threadArc(length, 0));
    const endX = THREAD_START.x + cmToPx(length);
    endpoint.setAttribute('transform', `translate(${endX} ${THREAD_START.y})`);
    endpoint.setAttribute('aria-valuenow', length);
    endpoint.setAttribute('aria-valuetext', `${length.toFixed(1)} 센티미터`);
    label.setAttribute('x', THREAD_START.x + cmToPx(length) / 2);
    label.setAttribute('y', 222);
    label.textContent = `${length.toFixed(1)} cm`;
    hint.setAttribute('x', Math.min(800, Math.max(320, endX)));
    hint.setAttribute('y', 370);
    sizeControls();
  }
  function setLength(value) {
    if (phase !== 'pull' || !Number.isFinite(value)) return;
    length = roundTo(clamp(value, MIN_LENGTH, MAX_LENGTH), 1);
    render();
    onLengthChange(length);
  }
  endpoint.addEventListener('pointerdown', event => {
    if (phase !== 'pull' || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    pointerId = event.pointerId;
    endpoint.setPointerCapture(pointerId);
    endpoint.focus({ preventScroll: true });
  });
  endpoint.addEventListener('pointermove', event => {
    if (pointerId !== event.pointerId) return;
    const point = svgPoint(svg, event.clientX, event.clientY);
    setLength(pxToCm(point.x - THREAD_START.x));
  });
  const endDrag = () => { pointerId = null; };
  endpoint.addEventListener('pointerup', endDrag);
  endpoint.addEventListener('pointercancel', endDrag);
  endpoint.addEventListener('lostpointercapture', endDrag);
  endpoint.addEventListener('keydown', event => {
    const step = event.shiftKey ? 1 : .1;
    let next = length;
    if (['ArrowRight', 'ArrowUp'].includes(event.key)) next += step;
    else if (['ArrowLeft', 'ArrowDown'].includes(event.key)) next -= step;
    else if (event.key === 'Home') next = MIN_LENGTH;
    else if (event.key === 'End') next = MAX_LENGTH;
    else return;
    event.preventDefault();
    setLength(next);
  });
  function cut() {
    if (phase !== 'pull') return;
    phase = 'cut';
    endpoint.hidden = true;
    endpoint.setAttribute('hidden', '');
    hint.hidden = true;
    hint.setAttribute('hidden', '');
    document.querySelector('#spool-tail').setAttribute('visibility', 'hidden');
    spool.style.opacity = '.3';
    cutMark.removeAttribute('hidden');
    cutMark.setAttribute('transform', `translate(${THREAD_START.x} ${THREAD_START.y})`);
    cutMark.firstElementChild.classList.add('cutting');
    cutTimer = setTimeout(() => cutMark.setAttribute('hidden', ''), 450);
  }
  function makeCircle() {
    if (phase !== 'cut') return;
    phase = 'bending';
    scale.setAttribute('hidden', '');
    spool.style.opacity = '0';
    label.setAttribute('hidden', '');
    cancelAnimation = animate({ update: progress => path.setAttribute('d', threadArc(length, progress)), complete: () => {
      phase = 'circle';
      center.removeAttribute('hidden');
      onCircleReady();
    } });
  }
  function reset() {
    cancelAnimation();
    clearTimeout(cutTimer);
    pointerId = null;
    phase = 'pull';
    length = DEFAULT_LENGTH;
    endpoint.removeAttribute('hidden');
    hint.removeAttribute('hidden');
    scale.removeAttribute('hidden');
    center.setAttribute('hidden', '');
    cutMark.setAttribute('hidden', '');
    cutMark.firstElementChild.classList.remove('cutting');
    document.querySelector('#spool-tail').removeAttribute('visibility');
    spool.style.opacity = '1';
    render();
  }
  // Keep the drag handle and its value readable even when the scene fits a phone.
  function sizeControls() {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const scale = Math.hypot(matrix.a, matrix.b);
    if (scale <= 0) return;
    const circles = endpoint.querySelectorAll('circle');
    circles[0].setAttribute('r', 24 / scale);
    circles[1].setAttribute('r', 10 / scale);
    circles[2].setAttribute('r', 3 / scale);
    label.style.fontSize = `${21 / scale}px`;
    hint.style.fontSize = `${12 / scale}px`;
  }
  new ResizeObserver(sizeControls).observe(svg);
  render();
  return { setLength, cut, makeCircle, reset, getLength: () => length, getPhase: () => phase };
}


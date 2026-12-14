import { calculate, clamp } from './math.js?v=20261214.1';

export function createCalculator({ onClose, getMeasuredValue, getCircumference, onChange = () => {} }) {
  const panel = document.querySelector('#calculator');
  const container = document.querySelector('#canvas-wrap');
  const display = document.querySelector('.calculator-display');
  const expressionDisplay = document.querySelector('#calculator-expression');
  const resultDisplay = document.querySelector('#calculator-result');
  const keyContainer = document.querySelector('#calculator-keys');
  const measurementKey = document.querySelector('#use-measurement');
  const circumferenceKey = document.querySelector('#use-circumference');
  let expression = '';
  let finished = false;
  let lastResult = '';
  let drag = null;
  let opener;
  const keys = ['C', '⌫', '÷', '×', '7', '8', '9', '−', '4', '5', '6', '+', '1', '2', '3', '=', '0', '.'];
  const labels = { C: '모두 지우기', '⌫': '한 글자 지우기', '÷': '나누기', '×': '곱하기', '−': '빼기', '+': '더하기', '=': '계산하기', '.': '소수점' };
  for (const key of keys) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = key === 'C' ? '지움' : key;
    button.dataset.key = key;
    button.setAttribute('aria-label', labels[key] || key);
    if (key === '0') button.classList.add('wide');
    if (key === '=') button.classList.add('equals');
    else if (['C', '⌫', '÷', '×', '−', '+'].includes(key)) button.classList.add('operator');
    button.addEventListener('click', () => enter(key));
    keyContainer.append(button);
  }
  function enter(key) {
    if (key === 'C') { expression = ''; finished = false; lastResult = ''; }
    else if (key === '⌫') { expression = expression.slice(0, -1); finished = false; }
    else if (key === '=') {
      try {
        const result = calculate(expression);
        lastResult = String(result);
        const visibleResult = String(Number(result.toPrecision(15)));
        expressionDisplay.textContent = `${expression} =`;
        resultDisplay.textContent = visibleResult;
        resultDisplay.style.fontSize = visibleResult.length > 15 ? '1.1rem' : '';
        finished = true;
      } catch (error) {
        expressionDisplay.textContent = expression || '아직 입력한 식이 없어요';
        resultDisplay.textContent = error.message;
        resultDisplay.style.fontSize = '.875rem';
        finished = false;
      }
      onChange();
      return;
    } else {
      if (finished) {
        expression = /^[\d.(]$/.test(key) ? '' : lastResult;
        finished = false;
      }
      if (expression.length < 120) expression += key;
    }
    renderInput();
  }
  function renderInput() {
    expressionDisplay.textContent = expression ? '내가 입력한 식' : '식을 입력해 보세요';
    resultDisplay.textContent = expression || '0';
    resultDisplay.style.fontSize = expression.length > 16 ? '1.1rem' : '';
    onChange();
  }
  function refreshMeasurement() {
    const circumference = getCircumference();
    circumferenceKey.disabled = !Number.isFinite(circumference) || circumference <= 0;
    const value = getMeasuredValue();
    const available = Number.isFinite(value) && value > 0;
    measurementKey.disabled = !available;
    measurementKey.title = available ? `측정값 ${value} cm를 넣어요.` : '자의 두 표시를 원의 양 끝에 맞춰 주세요.';
    return available ? value : null;
  }
  function insertValue(value) {
    if (!Number.isFinite(value) || value <= 0) return;
    // Transfer the actual marker distance, without display rounding or evaluation.
    if (finished) expression = '';
    const operand = String(value);
    const trailingNumber = /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
    const next = trailingNumber.test(expression) ? expression.replace(trailingNumber, operand)
      : `${expression}${expression.endsWith(')') ? '×' : ''}${operand}`;
    if (next.length > 120) return;
    expression = next;
    finished = false;
    renderInput();
    display.focus({ preventScroll: true });
  }
  measurementKey.addEventListener('click', () => insertValue(refreshMeasurement()));
  circumferenceKey.addEventListener('click', () => insertValue(getCircumference()));
  panel.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') { event.preventDefault(); hide(); return; }
    const mapping = { '*': '×', '/': '÷', '-': '−', Enter: '=', '=': '=', Backspace: '⌫', Delete: 'C', c: 'C', C: 'C' };
    // Enter on a focused button retains normal button activation.
    if (event.key === 'Enter' && event.target.tagName === 'BUTTON') return;
    const key = mapping[event.key] || (/^[\d.+()]$/.test(event.key) ? event.key : null);
    if (key) { event.preventDefault(); enter(key); }
  });
  function place(left, top) {
    panel.style.left = `${clamp(left, 0, Math.max(0, container.clientWidth - panel.offsetWidth))}px`;
    panel.style.top = `${clamp(top, 0, Math.max(0, container.clientHeight - panel.offsetHeight))}px`;
  }
  function show(trigger) {
    opener = trigger || document.activeElement;
    refreshMeasurement();
    panel.hidden = false;
    place(panel.offsetLeft, panel.offsetTop);
    display.focus({ preventScroll: true });
  }
  function hide(restoreFocus = true) {
    panel.hidden = true;
    drag = null;
    if (restoreFocus && opener instanceof HTMLElement && opener.isConnected && !opener.hidden) opener.focus({ preventScroll: true });
    onClose();
  }
  const header = document.querySelector('#calculator-drag');
  header.addEventListener('keydown', event => {
    if (event.target !== header) return;
    const delta = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[event.key];
    if (!delta) return;
    event.preventDefault();
    place(panel.offsetLeft + delta[0], panel.offsetTop + delta[1]);
  });
  header.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
    event.preventDefault();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: panel.offsetLeft, top: panel.offsetTop };
    header.setPointerCapture(event.pointerId);
  });
  header.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    place(drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) header.addEventListener(type, () => { drag = null; });
  document.querySelector('#calculator-close').addEventListener('click', () => hide());
  panel.querySelectorAll('[data-move]').forEach(button => button.addEventListener('click', () => {
    const offsets = { left: [-20, 0], right: [20, 0], up: [0, -20], down: [0, 20] };
    const [dx, dy] = offsets[button.dataset.move];
    place(panel.offsetLeft + dx, panel.offsetTop + dy);
  }));
  new ResizeObserver(() => { if (!panel.hidden) place(panel.offsetLeft, panel.offsetTop); }).observe(container);
  return {
    show, hide, refreshMeasurement,
    getResult: () => finished ? Number(lastResult) : null,
    evaluate: () => enter('='),
    reset(restoreDefaults = false) {
      if (restoreDefaults) {
        panel.scrollTop = 0;
        panel.style.removeProperty('left');
        panel.style.removeProperty('top');
      }
      hide(false);
      enter('C');
    },
    isVisible: () => !panel.hidden
  };
}


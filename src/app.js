import { createThread } from './thread.js?v=20261214.1';
import { createRuler } from './ruler.js?v=20261214.1';
import { createCalculator } from './calculator.js?v=20261214.1';
import { createNotebook } from './notebook.js?v=20261214.1';
import { createDiscovery } from './discovery.js?v=20261214.1';
import { CIRCLE_CENTER, DEFAULT_LENGTH, radiusFromLength, validObservation } from './math.js?v=20261214.1';

const $ = selector => document.querySelector(selector);
const state = { tool: 'thread', phase: 'pull', step: 'measure', pulled: false, measured: false, calculated: false, experiment: 1, completed: 0 };
const mainAction = $('#main-action');
const lengthInput = $('#thread-length');
const guides = {
  1: '실 끝을 당겨 보세요.',
  2: '길이를 정했다면 잘라요.',
  3: '실을 구부려 원을 만들어요.',
  4: '자를 원의 중심으로 옮겨 지름을 재요.',
  5: '원주를 잰 지름으로 나눠요.',
  6: '측정한 값과 계산한 값을 기록해요.'
};
function announce(message) { $('#announcement').textContent = message; }
function recordValues() {
  return {
    circumference: state.phase === 'pull' ? null : thread.getLength(),
    diameter: state.phase === 'circle' && (!ruler.isPrecisionEnabled() || ruler.isDiameterAligned()) ? ruler.getMeasurement() : null,
    ratio: state.phase === 'circle' ? calculator?.getResult() ?? null : null
  };
}
function updateRecordActions() {
  const values = recordValues();
  document.querySelectorAll('[data-record-field]').forEach(button => {
    const field = button.dataset.recordField;
    const value = values[field];
    const available = value !== null && validObservation(String(value));
    const recorded = notebook?.getRecordedValue(field);
    const saved = available && recorded && Number(recorded) === value;
    button.disabled = !available;
    button.textContent = saved ? '기록됨 ✓' : button.dataset.label || '기록에 넣기';
    button.classList.toggle('recorded', Boolean(saved));
    if (button.id === 'record-measurement' || button.id === 'record-calculation') button.hidden = !available;
  });
}
function setPanel(panel) {
  $('main').dataset.panel = panel;
  document.querySelectorAll('[data-panel-target]').forEach(button => {
    const selected = button.dataset.panelTarget === panel;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
}
function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('.tool[data-tool]').forEach(button => {
    if (button.dataset.tool === 'reset') return;
    const selected = button.dataset.tool === tool;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}
function updateGuide() {
  let stage = state.pulled ? 2 : 1;
  if (state.phase === 'cut' || state.phase === 'bending') stage = 3;
  if (state.phase === 'circle') stage = state.step === 'record' ? 6 : state.step === 'calculate' ? 5 : 4;
  $('#guide-title').textContent = guides[stage];
  const activeStep = stage <= 2 ? 1 : stage === 3 ? 2 : stage <= 5 ? 3 : 4;
  document.querySelectorAll('[data-step]').forEach(item => {
    item.classList.toggle('current', Number(item.dataset.step) === activeStep);
    item.classList.toggle('done', Number(item.dataset.step) < activeStep);
    if (Number(item.dataset.step) === activeStep) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });
  $('#stage-badge').textContent = { pull: '실 뽑기', cut: '길이 기록하기', bending: '원을 만드는 중', circle: state.step === 'record' ? '기록하기' : state.step === 'calculate' ? '계산하기' : '지름 재기' }[state.phase];
}
function updateAction() {
  const label = { pull: '실 자르기', cut: '원 만들기', bending: '원을 만드는 중',
    circle: state.step === 'record' ? (state.completed >= 3 ? '규칙 찾기' : '새로운 실험') : state.step === 'calculate' && calculator.getResult() !== null ? '기록하기' : '계산하기'
  }[state.phase];
  mainAction.querySelector('.next-label').textContent = label;
  mainAction.setAttribute('aria-label', `다음: ${label}`);
  mainAction.disabled = state.phase === 'bending';
  $('#length-controls').hidden = state.phase !== 'pull';
  $('#cut-length').hidden = state.phase === 'pull';
  updateGuide();
}
function confirmAction(title, description, action) {
  const dialog = $('#confirm-dialog');
  $('#confirm-title').textContent = title;
  $('#confirm-description').textContent = description;
  $('#confirm-action').textContent = action;
  dialog.setAttribute('aria-labelledby', 'confirm-title');
  dialog.setAttribute('aria-describedby', 'confirm-description');
  dialog.returnValue = 'cancel';
  dialog.showModal();
  // Start focus on the reversible choice, including keyboard-only use.
  dialog.querySelector('[value="cancel"]').focus();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true }));
}
const thread = createThread($('#experiment-svg'), {
  onLengthChange(length) {
    state.pulled = true;
    lengthInput.value = length;
    $('#length-output').innerHTML = `${length.toFixed(1)} <span>cm</span>`;
    updateGuide();
  },
  onCircleReady() {
    state.phase = 'circle';
    // Magnify the entire scene together, including every ruler mark.
    $('#experiment-svg').setAttribute('viewBox', '230 15 570 480');
    ruler.placeBelow();
    showRuler();
    updateAction();
    announce('원 아래에 자를 놓았어요. 원의 중심 가까이 가져가면 정확한 위치에 붙어요.');
  }
});
let calculator, ruler, notebook;
ruler = createRuler($('#experiment-svg'), {
  hasCircle: () => state.phase === 'circle',
  getCircle: () => state.phase === 'circle' ? { ...CIRCLE_CENTER, radius: radiusFromLength(thread.getLength()) } : null,
  onMeasure() { if (state.phase === 'circle') { state.measured = true; updateAction(); } },
  onChange() { calculator?.refreshMeasurement(); if (ruler) updateRecordActions(); }
});
calculator = createCalculator({
  getMeasuredValue: () => state.phase === 'circle' && (!ruler.isPrecisionEnabled() || ruler.isDiameterAligned()) ? ruler.getMeasurement() : null,
  getCircumference: () => state.phase === 'pull' ? null : thread.getLength(),
  onClose() {
    if (state.phase === 'circle' && ['calculate', 'record'].includes(state.step)) {
      // Closing a tool must leave a useful next action, even if nothing was entered.
      ruler.show();
      if (state.step === 'calculate' && calculator.getResult() === null) state.step = 'measure';
      updateAction();
    }
    if (state.tool === 'calculator') setTool(ruler.isVisible() ? 'ruler' : 'thread');
  },
  onChange() { if (state.phase === 'circle' && state.step === 'calculate') updateAction(); updateRecordActions(); }
});

function cutThread() {
  if (state.phase !== 'pull') { announce('이미 자른 실이에요. 다른 길이로 해 보려면 새로운 실험을 눌러요.'); return; }
  thread.cut();
  state.phase = 'cut';
  setTool('scissors');
  $('#cut-length-output').textContent = `${thread.getLength().toFixed(1)} cm`;
  calculator.refreshMeasurement();
  updateAction();
  updateRecordActions();
  announce(`실을 잘랐어요. 길이 ${thread.getLength().toFixed(1)} 센티미터를 관찰 기록표에 적어 보세요.`);
}
function showRuler() { setPanel('experiment'); ruler.show(); setTool('ruler'); updateAction(); }
function showCalculator(trigger) {
  setPanel('experiment');
  setTool('calculator');
  calculator.show(trigger);
  // Opening the calculator is guidance only; it does not fill any observations.
  if (state.phase === 'circle') { state.step = 'calculate'; updateAction(); }
}
function resetExperiment({ clearRecords = false } = {}) {
  setPanel('experiment');
  Object.assign(state, {
    phase: 'pull', step: 'measure', pulled: false, measured: false, calculated: false,
    experiment: clearRecords ? 1 : state.experiment + 1
  });
  if (clearRecords) notebook.reset();
  else notebook.startExperiment();
  $('#experiment-svg').setAttribute('viewBox', '0 0 1000 530');
  calculator.reset(clearRecords);
  ruler.reset(clearRecords);
  thread.reset();
  $('.canvas-scroll').scrollLeft = 0;
  $('#experiment-number').textContent = String(state.experiment).padStart(2, '0');
  lengthInput.value = DEFAULT_LENGTH;
  $('#length-output').innerHTML = `${DEFAULT_LENGTH.toFixed(1)} <span>cm</span>`;
  $('#cut-length-output').textContent = '';
  setTool('thread');
  updateAction();
  updateRecordActions();
  announce(clearRecords ? '실험과 관찰 기록을 초기화했어요.' : '새로운 실험을 시작해요. 이전 관찰 기록은 그대로 남아 있어요.');
}
document.querySelectorAll('.tool').forEach(button => button.addEventListener('click', async () => {
  const tool = button.dataset.tool;
  if (tool !== 'reset') setPanel('experiment');
  if (tool === 'thread') {
    setTool(tool);
    if (state.phase === 'pull') lengthInput.focus();
    else announce('자른 실의 길이는 바뀌지 않아요. 다른 길이로 해 보려면 새로운 실험을 눌러요.');
  } else if (tool === 'scissors') cutThread();
  else if (tool === 'ruler') {
    if (ruler.isVisible()) { ruler.hide(); setTool('thread'); updateAction(); }
    else showRuler();
  }
  else if (tool === 'calculator') {
    if (calculator.isVisible()) calculator.hide();
    else showCalculator(button);
  }
  else if (tool === 'reset') {
    if (await confirmAction('실험을 초기화할까요?', '실과 도구가 처음 상태로 돌아가고, 관찰 기록과 발견한 점이 모두 지워져요.', '실험 초기화')) resetExperiment({ clearRecords: true });
  }
}));
lengthInput.addEventListener('input', () => thread.setLength(Number(lengthInput.value)));
mainAction.addEventListener('click', () => {
  if (state.phase === 'pull') cutThread();
  else if (state.phase === 'cut') {
    ruler.hide();
    state.phase = 'bending';
    setTool('thread');
    thread.makeCircle();
    updateAction();
  } else if (state.phase === 'circle') {
    if (state.step === 'record') {
      if (state.completed >= 3) discovery.open();
      else resetExperiment();
    } else if (state.step === 'calculate') {
      // A closed or unfinished calculator is recoverable from the same Next button.
      if (calculator.getResult() === null) {
        showCalculator(mainAction);
        calculator.evaluate();
        if (calculator.getResult() === null) return;
      }
      saveRecord('ratio');
    } else if (ruler.getMeasurement() === null) {
      showRuler();
      ruler.focusMeasurement();
      $('#guide-title').textContent = '자를 중심에 놓고 지름을 먼저 재 주세요.';
      announce('자를 중심에 맞추고 두 점을 원의 양 끝에 놓은 뒤 다음을 눌러요.');
    } else if (ruler.isPrecisionEnabled() && !ruler.isDiameterAligned()) {
      showRuler();
      ruler.focusEnd();
      $('#guide-title').textContent = '두 표시가 초록색이 되도록 원의 양 끝에 맞춰 주세요.';
      announce('자가 중심에서 벗어났다면 ‘0점 맞추기’를 눌러 다시 재어 보세요.');
    } else showCalculator(mainAction);
  }
});
$('#ruler-zero').addEventListener('click', () => {
  if (!ruler.alignZero()) { announce('먼저 원을 만들어 주세요.'); return; }
  state.measured = false;
  state.step = 'measure';
  calculator.hide(false);
  showRuler();
  ruler.focusEnd();
});
$('#ruler-hide').addEventListener('click', () => { ruler.hide(); setTool(calculator.isVisible() ? 'calculator' : 'thread'); updateAction(); document.querySelector('[data-tool="ruler"]').focus(); });
$('#new-experiment').addEventListener('click', () => resetExperiment());
const discovery = createDiscovery({ getRecords: () => notebook.getCompletedRows(), onContinue() {
  setPanel('experiment');
  mainAction.focus();
} });
notebook = createNotebook({ confirmAction, onChange(completed) {
  const increased = completed > state.completed;
  state.completed = completed;
  if (increased && state.phase === 'circle') { state.calculated = true; state.step = 'record'; updateAction(); }
  $('#mobile-count').textContent = completed;
  discovery.update(completed);
  updateRecordActions();
} });
function saveRecord(field) {
  const value = recordValues()[field];
  if (value === null) return;
  const row = notebook.putValue(field, value);
  if (row === null) return;
  updateRecordActions();
  announce(`${row}번 실험에 ${ { circumference: '원주', diameter: '지름', ratio: '계산값' }[field] }를 기록했어요.`);
  if (field === 'ratio') {
    state.step = 'record';
    updateAction();
  }
}
document.querySelectorAll('[data-record-field]').forEach(button => button.addEventListener('click', () => saveRecord(button.dataset.recordField)));
document.querySelectorAll('[data-panel-target]').forEach(button => {
  button.addEventListener('click', () => setPanel(button.dataset.panelTarget));
  button.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = button.dataset.panelTarget === 'experiment' ? 'notebook' : 'experiment';
    setPanel(next);
    document.querySelector(`[data-panel-target="${next}"]`).focus();
  });
});
const piDialog = $('#pi-dialog');
let piOpener;
document.querySelectorAll('[data-open-pi]').forEach(button => button.addEventListener('click', () => {
  piOpener = button;
  piDialog.showModal();
}));
$('#pi-close').addEventListener('click', () => piDialog.close());
piDialog.addEventListener('close', () => {
  const opener = piOpener?.getClientRects().length ? piOpener : [...document.querySelectorAll('[data-open-pi]')].find(button => button.getClientRects().length);
  opener?.focus({ preventScroll: true });
});
$('#help-button').addEventListener('click', () => $('#help-dialog').showModal());
$('#help-dialog').setAttribute('aria-labelledby', 'help-title');
$('#help-dialog h2').id = 'help-title';
$('#help-close').addEventListener('click', () => $('#help-dialog').close());
updateAction();
updateRecordActions();

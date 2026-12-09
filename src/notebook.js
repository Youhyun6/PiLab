import { validObservation } from './math.js?v=20261209.2';

const STORAGE_KEY = 'pilab.notebook.v1';
const blankRow = () => ({ circumference: '', diameter: '', ratio: '' });
const fields = { circumference: '원주', diameter: '지름', ratio: '원주 나누기 지름' };

export function createNotebook({ onChange, confirmAction }) {
  const tbody = document.querySelector('#observations');
  const error = document.querySelector('#notebook-error');
  const reflection = document.querySelector('#reflection');
  let rows = [blankRow(), blankRow(), blankRow()];
  let experimentRow = null;
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored && Array.isArray(stored.rows) && stored.rows.length <= 200) {
      rows = stored.rows.map(row => Object.fromEntries(Object.keys(fields).map(key => [key, typeof row?.[key] === 'string' ? row[key].slice(0, 24) : ''])));
      reflection.value = typeof stored.reflection === 'string' ? stored.reflection.slice(0, 5000) : '';
    }
  } catch { /* A missing, blocked, or old browser store must never prevent learning. */ }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ rows, reflection: reflection.value })); }
    catch {
      const status = document.querySelector('#storage-status');
      status.textContent = '저장 안 됨';
      status.classList.add('error');
      status.title = '자동 저장이 막혀 있어요. 창을 닫기 전에 기록을 따로 적어 주세요.';
    }
  }
  function notify() {
    const completed = rows.filter(row => Object.values(row).every(validObservation)).length;
    document.querySelector('#completion-count').textContent = `${completed} / 3`;
    document.querySelector('#completion-progress').value = Math.min(completed, 3);
    const invalid = rows.some(row => Object.values(row).some(value => value !== '' && !validObservation(value)));
    error.textContent = invalid ? '0보다 크고 10,000 이하인 숫자를 적어 주세요. 소수도 괜찮아요.' : '';
    onChange(completed);
  }
  function render() {
    tbody.replaceChildren();
    rows.forEach((row, index) => {
      const tr = document.createElement('tr');
      const number = document.createElement('td');
      number.textContent = String(index + 1).padStart(2, '0');
      tr.append(number);
      Object.entries(fields).forEach(([key, label]) => {
        const td = document.createElement('td');
        const input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'decimal';
        input.maxLength = 24;
        input.placeholder = '—';
        input.autocomplete = 'off';
        input.value = row[key];
        input.dataset.field = key;
        input.setAttribute('aria-label', `${index + 1}번 실험 ${label}`);
        input.setAttribute('aria-describedby', 'notebook-error');
        input.setAttribute('aria-invalid', String(row[key] !== '' && !validObservation(row[key])));
        input.addEventListener('input', () => {
          if (!experimentRow || !rows.includes(experimentRow)) experimentRow = row;
          row[key] = input.value;
          input.setAttribute('aria-invalid', String(input.value !== '' && !validObservation(input.value)));
          save();
          notify();
        });
        td.append(input);
        tr.append(td);
      });
      const deleteCell = document.createElement('td');
      const deleteButton = document.createElement('button');
      deleteButton.className = 'delete-row';
      deleteButton.setAttribute('aria-label', `${index + 1}번 실험 기록 삭제`);
      deleteButton.innerHTML = '<svg aria-hidden="true"><use href="#icon-close"/></svg>';
      deleteButton.addEventListener('click', () => {
        rows.splice(index, 1);
        render(); save(); notify();
        const next = tbody.rows[Math.min(index, rows.length - 1)];
        (next?.querySelector('input') || document.querySelector('#add-row')).focus();
      });
      deleteCell.append(deleteButton);
      tr.append(deleteCell);
      tbody.append(tr);
    });
  }
  document.querySelector('#add-row').addEventListener('click', () => {
    if (rows.length >= 200) { error.textContent = '이 기록장에는 200번까지 실험을 적을 수 있어요.'; return; }
    rows.push(blankRow()); render(); save(); notify();
    tbody.lastElementChild.querySelector('input').focus();
  });
  document.querySelector('#clear-observations').addEventListener('click', async () => {
    const confirmed = await confirmAction('관찰 기록을 모두 지울까요?', '지금까지 적은 숫자와 발견한 점이 모두 지워져요. 지운 기록은 되돌릴 수 없어요.', '모두 지우기');
    if (!confirmed) return;
    rows = [blankRow(), blankRow(), blankRow()];
    experimentRow = null;
    reflection.value = '';
    render(); save(); notify();
  });
  reflection.maxLength = 5000;
  reflection.addEventListener('input', save);
  render(); notify();
  return {
    startExperiment() { experimentRow = null; },
    getRecordedValue: field => rows.includes(experimentRow) ? experimentRow[field] : '',
    putValue(field, value) {
      const text = String(value);
      if (!Object.hasOwn(fields, field) || !validObservation(text)) return null;
      if (!experimentRow || !rows.includes(experimentRow)) {
        experimentRow = rows.find(row => Object.values(row).every(value => value === ''));
        if (!experimentRow) {
          if (rows.length >= 200) { error.textContent = '이 기록장에는 200번까지 실험을 적을 수 있어요.'; return null; }
          experimentRow = blankRow();
          rows.push(experimentRow);
        }
      }
      experimentRow[field] = text;
      const index = rows.indexOf(experimentRow);
      render(); save(); notify();
      tbody.rows[index].querySelector(`[data-field="${field}"]`).classList.add('just-recorded');
      return index + 1;
    },
    refresh: notify,
    getCompletedRows: () => rows.filter(row => Object.values(row).every(validObservation)).map(row => ({ ...row }))
  };
}


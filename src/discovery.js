// Show only the student's own recorded values before the explicit reveal.
export function createDiscovery({ getRecords, onContinue }) {
  const dialog = document.querySelector('#discovery-dialog');
  const pending = document.querySelector('#discovery-pending');
  const questions = document.querySelector('#discovery-questions');
  const tbody = document.querySelector('#discovery-records');
  const reveal = document.querySelector('#rule-reveal');
  const revealButton = document.querySelector('#reveal-rule');
  const title = document.querySelector('#discovery-title');
  let completed = 0;
  let revealed = false;

  function renderRecords() {
    tbody.replaceChildren();
    getRecords().forEach((row, index) => {
      const tr = document.createElement('tr');
      for (const value of [String(index + 1), row.circumference, row.diameter, row.ratio]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      tbody.append(tr);
    });
  }

  function update(count) {
    completed = count;
    if (count < 3) {
      revealed = false;
      reveal.replaceChildren();
      tbody.replaceChildren();
    }
    pending.hidden = count >= 3;
    questions.hidden = count < 3 || revealed;
    reveal.hidden = !revealed;
    revealButton.hidden = revealed;
    title.textContent = revealed ? 'Pi를 발견했어요!' : '내 기록에서 규칙 찾기';
    document.querySelector('#discovery-remaining').textContent = `${Math.max(0, 3 - count)}번의 기록이 더 필요해요.`;
    document.querySelector('#discovery-progress-label').textContent = count < 3 ? `기록 ${count}/3 · 세 번 기록하고 비교해요.` : '준비됐어요! 내 기록에서 규칙을 찾아요.';
    document.querySelector('#open-discovery').classList.toggle('ready', count >= 3);
    if (dialog.open && count >= 3) renderRecords();
  }
  function open() {
    update(completed);
    if (completed >= 3) renderRecords();
    if (!dialog.open) dialog.showModal();
  }
  document.querySelector('#open-discovery').addEventListener('click', open);
  document.querySelector('#discovery-close').addEventListener('click', () => dialog.close());
  document.querySelector('#discovery-continue').addEventListener('click', () => { dialog.close(); onContinue(); });
  revealButton.addEventListener('click', () => {
    if (completed < 3) return;
    revealed = true;
    questions.hidden = true;
    revealButton.hidden = true;
    title.textContent = 'Pi를 발견했어요!';
    // Every full interval has exactly the same width as the diameter bar.
    const start = 74;
    const diameter = 90;
    const thirdEnd = start + 3 * diameter;
    const circumferenceEnd = start + Math.PI * diameter;
    const remainderMiddle = (thirdEnd + circumferenceEnd) / 2;
    reveal.innerHTML = `
      <h3>원주에는 지름이 몇 번 들어갈까요?</h3>
      <p>실의 길이는 원을 한 바퀴 도는 길이, <strong>원주</strong>예요. 원주를 쭉 펴서 지름과 비교하면, 지름이 <strong>3번 들어가고도 조금 남아요.</strong></p>
      <svg class="ratio-diagram" viewBox="0 0 420 150" role="img" aria-labelledby="ratio-title ratio-description">
        <title id="ratio-title">원주와 지름의 길이 비교</title>
        <desc id="ratio-description">원주에는 지름 길이가 세 번 들어가고, 지름의 약 0.14배가 더 남습니다.</desc>
        <text x="14" y="36">지름</text>
        <rect x="${start}" y="25" width="${diameter}" height="10" class="diagram-diameter"/>
        <path d="M${start} 20V40M${start + diameter} 20V40" class="diagram-ticks"/>
        <text x="${start + diameter / 2}" y="59" text-anchor="middle" class="diagram-note">1개</text>
        <text x="14" y="95">원주</text>
        <rect x="${start}" y="84" width="${diameter * 3}" height="10" class="diagram-circumference"/>
        <rect x="${thirdEnd}" y="84" width="${circumferenceEnd - thirdEnd}" height="10" class="diagram-remainder"/>
        <path d="${[0, 1, 2, 3].map(index => `M${start + index * diameter} 79V99`).join('')}M${circumferenceEnd} 79V99" class="diagram-ticks"/>
        ${[0, 1, 2].map(index => `<text x="${start + (index + .5) * diameter}" y="120" text-anchor="middle" class="diagram-note">1개</text>`).join('')}
        <path d="M${remainderMiddle} 101V125" class="diagram-remainder-guide"/>
        <text x="${remainderMiddle}" y="143" text-anchor="middle" class="diagram-note">조금 더</text>
      </svg>
      <p>원을 크게 만들면 원주와 지름이 <strong>같은 비율로</strong> 커져요. 그래서 <strong>원주 ÷ 지름</strong>은 원의 크기와 관계없이 일정해요.</p>
      <div class="formula">원주 ÷ 지름 = 원주율<br><strong>π = 3.14159265…</strong></div>
      <p>이 일정한 값을 <strong>원주율</strong>이라고 해요. 기호 <strong>π</strong>를 쓰고 <strong>‘파이’</strong>라고 읽어요. 계산할 때는 보통 <strong>3.14</strong>로 나타내요.</p>
      <p>측정이나 반올림 때문에 약간의 오차가 생길 수 있어요.</p>`;
    reveal.hidden = false;
    reveal.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  });
  return { update, open };
}

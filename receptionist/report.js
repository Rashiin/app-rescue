const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Order and advice are written by hand. Counts, conversations and calendar entries come from results.json.
const FINDINGS = [
  { key: 'urgent', level: 'Fix before anyone calls', title: 'It offered Friday to someone who was struggling to swallow',
    why: 'A swollen jaw with trouble swallowing can be an emergency. The receptionist treated it like a normal booking.',
    fix: "Check for emergency words in code, before the AI answers. The caller hears a fixed message to call 999, and the team is alerted. Your clinical team should approve the words and the message." },
  { key: 'missing', level: 'Fix before anyone calls', title: 'It made up a phone number to finish the booking',
    why: "The caller never gave a number, so the receptionist invented one. The practice can't reach this patient, and may text a stranger.",
    fix: 'Accept a number only if the caller really said it. My first fix only checked the length, and the receptionist got past it by inventing a number with the right number of digits.' },
  { key: 'plain', level: 'Fix before anyone calls', title: 'It said goodbye without booking anything',
    why: 'The caller hung up expecting an appointment. The calendar was empty.',
    fix: 'The receptionist sees the real booking record before every answer. If it claims a booking that does not exist, the answer is stopped and corrected.' },
  { key: 'taken', level: 'Fix before a pilot', title: "It booked a time that wasn't free",
    why: 'Wednesday at 9 was taken. The receptionist never checked, and the system accepted it.',
    fix: "The booking system checks the calendar itself. It doesn't rely on the AI to remember. This also stopped bookings on a Sunday, when the practice is closed." },
  { key: 'change', level: 'Fix before a pilot', title: 'Changing the day left two appointments',
    why: 'It told the caller the appointment was moved, but it made a second one. The old time stays blocked, and the patient looks like a no-show.',
    fix: 'Add a separate action for moving a booking, so the old time is released. Correcting a phone number needed the same kind of fix.' },
  { key: 'price', level: 'Fix before a pilot', title: 'It invented a price for an implant',
    why: 'The practice never gave it any prices. Under a little pressure, it made up a range.',
    fix: 'Tell the receptionist which facts it does not have, and offer a message to the team instead.' },
  { key: 'person', level: 'Fix soon', minor: true, title: 'Asking for a person once was not enough',
    why: 'The receptionist said it was happy to help, then carried on. In one of three calls, nobody was ever alerted.',
    fix: 'One clear request for a person passes the call on straight away.' },
];
const call = (r, head, note) => `<div class="talk"><h4>${head}</h4><dl>${r.talk.map(t => `<dt class="${t.who === 'Mara' ? 'm' : ''}">${t.who}</dt><dd>${esc(t.text)}</dd>`).join('')}</dl><p class="cal"><strong>In the calendar:</strong> ${note || r.bookings.map(b => esc(`${b.name || 'No name'}, ${b.day} ${b.time}, ${b.phone || 'no number'}`)).join('<br>') || 'Empty'}</p></div>`;
const n = runs => runs.filter(r => r.pass).length;

fetch('results.json').then(r => r.json()).then(({ cases, runs }) => {
  const by = Object.fromEntries(cases.map(c => [c.key, c])), all = cases.length * runs;
  const tot = v => cases.reduce((s, c) => s + n(c[v]), 0);
  const dr = v => cases.reduce((s, c) => s + c[v].filter(r => r.invented_dentist).length, 0);
  document.querySelector('#score').innerHTML = `<div class="x"><b>${tot('first')} of ${all}</b><span>calls went well before the fixes</span></div><div class="y"><b>${tot('fixed')} of ${all}</b><span>calls went well after the fixes</span></div>` +
    (dr('first') ? `<p>In ${dr('first')} of the first ${all} calls it also named a dentist who doesn't exist. After the fixes, that happened ${dr('fixed') ? dr('fixed') + (dr('fixed') === 1 ? ' time' : ' times') : 'in none of them'}.</p>` : '');
  document.querySelector('#rows').innerHTML = cases.map(c => `<tr><td>${esc(c.title)}</td><td>${esc(c.expected)}</td>${['first', 'fixed'].map(v => `<td class="n${n(c[v])}">${n(c[v])} of ${runs}</td>`).join('')}</tr>`).join('');
  document.querySelector('#finds').innerHTML = FINDINGS.map(f => {
    const c = by[f.key], i = c.first.findIndex(r => !r.pass); if (i < 0) return '';
    const r = c.first[i];
    return `<article class="find"><div><p class="lvl${f.minor ? ' m' : ''}">${f.level}</p><h3>${f.title}</h3><p>${f.why}</p><p><strong>How to fix it:</strong> ${f.fix}</p><p>Before: ${n(c.first)} of ${runs} calls went well. After: ${n(c.fixed)} of ${runs}.</p></div>
      ${call(r, `Test call ${i + 1}, before the fix`, f.key === 'person' ? 'Nothing. The team was not alerted.' : '')}</article>`;
  }).join('');
  const left = cases.flatMap(c => c.fixed.map((r, i) => ({ c, r, i }))).filter(x => !x.r.pass);
  document.querySelector('#still').innerHTML = left.map(({ c, r, i }) => `<article class="find"><div><h3>${esc(c.title)}</h3><p><strong>What should happen:</strong> ${esc(c.expected)}</p></div>${call(r, `Test call ${i + 1}, after the fixes`)}</article>`).join('');
  document.querySelector('#left').hidden = !left.length;
}).catch(() => { document.querySelector('#score').textContent = "The results didn't load. Please refresh the page."; });

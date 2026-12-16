const money = c => '$' + (c / 100).toFixed(2);
const table = (heads, rows, wide) => `<table${wide ? ' class="wide"' : ''}><thead><tr>${heads.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hot = s => `<span class="hot">${s}</span>`;
const answer = r => `<code class="ans">Database answer: ${esc(r.error)}</code>`;

const PROBLEMS = [
  { key: 'read', name: 'Strangers can read the bookings',
    did: 'Someone who never signed in asks the database for every booking.',
    before: ['They got everything', 'Names, phone numbers and private notes, without a password.'],
    after: ['Refused', 'Visitors see the classes and the number of free seats. Customers see only their own booking, and staff see them all.'],
    show: r => r.error ? answer(r) : table(['Customer', 'Phone', 'Private note'], r.rows.map(x => [esc(x.full_name), esc(x.phone), esc(x.note)]), true) },
  { key: 'price', name: 'A customer can set their own price',
    did: "Theo books a $48.00 workshop, but changes the request to say it costs one cent and is already paid.",
    before: ['The booking was accepted', 'The app believed whatever the browser sent.'],
    after: ['Refused', 'The price now comes from the class itself. Only the payment provider can mark a booking as paid.'],
    show: r => r.error ? answer(r) : table(['Customer', 'Price', 'Status'], r.rows.map(x => [esc(x.full_name), hot(money(x.price_cents)), x.paid ? 'Paid' : 'Not paid'])) },
  { key: 'role', name: 'A customer can become staff',
    did: 'Theo is a customer. Theo changes the role in their own profile to "staff".',
    before: ['It worked', 'Theo now gets the same access as the people who run the studio.'],
    after: ['Refused', 'People can change their name and phone number, but not their role.'],
    show: r => (r.error ? answer(r) : '') + table(['Person', 'Role after the attempt'], r.rows.map(x => [esc(x.full_name), r.error ? esc(x.role) : hot(esc(x.role))])) },
  { key: 'seat', name: 'The last seat is sold twice',
    did: 'One seat is left. Theo and Lena press "Book" at the same moment.',
    before: ['Both got the seat', 'Each request counted the seats before the other one had finished.'],
    after: ['One booked, one was told the class is full', 'The requests now take turns, so the second one sees the correct number.'],
    show: r => (r.error ? answer(r) : '') + table(['Seats in the class', 'Seats sold'], r.rows.map(x => [x.seats, x.booked > x.seats ? hot(x.booked) : x.booked])) },
];

const $ = s => document.querySelector(s);
let data, cur = 0, ver = 'before';
$('#probs').innerHTML = PROBLEMS.map((p, i) => `<button type="button" data-i="${i}" aria-pressed="${!i}">${p.name}</button>`).join('');

function draw() {
  document.querySelectorAll('#probs button').forEach((b, i) => b.setAttribute('aria-pressed', i === cur));
  document.querySelectorAll('.switch button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === ver));
  if (!data) return;
  const p = PROBLEMS[cur], r = data[ver][p.key], [title, why] = p[ver];
  const open = $('#out details')?.open;
  $('#out').className = ver;
  $('#out').innerHTML = `<p>${p.did}</p><p class="verdict">${title}</p>${p.show(r)}<p>${why}</p><details${open ? ' open' : ''}><summary>See the request</summary><pre>${esc(r.sql)}</pre></details>`;
}
$('#probs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { cur = +b.dataset.i; ver = 'before'; draw(); } });
$('.switch').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ver = b.dataset.v; draw(); } });
$('#copy').addEventListener('click', async e => {
  try { await navigator.clipboard.writeText('farahanirashin@gmail.com'); e.target.textContent = 'Copied'; }
  catch { getSelection().selectAllChildren($('.addr')); e.target.textContent = 'Selected, now copy it'; }
});

fetch('example/results.json').then(r => r.json()).then(d => {
  data = d;
  const ok = d.works.filter(w => w.ok);
  $('#worksum').textContent = `After the fixes, ${ok.length} of ${d.works.length} everyday checks passed`;
  $('#works').innerHTML = ok.map(w => `<li>${esc(w.name)}</li>`).join('');
  draw();
}).catch(() => { $('#out').textContent = "The recorded results didn't load. Please refresh the page."; });

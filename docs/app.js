const $ = id => document.getElementById(id);
const num = n => Math.abs(Math.round(n)).toLocaleString("ja-JP");
const yen = n => "¥" + num(n);
const sgn = n => (Math.round(n) > 0 ? "+" : Math.round(n) < 0 ? "−" : "±") + num(n);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const DAY = 864e5;
const at = d => new Date(d + "T00:00:00+09:00");                       // "2027-03-18" → 日本時間の0時
const iso = t => new Date(+t + 9 * 36e5).toISOString().slice(0, 10);   // 日本時間の日付
const shift = (d, n) => iso(+at(d) + n * DAY);
const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const mdw = d => `${md(d)}(${"日月火水木金土"[new Date(d + "T00:00:00Z").getUTCDay()]})`;
const clock = t => { const s = new Date(+new Date(t) + 9 * 36e5).toISOString(); return `${md(s.slice(0, 10))} ${s.slice(11, 16)}`; };
const ago = t => { const m = Math.max(0, (Date.now() - new Date(t)) / 6e4); return m < 60 ? `${Math.round(m)}分前` : m < 2880 ? `${Math.round(m / 60)}時間前` : `${Math.round(m / 1440)}日前`; };
const VERDICT = { cheap: "安い", fair: "ふつう", high: "高い" };

let trips = [], trip = null, data = null, seq = 0;
const picked = {}; // 行き先ごとに選んだ日程 {dep, ret}

const getJSON = async (path, fallback) => {
  const r = await fetch(`data/${path}?t=${Date.now()}`);
  if (r.ok) return r.json();
  if (fallback !== undefined && r.status === 404) return fallback;
  throw new Error(`${path} ${r.status}`);
};

// 行き先の切手（自作の絵）
const ART = {
  delhi: `<rect width="100" height="100" fill="#f7b733"/><circle cx="76" cy="24" r="12" fill="#fff3cf"/><path d="M0 84h100v16H0z" fill="#d98a1f"/>
    <path d="M82 52q10 4 8 18" stroke="#7d93a3" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="38" y="66" width="13" height="22" rx="5" fill="#8fa5b5"/><rect x="66" y="66" width="13" height="22" rx="5" fill="#8fa5b5"/>
    <ellipse cx="60" cy="58" rx="27" ry="20" fill="#a9bdca"/><path d="M48 39q14-4 26 1l4 20q-17 6-34 0z" fill="#c8375a"/><path d="M44 60q17 6 34 0" stroke="#ffe08a" stroke-width="3" fill="none"/>
    <path d="M22 56q-10 12-4 22 3 5 8 2" stroke="#a9bdca" stroke-width="9" fill="none" stroke-linecap="round"/><circle cx="33" cy="48" r="17" fill="#a9bdca"/><ellipse cx="46" cy="47" rx="10" ry="14" fill="#8fa5b5"/><ellipse cx="46" cy="48" rx="6" ry="9" fill="#e7a9ac"/>
    <circle cx="27" cy="46" r="2.6" fill="#22303a"/><circle cx="25" cy="54" r="3.2" fill="#f2a3a3"/><circle cx="33" cy="32" r="4" fill="#c8375a"/><circle cx="33" cy="32" r="1.6" fill="#ffe08a"/>`,
  iceland: `<rect width="100" height="100" fill="#2b2f6b"/><path d="M-4 34Q20 8 44 28t60-12v14Q78 42 52 38T-4 52z" fill="#5fe0b0" opacity=".85"/><path d="M-4 50Q24 30 50 46t54-12v8Q76 56 50 54T-4 62z" fill="#b48cf2" opacity=".7"/>
    <g fill="#fff"><circle cx="14" cy="14" r="1.5"/><circle cx="88" cy="10" r="1.5"/><circle cx="62" cy="9" r="1.2"/></g><path d="M0 88q50-10 100 0v12H0z" fill="#eaf4fb"/>
    <path d="M44 88l-7 4h13zM62 88l-7 4h13z" fill="#f07f2e"/><path d="M78 60q8 12 2 20l-8-6z" fill="#1c2430"/><ellipse cx="55" cy="60" rx="23" ry="29" fill="#1c2430"/><ellipse cx="50" cy="67" rx="16" ry="21" fill="#fff"/>
    <circle cx="48" cy="42" r="13" fill="#fff"/><path d="M38 36L18 44q8 8 21 7z" fill="#f07f2e"/><path d="M33 38q-3 6 0 13l6 0-1-15z" fill="#ffd166"/><circle cx="48" cy="40" r="2.8" fill="#1c2430"/><circle cx="49" cy="48" r="3" fill="#f7b5b0"/>`,
  ogasawara: `<rect width="100" height="100" fill="#bfe8f5"/><circle cx="20" cy="20" r="9" fill="#ffe08a"/><path d="M62 30q10-14 22-2 10-2 12 8H58q-1-6 4-6z" fill="#fff" opacity=".8"/>
    <path d="M36 34q-2-12-12-12M36 34q2-14 13-13" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>
    <path d="M82 60q2-12-8-18 12-2 15 6 3-8 12-7-1 14-10 24z" fill="#2f78a8"/><path d="M8 64q0-26 30-26 24 0 34 16 8 8 18 2-4 30-42 32Q8 88 8 64z" fill="#3b8fc2"/><path d="M9 68q22 8 46 2 14-3 22 2-10 15-29 16Q12 88 9 68z" fill="#f3fbff"/>
    <path d="M18 75q14 5 30 2M22 81q12 4 24 1" stroke="#b9d9e8" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="24" cy="60" r="3" fill="#12303f"/><circle cx="31" cy="66" r="3.2" fill="#f7a8a8"/><path d="M50 72q8 4 6 13-9-2-11-10z" fill="#2f78a8"/>
    <path d="M0 88q8-7 17 0t17 0 17 0 17 0 17 0 17 0v12H0z" fill="#2aa7b8"/>`,
};
const stamp = id => `<span class="stamp" aria-hidden="true"><svg viewBox="0 0 100 100">${ART[id] || `<rect width="100" height="100" fill="#8fc7ae"/>`}</svg></span>`;
const PLANE = `<path d="M71 10c0-1-1-1.6-2-1.600h-5L59 2h-2l2.4 6.400H54L52 6h-1.500l1 4-1 4H52l2-2.400h5.400L57 18h2l5-6.400h5c1 0 2-.6 2-1.600z"/>`;
const SHIP = `<path d="M46 11h28l-4 7H50zM52 6h14l2 4H51zM57 2h4v3h-4z"/>`;

async function load() {
  const me = ++seq;
  $("routes").setAttribute("aria-busy", "true");
  try {
    trips = await getJSON("trips.json");
    const want = trips.find(t => t.id === location.hash.slice(1)) || trips[0];
    const dir = want.dir ? want.dir + "/" : "";
    const [st, hist, pairs] = await Promise.all([
      getJSON(dir + "status.json"), getJSON(dir + "history.json", {}), getJSON(dir + "pairs.json", { days: [], prices: {} })]);
    if (me !== seq) return; // 読み込み中に別の行き先へ切り替わった
    const fresh = trip?.id !== want.id;
    trip = want;
    data = { st, hist, pairs };
    render();
    $("routes").classList.toggle("fresh", fresh); // 半券の動きは、行き先を変えたときだけ
  } catch (e) {
    $("alert").innerHTML = `<div class="alert">読み込めませんでした。下の「読み込み直す」を押してください。（${esc(e.message)}）</div>`;
  } finally {
    if (me === seq) $("routes").removeAttribute("aria-busy");
  }
}

function render() {
  const { st, hist, pairs } = data;
  document.title = `${trip.title} | いまだけ旅`;
  const focused = document.activeElement?.dataset?.id;
  $("picker").innerHTML = trips.map(t => `<button data-id="${esc(t.id)}" aria-pressed="${t.id === trip.id}">${stamp(t.id)}<b>${esc(t.title)}</b><span>${t.price ? (t.provisional ? "約" : "") + yen(t.price) : "価格なし"}</span></button>`).join("");
  $("picker").querySelectorAll("button").forEach(b => { b.onclick = () => { location.hash = b.dataset.id; }; if (b.dataset.id === focused) b.focus(); });

  const over = Date.now() > +at(st.return_date) + DAY;
  const lastOk = Math.max(0, ...st.routes.map(r => r.last_ok ? +new Date(r.last_ok) : 0));
  $("alert").innerHTML = !over && Date.now() - lastOk > Math.max(6 * 60, st.interval_minutes * 2.5) * 6e4
    ? `<div class="alert">${lastOk ? `${ago(lastOk)}の値段です。いまと違うかもしれません。` : "まだ値段を取れていません。"}</div>` : "";
  $("updated").textContent = st.updated ? `最終チェック ${clock(st.updated)}（${ago(st.updated)}）` : "";
  $("source").textContent = st.kind === "ferry"
    ? "小笠原海運の時刻表・運賃表より。予約前に公式サイトで確認してください。"
    : "Trip.com の往復最安値（大人1名・エコノミー・乗り継ぎ含む）。実際の値段とずれることがあります。";

  $("routes").innerHTML = "";
  for (const r of st.routes) {
    const el = document.createElement("section");
    el.className = "route";
    $("routes").append(el);
    (st.kind === "ferry" ? renderFerry : renderFlight)(el, r, hist[r.id] || [], pairs, st);
  }
}

const nightsOf = t => Math.round((at(t.ret) - at(t.dep)) / DAY);
const keyOf = t => `${t.dep}+${nightsOf(t)}`;
const whenOf = t => `${mdw(t.dep)} → ${mdw(t.ret)}・${nightsOf(t)}泊`;

// チケット本体。under は値段の下の1〜2行
function ticket(r, st, t, cur, under) {
  const left = Math.round((at(t.dep) - at(iso(Date.now()))) / DAY);
  return `<div class="ticket">
    <div class="leg"><div><b>${esc(r.from)}</b><span class="small">${esc(r.from_name)}</span></div>
      <svg viewBox="0 0 120 20" aria-hidden="true" fill="#fff"><path d="M0 10H46M76 10H120" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 4"/>${st.kind === "ferry" ? SHIP : PLANE}</svg>
      <div><b>${esc(r.to)}</b><span class="small">${esc(r.to_name)}</span></div></div>
    <div class="perf"></div>
    <div class="when"><span>${whenOf(t)}</span><span>${left > 0 ? `あと${left}日` : left === 0 ? "今日出発" : "出発済み"}</span></div>
    <div class="pay"><div>${cur ? `<div class="price">${cur.provisional ? "<small>約</small>" : ""}${yen(cur.price)}</div><p class="card">${under}</p>`
      : `<div class="price na">値段の掲載なし</div>`}</div>${stamp(trip.id)}</div>
  </div>`;
}

const failed = (r, cur) => r.last_error && cur ? `<div class="alert" style="margin:0">${clock(cur.t)}の値段です（そのあとの取得は失敗）</div>` : "";
const reason = st => st.why?.length ? `<section class="panel why"><h2>いま行く理由</h2><dl>${st.why.map(w => `<div><dt>${esc(w.label)}</dt><dd>${esc(w.text)}</dd></div>`).join("")}</dl></section>` : "";
const access = st => st.access_note ? `<p class="note small">${esc(st.access_note)}</p>` : "";
const tripUrl = (r, t) => r.search_url.replace(/ddate=[\d-]+/, "ddate=" + t.dep).replace(/rdate=[\d-]+/, "rdate=" + t.ret);

function renderFlight(el, r, h, pairs, st) {
  const main = { dep: st.depart_date, ret: st.return_date };
  const t = picked[trip.id] && pairs.prices[keyOf(picked[trip.id])] ? picked[trip.id] : main;
  const isMain = keyOf(t) === keyOf(main);
  // 記録中の日程は約2時間おき、ほかの日程は1日1回の記録
  const line = isMain ? h : (pairs.prices[keyOf(t)] || []).flatMap((p, i) => p ? [{ t: pairs.days[i] + "T12:00:00+09:00", price: p }] : []);
  const listed = isMain || (pairs.prices[keyOf(t)] || []).at(-1);
  const cur = listed ? line.at(-1) : null, b = r.baseline, has = cur && b;
  const v = has && (cur.price <= b.cheap ? "cheap" : cur.price >= b.high ? "high" : "fair");
  const pct = st.card_discount_pct || 0;

  let top = ticket(r, st, t, cur, cur && pct ? `対象カード払い 約${yen(Math.round(cur.price * (1 - pct / 100) / 10) * 10)}` : "");
  if (has) top += `<div class="stub"><div class="say"><span class="seal ${v}">${VERDICT[v]}</span><p><strong>${versus(cur.price - b.mid)}</strong>相場は ${yen(b.mid)}</p></div>${gauge(cur.price, { ...b, verdict: v })}</div>`;

  let graph = "";
  if (cur) {
    const low = line.reduce((a, x) => x.price < a.price ? x : a);
    const prev = line.findLast(x => +new Date(x.t) <= +new Date(cur.t) - DAY), d = prev ? cur.price - prev.price : null;
    graph = `<section class="panel"><h2>値動き</h2>
      <div class="chart"><svg role="img" aria-label="${has ? `${esc(versus(cur.price - b.mid))}。` : ""}${line.length}回分の値動き"></svg><div class="tip"></div></div>
      <div class="facts">
        <div><span>前の日から</span><b class="${d < 0 ? "down" : d > 0 ? "up" : ""}">${d == null ? "記録待ち" : d ? (d < 0 ? "▼" : "▲") + num(d) : "変化なし"}</b></div>
        <div><span>最安（${md(iso(new Date(low.t)))}）</span><b>${yen(low.price)}</b></div>
        ${r.target_price ? `<div><span>目標</span><b>${yen(r.target_price)}</b></div>` : `<div><span>記録</span><b>${new Set(line.map(x => iso(new Date(x.t)))).size}日分</b></div>`}</div>
      ${b ? `<p class="note small">相場＝集めた${b.count.toLocaleString("ja-JP")}件（3〜9泊）のちょうど真ん中の値段</p>` : ""}</section>`;
  }
  const buy = `<a class="btn" href="${esc(tripUrl(r, t))}" target="_blank" rel="noopener">Trip.com で便を見る</a>`;
  const advice = `<section class="panel"><h2>${isMain ? esc(r.advice.label) : "1日1回だけ記録中"}</h2><p class="note">${isMain ? esc(r.advice.reason) : `通知が届くのは ${md(main.dep)}→${md(main.ret)} だけです`}</p>${access(st)}</section>`;
  el.innerHTML = `<div class="col"><div class="o1">${top}</div><div class="o3">${failed(r, isMain && cur)}${buy}</div><div class="o4">${reason(st)}</div><div class="o6">${advice}</div></div>
    <div class="col"><div class="o2">${graph}</div><section class="panel dates o5"></section>
    ${line.length ? `<details class="panel o7"><summary>日ごとの記録</summary>${table(line, b)}</details>` : ""}</div>`;
  if (cur) drawChart(el.querySelector(".chart"), line, b);
  drawDates(el.querySelector(".dates"), r, pairs, st, t);
}

const versus = d => Math.round(d) ? `相場より${num(d)}円${d < 0 ? "安い" : "高い"}` : "相場と同じ値段";

// 船：定価なので相場は出さず、発売日・船の日程・部屋を見せる
function renderFerry(el, r, h, pairs, st) {
  const x = r.extra, fit = x ? x.sailings.filter(s => !s.conflict) : [];
  const want = picked[trip.id]?.dep ?? st.depart_date, s = fit.find(s => s.out === want) || fit[0];
  if (!s) { el.innerHTML = `<div class="o1">${ticket(r, st, { dep: st.depart_date, ret: st.return_date }, null, "")}</div>`; return; }
  const wait = Math.round((at(s.on_sale) - at(iso(Date.now()))) / DAY);
  const month = +x.fare_month.slice(5);
  el.innerHTML = `<div class="col"><div class="o1">${ticket(r, st, { dep: s.out, ret: s.back }, { price: s.price, provisional: s.provisional }, "学割・2等和室の往復")}
      <div class="stub"><div class="say"><span class="seal">定価</span><p><strong>${wait > 0 ? `${mdw(s.on_sale)} に発売` : "発売中"}</strong>${wait > 0 ? `あと${wait}日` : "予約できます"}</p></div></div></div>
      <div class="o3">${failed(r, h.at(-1))}<a class="btn" href="${esc(r.search_url)}" target="_blank" rel="noopener">小笠原海運で見る</a></div><div class="o4">${reason(st)}</div></div>
    <div class="col"><section class="panel dates o5"><h2>日程を選ぶ</h2>
      <div class="deals">${x.sailings.filter(s => s.out >= st.plan.from && s.out <= st.plan.until).map(q => q.conflict
        ? `<p class="off"><span>${mdw(q.out)} → ${mdw(q.back)}</span><span>${esc(q.conflict)}</span></p>`
        : `<button data-ship="${q.out}" aria-pressed="${q === s}"><span>${mdw(q.out)} → ${mdw(q.back)}</span><b>${q.provisional ? "約" : ""}${yen(q.price)}</b></button>`).join("")}</div>
      <p class="note small">「約」は、3月の運賃が出るまでの目安（${month}月の運賃で計算）</p></section>
    <section class="panel o6"><h2>部屋ごとの往復</h2><table><tr><th>部屋</th><th>学割</th><th>大人</th></tr>${x.classes.map(c =>
      `<tr><td>${esc(c.name)}</td><td><b>${yen(c.student)}</b></td><td>${yen(c.adult)}</td></tr>`).join("")}</table>${access(st)}</section></div>`;
  el.querySelectorAll("[data-ship]").forEach(b => b.onclick = () => choose({ dep: b.dataset.ship, ret: fit.find(q => q.out === b.dataset.ship).back }, `[data-ship="${b.dataset.ship}"]`));
}

// 安い／ふつう／高い の帯と、いまの値段の位置
function gauge(price, b) {
  const span = b.high - b.cheap, x0 = b.cheap - span * .8, x1 = b.high + span * .8;
  const X = v => Math.min(98, Math.max(2, (v - x0) / (x1 - x0) * 100));
  const c = X(b.cheap), g = X(b.high);
  const w = { cheap: c, fair: g - c, high: 100 - g }, mid = { cheap: c / 2, fair: (c + g) / 2, high: (g + 100) / 2 };
  return `<div class="gauge" role="img" aria-label="${yen(b.cheap)}以下が安い、${yen(b.high)}以上が高い。いまは${VERDICT[b.verdict]}">
    <div class="pin" style="left:${X(price)}%"></div>
    <div class="bar">${Object.keys(w).map(k => `<i class="${k === b.verdict ? "on" : ""}" style="flex:${w[k]} 0 0"></i>`).join("")}</div>
    <div class="zones">${Object.keys(w).map(k => `<span style="left:${mid[k]}%">${VERDICT[k]}</span>`).join("")}</div>
    <div class="edges"><span style="left:${c}%">${yen(b.cheap)}</span><span style="left:${g}%">${yen(b.high)}</span></div></div>`;
}

function table(line, b) {
  const days = {};
  for (const x of line) { const d = iso(new Date(x.t)); days[d] = Math.min(days[d] ?? Infinity, x.price); }
  return `<div class="scroll"><table><tr><th>日</th><th>その日の最安</th>${b ? "<th>いまの相場との差</th>" : ""}</tr>${Object.keys(days).sort().reverse().map(d =>
    `<tr><td>${mdw(d)}</td><td>${yen(days[d])}</td>${b ? `<td>${sgn(days[d] - b.mid)}円</td>` : ""}</tr>`).join("")}</table></div>`;
}

// 行く日 → 帰る日 の順に押して日程を選ぶ。予定とぶつかる日は押せない
function drawDates(box, r, pairs, st, now) {
  const latest = {}; // "2027-03-18+4" → いまの値段
  for (const k in pairs.prices) if (pairs.prices[k].at(-1)) latest[k] = pairs.prices[k].at(-1);
  const all = Object.keys(latest).map(k => { const [dep, n] = k.split("+"); return { dep, ret: shift(dep, +n), price: latest[k] }; }).sort((a, b) => a.price - b.price);
  if (!all.length) { box.remove(); return; }
  const start = shift(st.plan.from, -new Date(st.plan.from + "T00:00:00Z").getUTCDay());
  const weeks = Math.ceil((Math.round((at(st.plan.until) - at(start)) / DAY) + 2) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => shift(start, i));
  const marks = [...st.plan.busy, { from: shift(st.plan.until, 1), to: shift(st.plan.until, 1), label: st.plan.until_label, icon: st.plan.until_icon }];
  const markOf = d => marks.find(b => d >= b.from && d <= b.to);
  let dep = now.dep, ret = now.ret, step = "dep";

  const draw = focus => {
    const best = d => step === "dep" ? Math.min(...all.filter(x => x.dep === d).map(x => x.price)) : all.find(x => x.dep === dep && x.ret === d)?.price ?? Infinity;
    const cheapest = Math.min(...days.map(best));
    box.innerHTML = `<h2>日程を選ぶ</h2>
      <div class="ends" role="group" aria-label="どちらの日を選ぶか">
        <button data-step="dep" aria-pressed="${step === "dep"}"><span>行く日</span><b>${mdw(dep)}</b></button>
        <button data-step="ret" aria-pressed="${step === "ret"}"><span>帰る日（現地発）</span><b>${ret ? mdw(ret) : "選ぶ"}</b></button></div>
      <p class="note small" aria-live="polite">${step === "dep" ? "その日に出る一番安い往復（万円）" : `${md(dep)}発の往復（万円）`}</p>
      <div class="cal">${[..."日月火水木金土"].map(w => `<span>${w}</span>`).join("")}${days.map((d, i) => {
        const label = i === 0 || d.endsWith("-01") ? md(d) : +d.slice(8), m = markOf(d);
        if (m) { // 続いた予定は、週ごとに1本の帯にまとめる
          if (i % 7 && markOf(days[i - 1]) === m) return "";
          let n = 1; while ((i + n) % 7 && markOf(days[i + n]) === m) n++;
          return `<div class="event" style="grid-column:span ${n}"><div>${days.slice(i, i + n).map(x => `<span>${x.endsWith("-01") ? md(x) : +x.slice(8)}${m.icon || ""}</span>`).join("")}</div><p>${esc(m.label)}${m.who && n > 1 ? `<small>（${esc(m.who)}）</small>` : ""}</p></div>`;
        }
        const p = best(d), ok = isFinite(p), end = d === dep || d === ret, mid = ret && d > dep && d < ret;
        return `<button data-d="${d}" class="${end ? "mine" : mid ? "mid" : ok && p === cheapest ? "cheap" : ""}" ${ok ? "" : "disabled"} aria-label="${mdw(d)} ${ok ? yen(p) + (p === cheapest ? " 一番安い" : "") : "選べません"}">${label}<b>${d === dep && step === "ret" ? "行く" : d === ret && step === "dep" ? "帰る" : ok ? (p / 1e4).toFixed(1) : ""}</b></button>`;
      }).join("")}</div>
      <h3>安い日程</h3>
      <div class="deals">${all.slice(0, 3).map(x => `<button data-deal="${x.dep}/${x.ret}" aria-pressed="${x.dep === now.dep && x.ret === now.ret}"><span>${mdw(x.dep)} → ${mdw(x.ret)}・${nightsOf(x)}泊</span><b>${yen(x.price)}</b></button>`).join("")}</div>
      <p class="note small">日本着は${st.home_lag_days === 1 ? "翌日" : `${st.home_lag_days}日後`}として計算</p>`;
    box.querySelectorAll("[data-step]").forEach(b => b.onclick = () => { step = b.dataset.step; draw(`[data-step="${step}"]`); });
    box.querySelectorAll("[data-d]:not(:disabled)").forEach(b => b.onclick = () => {
      const d = b.dataset.d;
      if (step === "dep") { dep = d; ret = null; step = "ret"; draw(`[data-d="${all.filter(x => x.dep === dep).map(x => x.ret).sort()[0]}"]`); }
      else choose({ dep, ret: d }, `[data-d="${d}"]`);
    });
    box.querySelectorAll("[data-deal]").forEach(b => b.onclick = () => { const [a, z] = b.dataset.deal.split("/"); choose({ dep: a, ret: z }, `[data-deal="${b.dataset.deal}"]`); });
    if (focus) box.querySelector(focus)?.focus({ preventScroll: true });
  };
  draw();
}

function choose(t, focus) {
  picked[trip.id] = t;
  $("routes").classList.remove("fresh");
  const y = document.querySelector(".dates").getBoundingClientRect().top;
  render();
  const box = document.querySelector(".dates");
  scrollBy(0, box.getBoundingClientRect().top - y); // 描き直しても見ている場所を動かさない
  box.querySelector(focus)?.focus({ preventScroll: true });
}

// 横の帯が相場（下が安い、上が高い）。線がどの帯にいるかと、真ん中との差を見せる
function drawChart(box, h, b) {
  const svg = box.querySelector("svg"), tip = box.querySelector(".tip");
  const W = box.clientWidth, H = 210, L = 44, R = 12, T = 8, B = 22;
  const xs = h.map(x => +new Date(x.t)), ys = h.map(x => x.price), now = xs.at(-1), cur = ys.at(-1);
  const x1 = now, x0 = Math.min(xs[0], now - 7 * DAY); // はじめの1週間は、左を空けて右端に今日を置く
  const vals = b ? [...ys, b.cheap, b.high] : ys;
  let y0 = Math.min(...vals), y1 = Math.max(...vals);
  const pad = Math.max((y1 - y0) * .35, y1 * .02); y0 -= pad; y1 += pad;
  const X = v => L + (v - x0) / (x1 - x0) * (W - L - R - 8), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const el = (n, a, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", n); for (const k in a) e.setAttribute(k, a[k]); if (text) e.textContent = text; svg.append(e); return e; };
  const man = v => (v / 1e4).toFixed(1) + "万";
  if (b) {
    const zones = [["高い", T, Y(b.high), "var(--zone-high)"], ["ふつう", Y(b.high), Y(b.cheap), "var(--band)"], ["安い", Y(b.cheap), H - B, "var(--cheap)"]];
    for (const [name, a, z, fill] of zones) {
      el("rect", { x: L, y: a + 1, width: W - L - R, height: Math.max(0, z - a - 2), rx: 6, fill });
      el("text", { x: L + 8, y: a + 17, class: "zone" }, name);
    }
    el("line", { x1: L, x2: W - R, y1: Y(b.mid), y2: Y(b.mid), stroke: "var(--ink-3)", "stroke-width": 1 });
    const near = v => Math.abs(Y(v) - Y(b.mid)) < 14;
    for (const v of [b.high, b.mid, b.cheap]) if (v === b.mid || !near(v)) el("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, man(v));
  } else el("text", { x: L - 6, y: Y(cur) + 4, "text-anchor": "end" }, man(cur));
  el("text", { x: L, y: H - 4 }, md(iso(x0)));
  el("text", { x: W - R, y: H - 4, "text-anchor": "end" }, md(iso(x1)));
  if (h.length > 1) el("path", { d: "M" + h.map((x, i) => `${X(xs[i]).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join("L"), fill: "none", stroke: "var(--accent)", "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" });
  if (b && Math.abs(Y(cur) - Y(b.mid)) > 8) el("line", { x1: X(now), x2: X(now), y1: Y(b.mid), y2: Y(cur), stroke: "var(--ink)", "stroke-width": 2, "stroke-dasharray": "2 3" });
  const cross = el("line", { y1: T, y2: H - B, stroke: "var(--ink-3)", visibility: "hidden" });
  const dot = el("circle", { cx: X(now), cy: Y(cur), r: 6, fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 2 });

  const label = i => {
    tip.innerHTML = `<b>${yen(ys[i])}</b>${i === h.length - 1 ? "いま" : clock(h[i].t)}${b ? `・${versus(ys[i] - b.mid)}` : ""}`;
    const w = tip.offsetWidth / 2, cy = Y(ys[i]), up = cy - tip.offsetHeight - 12;
    tip.style.left = Math.min(Math.max(X(xs[i]), w), W - w) + "px";
    tip.style.top = (up >= 0 ? up : cy + 12) + "px";
    dot.setAttribute("cx", X(xs[i])); dot.setAttribute("cy", cy);
  };
  label(h.length - 1);
  const show = ev => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    let i = 0; xs.forEach((v, k) => { if (Math.abs(X(v) - px) < Math.abs(X(xs[i]) - px)) i = k; });
    cross.setAttribute("x1", X(xs[i])); cross.setAttribute("x2", X(xs[i])); cross.setAttribute("visibility", "visible");
    label(i);
  };
  svg.addEventListener("pointermove", show); svg.addEventListener("pointerdown", show);
  svg.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); label(h.length - 1); });
}

$("reload").onclick = load;
addEventListener("hashchange", load);
let width = innerWidth;
addEventListener("resize", () => { if (data && innerWidth !== width) { width = innerWidth; $("routes").classList.remove("fresh"); render(); } });
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
setInterval(load, 10 * 60 * 1000);
load();

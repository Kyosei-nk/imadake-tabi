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

let trips = [], trip = null, range = 30, data = null, seq = 0, picked = {}; // picked: 路線ごとに選んだ出発日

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
    const [st, hist, market] = await Promise.all([
      getJSON(dir + "status.json"), getJSON(dir + "history.json", {}), getJSON(dir + "market.json", {})]);
    if (me !== seq) return; // 読み込み中に別の行き先へ切り替わった
    const fresh = trip?.id !== want.id;
    trip = want;
    data = { st, hist, market };
    render();
    $("routes").classList.toggle("fresh", fresh); // 半券の動きは、行き先を変えたときだけ
  } catch (e) {
    $("alert").innerHTML = `<div class="alert">記録を読み込めませんでした。通信状態を確かめて、下の「最新の記録を読み込む」を押してください。（${esc(e.message)}）</div>`;
  } finally {
    if (me === seq) $("routes").removeAttribute("aria-busy");
  }
}

function render() {
  const { st, hist, market } = data;
  document.title = `${trip.title} | 旅の値段ウォッチ`;
  const focused = document.activeElement?.dataset?.id;
  $("picker").innerHTML = trips.map(t => `<button data-id="${esc(t.id)}" aria-pressed="${t.id === trip.id}">${stamp(t.id)}<b>${esc(t.title)}</b><span>${t.price ? (t.provisional ? "約" : "") + yen(t.price) : "価格なし"}</span></button>`).join("");
  $("picker").querySelectorAll("button").forEach(b => { b.onclick = () => { location.hash = b.dataset.id; }; if (b.dataset.id === focused) b.focus(); });

  const over = Date.now() > +at(st.return_date) + DAY;
  const lastOk = Math.max(0, ...st.routes.map(r => r.last_ok ? +new Date(r.last_ok) : 0));
  $("alert").innerHTML = !over && Date.now() - lastOk > Math.max(6 * 60, st.interval_minutes * 2.5) * 6e4
    ? `<div class="alert">${lastOk ? `最後に値段を取れたのは${ago(lastOk)}です。いまの値段と違うかもしれません。` : "まだ値段を取れていません。"}</div>` : "";
  $("updated").textContent = st.updated ? `最終チェック ${clock(st.updated)}（${ago(st.updated)}）` : "";
  $("source").textContent = st.kind === "ferry"
    ? "小笠原海運のサイトにある時刻表と運賃表をもとにしています。予約の前に、公式サイトで日程と運賃を確認してください。"
    : "Trip.com の価格カレンダーにある、往復・大人1名・エコノミーの最安値です（乗り継ぎ便を含む）。検索結果とはずれることがあるので、買う前に Trip.com で確認してください。";

  $("routes").innerHTML = "";
  for (const r of st.routes) {
    const el = document.createElement("section");
    el.className = "route";
    $("routes").append(el);
    (st.kind === "ferry" ? renderFerry : renderFlight)(el, r, hist[r.id] || [], market[r.id] || {}, st);
  }
}

const nightsOf = st => Math.round((at(st.return_date) - at(st.depart_date)) / DAY);

// チケット本体。under は値段の下の1〜2行
function ticket(r, st, cur, under) {
  const left = Math.round((at(st.depart_date) - at(iso(Date.now()))) / DAY);
  return `<div class="ticket">
    <div class="leg"><div><b>${esc(r.from)}</b><span class="small">${esc(r.from_name)}</span></div>
      <svg viewBox="0 0 120 20" aria-hidden="true" fill="#fff"><path d="M0 10H46M76 10H120" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 4"/>${st.kind === "ferry" ? SHIP : PLANE}</svg>
      <div><b>${esc(r.to)}</b><span class="small">${esc(r.to_name)}</span></div></div>
    <div class="perf"></div>
    <div class="when"><span>${mdw(st.depart_date)} → ${mdw(st.return_date)}・${nightsOf(st)}泊</span><span>${left > 0 ? `あと${left}日` : left === 0 ? "今日出発" : "出発済み"}</span></div>
    <div class="pay"><div>${cur ? `<div class="price">${cur.provisional ? "<small>約</small>" : ""}${yen(cur.price)}</div><p class="card">${under}</p>`
      : `<div class="price na">まだ値段がありません</div><p class="card">${esc(r.last_error || "次の取得を待っています")}</p>`}</div>${stamp(trip.id)}</div>
  </div>`;
}

const failed = (r, cur) => r.last_error && cur ? `<div class="alert" style="margin:0">直近の取得は失敗しました。この値段は${clock(cur.t)}のものです。（${esc(r.last_error)}）</div>` : "";
const reason = st => st.story ? `<div class="panel"><h2>いま行く理由</h2><p>${esc(st.story)}</p>${st.access_note ? `<p class="note small">${esc(st.access_note)}</p>` : ""}</div>` : "";

function renderFlight(el, r, h, market, st) {
  const cur = h.at(-1), b = r.baseline, has = cur && b && b.src, nights = nightsOf(st);
  const snapDay = Object.keys(market).sort().at(-1), snap = snapDay ? market[snapDay] : {};
  const pct = st.card_discount_pct || 0;

  let one = ticket(r, st, cur, cur && pct ? `対象カード払いなら 約${yen(Math.round(cur.price * (1 - pct / 100) / 10) * 10)}` : "");
  if (has) {
    const d = cur.price - b.mid, usual = b.src === "own" ? "いつも" : "相場";
    one += `<div class="stub"><div class="say"><span class="seal ${b.verdict}">${VERDICT[b.verdict]}</span><p><strong>${d ? `${usual}より${num(d)}円${d < 0 ? "安い" : "高い"}` : `${usual}と同じ値段`}</strong>${b.src === "own" ? "これまでの記録" : "前後1か月の相場"}の真ん中は${yen(b.mid)}</p></div>${gauge(cur.price, b)}</div>`;
  }
  one = `<div>${one}</div>` + failed(r, cur);
  if (cur) {
    const low = h.reduce((a, x) => x.price < a.price ? x : a);
    const prev = h.findLast(x => +new Date(x.t) <= +new Date(cur.t) - DAY), d = prev ? cur.price - prev.price : null;
    one += `<div class="facts">
      <div><span>24時間前から</span><b class="${d < 0 ? "down" : d > 0 ? "up" : ""}">${d == null ? "記録待ち" : d ? (d < 0 ? "▼" : "▲") + num(d) : "変化なし"}</b></div>
      <div><span>最安（${md(iso(new Date(low.t)))}）</span><b>${yen(low.price)}</b></div>
      ${r.target_price ? `<div><span>目標</span><b>${yen(r.target_price)}</b></div>` : `<div><span>記録</span><b>${b ? b.days : 1}日目</b></div>`}</div>`;
  }
  one += `<div class="panel"><h2>${esc(r.advice.label)}</h2><p class="note">${esc(r.advice.reason)}</p></div>
    <a class="btn" href="${esc(r.search_url)}" target="_blank" rel="noopener">Trip.com で便を見る</a>${reason(st)}`;

  let two = "";
  if (cur) {
    const few = +new Date(cur.t) - +new Date(h[0].t) < DAY;
    if (Object.keys(snap).length > 1) two += `<div class="panel shift"></div>`;
    two += `<div class="panel"><div class="head"><h2>値動きと基準</h2>${few ? "" : `<div class="seg" role="group" aria-label="表示する期間">${[[7, "7日"], [30, "30日"], [0, "全部"]].map(([v, t]) => `<button data-range="${v}" aria-pressed="${v === range}">${t}</button>`).join("")}</div>`}</div>
      ${few ? `<p class="note">記録を始めたばかりです。1日分たまると、ここに値動きのグラフが出ます。</p>`
        : `<div class="chart"><svg role="img" aria-label="${esc(r.name)}の値動き"></svg><div class="tip"></div></div>
      <div class="legend"><span><i class="l"></i>値段</span>${has ? `<span><i></i>「ふつう」の範囲</span>` : ""}</div>`}
      ${b ? learn(b, Object.keys(snap).filter(k => k !== st.depart_date).length, nights) : ""}</div>
      <details class="panel"><summary>日ごとの記録を見る</summary>${table(r, h)}</details>`;
  }
  el.innerHTML = `<div class="col">${one}</div><div class="col">${two}</div>`;

  const box = el.querySelector(".chart");
  if (box) drawChart(box, h, r.baseline_series || []);
  el.querySelectorAll("[data-range]").forEach(x => x.onclick = () => {
    range = +x.dataset.range; $("routes").classList.remove("fresh"); render();
    document.querySelector(`[data-range="${range}"]`)?.focus();
  });
  const sh = el.querySelector(".shift");
  if (sh) drawCalendar(sh, r, snap, st, nights, b);
}

// 船：定価なので基準は出さず、発売日・部屋・船の日程を見せる
function renderFerry(el, r, h, market, st) {
  const cur = h.at(-1), x = r.extra;
  const month = x ? +x.fare_month.slice(5) : 0;
  const one = `<div>${ticket(r, st, cur, x ? `学割・2等和室の往復${x.provisional ? `<br>${month}月の運賃で計算した目安` : ""}` : "")}
    <div class="stub"><div class="say"><span class="seal">定価</span><p><strong>${esc(r.advice.label)}</strong>${esc(r.advice.reason)}</p></div></div></div>
    ${failed(r, cur)}<a class="btn" href="${esc(r.search_url)}" target="_blank" rel="noopener">小笠原海運で時刻表を見る</a>${reason(st)}`;
  const two = !x ? "" : `<div class="panel"><h2>船の日程</h2><p class="note">東京発も父島着も11:00、父島発も東京着も15:00です。</p>
      <table><tr><th>東京を出る</th><th>島にいる</th><th>東京に着く</th></tr>${x.sailings.map(s =>
        `<tr class="${s.out === st.depart_date ? "mine" : ""}"><td>${mdw(s.out)}${s.out === st.depart_date ? " この日程" : ""}</td><td>${mdw(s.arrive)}〜${mdw(s.leave)}</td><td>${mdw(s.back)}</td></tr>`).join("")}</table></div>
    <div class="panel"><h2>部屋ごとの往復運賃</h2><table><tr><th>部屋</th><th>学割</th><th>ふつうの運賃</th></tr>${x.classes.map(c =>
      `<tr><td>${esc(c.name)}</td><td><b>${yen(c.student)}</b></td><td>${yen(c.adult)}</td></tr>`).join("")}</table>
      <p class="note small">${x.provisional ? `${+st.depart_date.slice(5, 7)}月の運賃はまだ公表されていません。公表されている中で一番新しい${month}月の運賃で計算しています。燃料代で毎月変わり、おおむね2か月前に決まります。公表されると自動で切り替わります。` : "公表された運賃です。"}</p></div>`;
  el.innerHTML = `<div class="col">${one}</div><div class="col">${two}</div>`;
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

// 基準がどのくらい育ったか
function learn(b, nMarket, nights) {
  if (b.src === "own")
    return `<div class="learn"><div class="row"><b>この路線の記録から作った基準</b><b>${b.days}日分</b></div>
      <p class="note small">記録した日を安い順に並べ、下から4分の1までを「安い」、上から4分の1までを「高い」としています。毎日の記録で更新されます。</p></div>`;
  const done = Math.min(b.days, b.need_days);
  return `<div class="learn"><div class="row"><b>基準づくり</b><b>${done} / ${b.need_days}日</b></div>
    <div class="dots" aria-hidden="true">${Array.from({ length: b.need_days }, (_, i) => `<i class="${i < done ? "on" : ""}"></i>`).join("")}</div>
    <p class="note small">${b.src ? `いまは仮の基準です。出発日が前後1か月以内で、同じ${nights}泊の${nMarket}日分の価格と比べています。` : "まだ基準がありません。"}${b.need_days}日分たまると、次の日からこの路線の記録だけで作る基準に切り替わります。</p></div>`;
}

function table(r, h) {
  const rows = r.baseline_series || [];
  if (!rows.length) return `<div class="scroll"><table><tr><th>日時</th><th>値段</th></tr>${h.slice(-60).reverse().map(x => `<tr><td>${clock(x.t)}</td><td>${yen(x.price)}</td></tr>`).join("")}</table></div>`;
  return `<div class="scroll"><table><tr><th>日</th><th>その日の最安</th><th>安い</th><th>高い</th></tr>${[...rows].reverse().map(x =>
    `<tr><td>${mdw(x.d)}</td><td>${yen(x.low)}</td><td>${x.src ? yen(x.cheap) + "以下" : "なし"}</td><td>${x.src ? yen(x.high) + "以上" : "なし"}</td></tr>`).join("")}</table></div>`;
}

// 出発日をずらしたときの値段（同じ泊数）。前後2週間を含む5週間のカレンダー
function drawCalendar(box, r, snap, st, nights, b) {
  const first = shift(st.depart_date, -14), start = shift(first, -new Date(first + "T00:00:00Z").getUTCDay());
  const days = Array.from({ length: 35 }, (_, i) => shift(start, i));
  const mine = snap[st.depart_date], cheap = b?.src ? b.cheap : 0;
  const best = days.filter(d => snap[d] && d !== st.depart_date).sort((p, q) => snap[p] - snap[q])[0];
  if (!best) { box.remove(); return; }
  box.innerHTML = `<h2>出発日をずらすと</h2><p class="note">同じ${nights}泊での値段（万円）。日付を押すと日程が出ます。</p>
    <div class="cal">${[..."日月火水木金土"].map(w => `<span>${w}</span>`).join("")}${days.map((d, i) => {
      const p = snap[d], label = i === 0 || d.endsWith("-01") ? md(d) : +d.slice(8);
      const cls = d === st.depart_date ? "mine" : p && p <= cheap ? "cheap" : "";
      return `<button data-d="${d}" class="${cls}" ${p ? `aria-pressed="false" aria-label="${mdw(d)}発 ${yen(p)}${cls === "cheap" ? " 安い" : ""}"` : `disabled aria-label="${mdw(d)}発 掲載なし"`}>${label}${cls === "cheap" ? " 安" : ""}<b>${p ? (p / 1e4).toFixed(1) : "–"}</b></button>`;
    }).join("")}</div>
    <div class="pick" aria-live="polite"></div>
    <div class="legend"><span><i class="m"></i>いまの日程</span>${cheap ? `<span><i class="c"></i>安い（${yen(cheap)}以下）</span>` : ""}<span>– は掲載なし</span></div>`;
  const pick = d => {
    picked[r.id] = d;
    box.querySelectorAll(".cal button:not(:disabled)").forEach(x => x.setAttribute("aria-pressed", x.dataset.d === d));
    const back = shift(d, nights), diff = mine ? snap[d] - mine : null;
    const url = r.search_url.replace(/ddate=[\d-]+/, "ddate=" + d).replace(/rdate=[\d-]+/, "rdate=" + back);
    const compare = d === st.depart_date ? "いまの日程" : diff == null ? "" : diff ? `いまの日程より${num(diff)}円${diff < 0 ? "安い" : "高い"}` : "いまの日程と同じ値段";
    box.querySelector(".pick").innerHTML = `<div><b>${yen(snap[d])}</b><p>${mdw(d)} → ${mdw(back)}${d === best ? "（この5週間で最安）" : ""}<br>${compare}</p></div>
      <a href="${esc(url)}" target="_blank" rel="noopener">この日程を見る</a>`;
  };
  box.querySelectorAll(".cal button:not(:disabled)").forEach(x => x.onclick = () => pick(x.dataset.d));
  pick(snap[picked[r.id]] && days.includes(picked[r.id]) ? picked[r.id] : best);
}

function niceStep(v) { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map(m => m * p).find(s => s >= v); }

function drawChart(box, all, rows) {
  const svg = box.querySelector("svg"), tip = box.querySelector(".tip");
  const now = +new Date(all.at(-1).t), from = range ? now - range * DAY : 0;
  const h = all.filter(x => +new Date(x.t) >= from);
  const W = box.clientWidth, H = 210, L = 2, R = 48, T = 12, B = 22;
  const xs = h.map(x => +new Date(x.t)), ys = h.map(x => x.price), x0 = xs[0], x1 = Math.max(now, x0 + 36e5);
  const bs = rows.filter(r => r.src && +at(r.d) + DAY > x0);
  const vals = [...ys, ...bs.flatMap(r => [r.cheap, r.high])];
  let y0 = Math.min(...vals), y1 = Math.max(...vals);
  const pad = Math.max((y1 - y0) * .1, y1 * .01); y0 -= pad; y1 += pad;
  const X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const el = (n, a, text) => { const e = document.createElementNS("http://www.w3.org/2000/svg", n); for (const k in a) e.setAttribute(k, a[k]); if (text) e.textContent = text; svg.append(e); return e; };

  // 「ふつう」の範囲。途切れ（基準なしの日）をまたがないよう、連続する日ごとに1枚の面にする
  const runs = [];
  for (const r of bs) { const last = runs.at(-1)?.at(-1); last && shift(last.d, 1) === r.d ? runs.at(-1).push(r) : runs.push([r]); }
  for (const run of runs) {
    const seg = run.map(r => [X(Math.max(x0, +at(r.d))), X(Math.min(x1, +at(r.d) + DAY)), r]);
    el("path", { fill: "var(--band)", d: "M" + [...seg.flatMap(([a, b, r]) => [`${a} ${Y(r.high)}`, `${b} ${Y(r.high)}`]), ...[...seg].reverse().flatMap(([a, b, r]) => [`${b} ${Y(r.cheap)}`, `${a} ${Y(r.cheap)}`])].join("L") + "Z" });
  }
  const step = niceStep((y1 - y0) / 4);
  for (let v = Math.ceil(y0 / step) * step; v < y1; v += step) {
    el("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "var(--line)" });
    el("text", { x: W - R + 7, y: Y(v) + 4 }, (v / 1e4).toFixed(step % 1e4 ? (step % 1e3 ? 2 : 1) : 0) + "万");
  }
  el("text", { x: L, y: H - 4 }, md(iso(x0)));
  el("text", { x: W - R, y: H - 4, "text-anchor": "end" }, md(iso(x1)));
  el("path", { d: "M" + h.map((x, i) => `${X(xs[i]).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join("L"), fill: "none", stroke: "var(--accent)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });
  el("circle", { cx: X(now), cy: Y(ys.at(-1)), r: 5, fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 2 });

  const cross = el("line", { y1: T, y2: H - B, stroke: "var(--ink-3)", visibility: "hidden" });
  const dot = el("circle", { r: 5, fill: "var(--accent)", stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" });
  const show = ev => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    let i = 0; xs.forEach((v, k) => { if (Math.abs(X(v) - px) < Math.abs(X(xs[i]) - px)) i = k; });
    const cx = X(xs[i]), r = rows.find(r => r.d === iso(xs[i]));
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); dot.setAttribute("cx", cx); dot.setAttribute("cy", Y(ys[i]));
    cross.setAttribute("visibility", "visible"); dot.setAttribute("visibility", "visible");
    tip.innerHTML = `<b>${yen(ys[i])}</b>${clock(h[i].t)}${r?.src ? `<br>ふつう ${yen(r.cheap)}〜${yen(r.high)}` : ""}`;
    tip.style.display = "block";
    const w = tip.offsetWidth / 2; tip.style.left = Math.min(Math.max(cx, w), W - w) + "px";
  };
  svg.addEventListener("pointermove", show); svg.addEventListener("pointerdown", show);
  svg.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); tip.style.display = "none"; });
}

$("reload").onclick = load;
addEventListener("hashchange", load);
let width = innerWidth;
addEventListener("resize", () => { if (data && innerWidth !== width) { width = innerWidth; $("routes").classList.remove("fresh"); render(); } });
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
setInterval(load, 10 * 60 * 1000);
load();

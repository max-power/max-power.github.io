(async () => {
  'use strict';

  const ACCENT = '#d6126b'; // Magenta: hebt sich von gelben Straßen, grünen Parks und blauem Wasser ab
  const GOOD = '#2e9e5b';
  const BAD = '#d64545';
  const HIT_PX = 20;          // Trefferradius in Bildschirmpixeln (fingerfreundlich)
  const HIT_M = 80;           // ... und höchstens so viele Meter (sonst wäre bei Berlin-Zoom alles ein Treffer)
  const HIT_NODE_PX = 24;     // Kreuzung finden: ein Punkt ist schwerer zu treffen als eine Linie
  const HIT_NODE_M = 100;
  const MIN_LEN = 150;        // kürzere Straßen standardmäßig ausblenden
  const MASTERED_BOX = 3;     // ab dieser Leitner-Box gilt eine Straße als gelernt
  const MAX_BOX = 4;
  const STORAGE_KEY = 'wts.progress.v2';
  const SCOPE_KEY = 'wts.scope';
  const DEFAULT_SCOPE = 'ot:Prenzlauer Berg';
  const PROGRESS_DETAIL_LIMIT = 2500; // darüber: ohne Konturen/Tooltips zeichnen (Performance)

  const $ = (sel) => document.querySelector(sel);
  const els = {
    tabs: document.querySelectorAll('.tabs button'),
    scope: $('#scope'),
    stats: $('#stats'),
    quiz: $('#quiz'),
    progressView: $('#progress-view'),
    progressTitle: $('#progress-title'),
    eyebrow: $('#eyebrow'),
    prompt: $('#prompt'),
    inputToggle: $('#input-toggle'),
    kindToggle: $('#kind-toggle'),
    promptSub: $('#prompt-sub'),
    fact: $('#fact'),
    progressModes: $('#progress-modes'),
    choices: $('#choices'),
    typeForm: $('#type-form'),
    typeInput: $('#type-input'),
    datalist: $('#street-list'),
    feedback: $('#feedback'),
    next: $('#next'),
    shortToggle: $('#short-toggle'),
    reset: $('#reset'),
    card: $('#card'),
  };

  // ---------- Text ----------
  function normalize(str) {
    return str
      .toLowerCase()
      .replace(/ß/g, 'ss')
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue') // "Schönhauser" = "Schoenhauser"
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/str\.|str$/g, 'strasse')
      .replace(/[^a-z0-9]/g, '');
  }

  function levenshtein(a, b) {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
      }
    }
    return dp[a.length][b.length];
  }

  function fmtDist(m) {
    return m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`;
  }

  // Straße mit passendem Artikel für Sätze: "der Zaunkönigweg", "die Torstraße", "das Spreeufer".
  // Das Geschlecht folgt aus dem Wortende. Bei Namen mit Präposition ("Am Großen Wannsee") oder
  // unbekanntem Ende steht kein Artikel, damit nichts Falsches dasteht. `accusative`: "den" statt "der".
  const ART_FEM = /(stra(ß|ss)e|allee|gasse|chaussee|promenade|brücke|zeile|aue|bahn|trift|kehre|passage|siedlung|höhe|wiese|insel|lände|reihe|terrasse|furt|ecke|lichtung|schneise|treppe|stiege|kolonie)$/;
  const ART_MASC = /(weg|platz|damm|ring|steig|stieg|steg|pfad|markt|park|hof|graben|berg|anger|bogen|winkel|gang|sprung|plan|korso|zug|kamp|wall|hafen|kai|deich|grund|rain|weiher|see|teich|bruch|busch|forst|wald|garten|hang|sand|stern|zirkel|übergang|kanal|pfuhl|zipfel|ort|stieg|tunnel)$/;
  const ART_NEUT = /(ufer|tor|feld|eck|dreieck|viertel|tal|dorf|karree|rondell|moor|luch|fließ)$/;
  const PREPOSITIONS = new Set(['am', 'an', 'auf', 'aus', 'bei', 'beim', 'im', 'in', 'ins', 'unter', 'vor', 'hinter', 'zum', 'zur', 'zu', 'über', 'um', 'nach', 'von', 'vom', 'hinterm', 'unterm', 'vorm']);
  const CONNECTORS = new Set(['der', 'des', 'den', 'dem', 'von', 'vom', 'am', 'an', 'im', 'in', 'zum', 'zur', 'zu', 'bei', 'auf', 'unter', 'über', 'vor', 'hinter', 'und', 'zwischen']);

  function withArticle(street, accusative = false) {
    const words = street.name.split(/\s+/);
    if (PREPOSITIONS.has(words[0].toLowerCase())) return street.label;
    // "Platz der Republik", "Weg am Tegeler Fließ": das Geschlecht bestimmt das Wort vor dem Verbindungswort
    const cut = words.findIndex((w, i) => i > 0 && CONNECTORS.has(w.toLowerCase()));
    const head = words[cut > 0 ? cut - 1 : words.length - 1].toLowerCase().split('-').pop();
    let art = null;
    if (ART_FEM.test(head)) art = 'die';
    else if (ART_MASC.test(head)) art = accusative ? 'den' : 'der';
    else if (ART_NEUT.test(head)) art = 'das';
    return art ? `${art} ${street.label}` : street.label;
  }

  // ---------- Daten laden ----------
  els.prompt.textContent = 'Lade Straßen …';
  let STREETS;
  try {
    const res = await fetch('data/streets.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    STREETS = await res.json();
  } catch (err) {
    els.prompt.textContent = 'Straßendaten konnten nicht geladen werden.';
    console.error(err);
    return;
  }

  STREETS.forEach((s, i) => {
    s.idx = i; // Position in streets.json: so verweist crossings.json auf Straßen
    let sumLat = 0, sumLng = 0, n = 0;
    const bounds = L.latLngBounds([]);
    s.lines.forEach((seg) => seg.forEach(([la, ln]) => {
      sumLat += la; sumLng += ln; n++;
      bounds.extend([la, ln]);
    }));
    s.center = [sumLat / n, sumLng / n];
    s.bounds = bounds;
    s.norm = normalize(s.name);
  });

  // Eindeutige Namen für die Tipp-Vorschläge (Name -> normalisierter Name)
  const uniqueNames = [...new Map(STREETS.map((s) => [s.name, s.norm]))]
    .sort((a, b) => a[0].localeCompare(b[0], 'de'));

  const streetByLabel = new Map(STREETS.map((s) => [s.label, s]));

  // Lernstand je Modus (Schlüssel) und Anzeigename in der Fortschrittsansicht
  const LEARN_MODES = [
    ['find', 'Finden'],
    ['name', 'Benennen'],
    ['cross', 'Kreuzung: Welche Straße?'],
    ['where', 'Kreuzung: Wo?'],
    ['origin', 'Herkunft: mit Straßenname'],
    ['originmap', 'Herkunft: auf der Karte'],
  ];
  const LEARN_KEYS = LEARN_MODES.map(([k]) => k);
  const emptyProgress = () => Object.fromEntries(LEARN_KEYS.map((k) => [k, {}]));

  // ---------- Zustand ----------
  const state = {
    mode: 'find',          // 'find' | 'name' | 'cross' | 'progress'
    nameInput: 'choice',   // 'choice' | 'type' (Benennen und Kreuzung)
    node: null,            // aktuelle Kreuzung im Modus 'cross': { latlng, others }
    crossKind: 'name',     // 'name' = Welche Straße kreuzt? | 'where' = Wo kreuzen sich A und B?
    target: null,          // 'where': die zweite Straße B
    originKind: 'name',    // 'name' = Straßenname steht da | 'map' = Straße nur markiert
    originTarget: null,    // der abgefragte Namensgeber
    originAnswers: null,   // alle Namensgeber der Straße (jeder zählt als richtig)
    recentNodes: [],
    includeShort: false,
    scope: DEFAULT_SCOPE,
    current: null,
    answered: false,
    recent: [],
    session: { right: 0, total: 0, streak: 0 },
  };

  let progress = loadProgress();

  // Schlüssel des Lernstands: Der Kreuzungs-Modus hat zwei Varianten mit eigenem Stand
  function activeKey() {
    if (state.mode === 'cross' && state.crossKind === 'where') return 'where';
    if (state.mode === 'origin' && state.originKind === 'map') return 'originmap';
    return state.mode;
  }

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && p.find && p.name) {
          // ältere Stände kennen neuere Modi noch nicht
          LEARN_KEYS.forEach((k) => { p[k] = p[k] || {}; });
          return p;
        }
      }
    } catch (e) { /* localStorage kann fehlen oder gesperrt sein */ }
    return emptyProgress();
  }

  function saveProgress() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(progress)); } catch (e) { /* ignorieren */ }
  }

  // ---------- Gebiet (Scope) ----------
  const bezirke = [...new Set(STREETS.map((s) => s.bz))].sort((a, b) => a.localeCompare(b, 'de'));
  const ortsteile = [...new Map(STREETS.map((s) => [s.ot, s.bz]))]
    .sort((a, b) => a[0].localeCompare(b[0], 'de'));
  const validScopes = new Set(['all', 'major', ...bezirke.map((b) => `bz:${b}`), ...ortsteile.map(([o]) => `ot:${o}`)]);

  try {
    const saved = localStorage.getItem(SCOPE_KEY);
    if (saved && validScopes.has(saved)) state.scope = saved;
  } catch (e) { /* ignorieren */ }
  if (!validScopes.has(state.scope)) state.scope = 'all';

  function inScope(s, scope) {
    if (scope === 'all') return true;
    if (scope === 'major') return s.major === 1;
    const [kind, value] = [scope.slice(0, 2), scope.slice(3)];
    return kind === 'bz' ? s.bz === value : s.ot === value;
  }

  let poolCache = null;
  let crossPoolCache = null;
  let originPoolCache = null;
  let scopeBoundsCache = null;

  function pool() {
    if (!poolCache) {
      poolCache = STREETS.filter((s) => (state.includeShort || s.len >= MIN_LEN) && inScope(s, state.scope));
      scopeBoundsCache = null;
      crossPoolCache = null;
      originPoolCache = null;
    }
    return poolCache;
  }

  // ---------- Kreuzungen (werden erst beim ersten Bedarf geladen) ----------
  let crossings = null; // Liste parallel zu STREETS: je Straße [[lat, lng, [Straßenindizes]], ...]

  async function loadCrossings() {
    if (crossings) return true;
    try {
      const res = await fetch('data/crossings.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      crossings = await res.json();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  }

  // Kreuzungen einer Straße mit passenden Gegenstraßen (kurze Straßen nur, wenn sie zugeschaltet sind)
  function crossNodes(street) {
    if (!crossings) return [];
    const out = [];
    for (const [lat, lng, ids] of crossings[street.idx]) {
      const others = ids.map((j) => STREETS[j]).filter((o) => state.includeShort || o.len >= MIN_LEN);
      if (others.length) out.push({ latlng: L.latLng(lat, lng), others });
    }
    return out;
  }

  // ---------- Namensherkunft (wird erst beim ersten Bedarf geladen) ----------
  let origins = null;            // Straßenlabel -> [Namensgeber]; siehe scripts/build_origins.py

  let originPages = [];          // Wikipedia-Seiten, aus denen die Herkunftstexte stammen (für die Quellenangabe)

  // Quellen: Wikidata (origins.json, strukturiert, CC0) und Texte der Wikipedia-Straßenlisten
  // (origin_texts.json, CC BY-SA 4.0). Wo Wikidata einen Namensgeber kennt, hat er Vorrang.
  async function fetchOrigins() {
    if (origins) return true;
    try {
      const [wikidata, texts] = await Promise.all([
        fetch('data/origins.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
        fetch('data/origin_texts.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      origins = wikidata;
      if (texts) {
        originPages = texts.pages;
        for (const [label, e] of Object.entries(texts.streets)) {
          if (origins[label]) continue;
          origins[label] = [{ q: `t:${label}`, n: e.n || '', d: e.d || '', k: e.k, t: e.t, p: e.p }];
        }
      }
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  }

  let originsPromise = null;
  function loadOrigins() {
    if (origins) return Promise.resolve(true);
    if (!originsPromise) originsPromise = fetchOrigins().then((ok) => { if (!ok) originsPromise = null; return ok; });
    return originsPromise;
  }

  // Straßen, die in einem Modus abgefragt werden können
  // (Kreuzung: mit mindestens einer Kreuzung, Herkunft: mit bekanntem Namensgeber)
  function poolFor(mode) {
    const base = pool();
    if (mode === 'cross' || mode === 'where') {
      if (!crossings) return [];
      if (!crossPoolCache) crossPoolCache = base.filter((s) => crossNodes(s).length > 0);
      return crossPoolCache;
    }
    if (mode === 'origin' || mode === 'originmap') {
      if (!origins) return [];
      if (!originPoolCache) {
        originPoolCache = {
          // "mit Straßenname" zeigt nur Beschreibungen, braucht also mindestens eine
          origin: base.filter((s) => origins[s.label] && origins[s.label].some((n) => askableByDesc(s, n))),
          originmap: base.filter((s) => origins[s.label]),
        };
      }
      return originPoolCache[mode];
    }
    return base;
  }

  function scopeBounds() {
    if (!scopeBoundsCache) {
      const b = L.latLngBounds([]);
      pool().forEach((s) => b.extend(s.bounds));
      scopeBoundsCache = b.isValid() ? b : L.latLngBounds([[52.34, 13.09], [52.68, 13.76]]);
    }
    return scopeBoundsCache;
  }

  function buildScopeSelect() {
    const counts = new Map();
    const bump = (key) => counts.set(key, (counts.get(key) || 0) + 1);
    STREETS.forEach((s) => {
      if (!state.includeShort && s.len < MIN_LEN) return;
      bump('all');
      if (s.major) bump('major');
      bump(`bz:${s.bz}`);
      bump(`ot:${s.ot}`);
    });
    const fmt = (n) => (n || 0).toLocaleString('de-DE');
    const option = (value, text) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = `${text} (${fmt(counts.get(value))})`;
      return o;
    };
    const group = (label, items) => {
      const g = document.createElement('optgroup');
      g.label = label;
      items.forEach((o) => g.appendChild(o));
      return g;
    };
    els.scope.innerHTML = '';
    els.scope.appendChild(option('all', 'Ganz Berlin'));
    els.scope.appendChild(option('major', 'Hauptstraßen, ganz Berlin'));
    els.scope.appendChild(group('Bezirke', bezirke.map((b) => option(`bz:${b}`, b))));
    els.scope.appendChild(group('Ortsteile', ortsteile.map(([o, b]) => option(`ot:${o}`, `${o} · ${b}`))));
    els.scope.value = state.scope;
  }

  // ---------- Karte ----------
  const map = L.map('map', { zoomSnap: 0.5, attributionControl: true });
  map.attributionControl.setPrefix(false);
  map.fitBounds(scopeBounds());

  // Basiskarte: OpenFreeMap (OpenStreetMap-Daten, kein API-Key nötig).
  const STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';
  const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://openfreemap.org">OpenFreeMap</a>';

  // Beschriftungen, die zur Orientierung dienen, aber keine Straßennamen verraten:
  // Ortsteile/Kieze, Gewässer und Bahnhofs-Symbole (Bahnhofsnamen werden ausgeblendet,
  // weil sie oft wie eine Straße heißen).
  const KEEP_LABELS = new Set([
    'label_other', 'label_village',
    'water_name_point_label', 'water_name_line_label', 'waterway_line_label',
    'poi_transit',
  ]);

  function buildMapStyle(style) {
    style.layers = style.layers.filter((l) => l.type !== 'symbol' || KEEP_LABELS.has(l.id));
    style.layers.forEach((l) => {
      l.paint = l.paint || {};
      switch (l.id) {
        case 'poi_transit':
          l.filter = ['==', ['get', 'class'], 'rail'];
          l.layout['text-field'] = '';
          l.layout['icon-size'] = 0.9;
          break;
        case 'label_other':
          l.layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 8, 11, 12, 14];
          l.paint['text-color'] = '#4a4f63';
          l.paint['text-halo-width'] = 2;
          break;
        case 'background':
          l.paint['background-color'] = '#f1ede4';
          break;
        // Mehr Kontrast: Grünflächen, Wasser, Bahn und Gebäude klarer absetzen
        case 'park':
        case 'landcover-grass-park':
          l.paint['fill-color'] = '#bfe3a6';
          l.paint['fill-opacity'] = 0.9;
          break;
        case 'landcover-wood':
        case 'landcover-grass':
          l.paint['fill-color'] = '#cfe8bb';
          l.paint['fill-opacity'] = 0.8;
          break;
        case 'landuse-cemetery':
          l.paint['fill-color'] = '#c4dcb0';
          break;
        case 'water':
          l.paint['fill-color'] = '#7fb8ec';
          break;
        case 'waterway-river':
        case 'waterway-other':
        case 'waterway-stream-canal':
          l.paint['line-color'] = '#7fb8ec';
          break;
        case 'building':
        case 'building-top':
          l.paint['fill-color'] = '#ddd5c8';
          l.paint['fill-opacity'] = 1;
          break;
        case 'railway-transit':
        case 'railway':
          l.paint['line-color'] = '#6b7280';
          l.paint['line-opacity'] = 1;
          break;
        default:
          break;
      }
    });
    return style;
  }

  fetch(STYLE_URL)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((style) => {
      L.maplibreGL({ style: buildMapStyle(style), attribution: OSM_ATTRIBUTION }).addTo(map);
      styleLoaded = true;
    })
    .catch(() => showFallbackBase(true));

  // Notlösung ohne Karte (offline oder Kartendienst nicht erreichbar):
  // das Straßennetz aus den eigenen Daten als graue Linien unter den Markierungen.
  let styleLoaded = false;
  let fallbackBase = null;
  map.createPane('fallback').style.zIndex = 350;

  function showFallbackBase(show) {
    if (!show) {
      if (fallbackBase) map.removeLayer(fallbackBase);
      return;
    }
    if (!fallbackBase) {
      const renderer = L.canvas({ pane: 'fallback' });
      fallbackBase = L.layerGroup(STREETS.map((s) => L.polyline(s.lines, {
        color: '#c9c5bb', weight: 2, interactive: false, renderer, pane: 'fallback',
      })));
      map.attributionControl.addAttribution('Straßendaten: Land Berlin (Detailnetz, dl-de/zero-2-0)');
    }
    fallbackBase.addTo(map);
  }

  window.addEventListener('offline', () => showFallbackBase(true));
  window.addEventListener('online', () => { if (styleLoaded) showFallbackBase(false); });
  if (!navigator.onLine) showFallbackBase(true);

  const quizLayer = L.layerGroup().addTo(map);
  const progressLayer = L.layerGroup();
  const progressRenderer = L.canvas({ padding: 0.3 });

  function resetView() {
    map.fitBounds(scopeBounds(), { animate: true });
  }

  // Zeigt `bounds` im sichtbaren Bereich oberhalb der Karte (Card). Springt nur, wenn nötig.
  function fitTo(bounds) {
    const size = map.getSize();
    const bottom = els.card.offsetHeight + 50;
    const sw = map.latLngToContainerPoint(bounds.getSouthWest());
    const ne = map.latLngToContainerPoint(bounds.getNorthEast());
    const inView = sw.x >= 20 && ne.x <= size.x - 20 && ne.y >= 50 && sw.y <= size.y - bottom;
    // Auch heranzoomen, wenn die Straße auf dem Bildschirm winzig ist (z. B. kurze Straße bei Berlin-Zoom)
    const tiny = Math.max(Math.abs(ne.x - sw.x), Math.abs(sw.y - ne.y)) < 60;
    if (inView && !tiny) return;
    map.fitBounds(bounds, { paddingTopLeft: [40, 60], paddingBottomRight: [40, bottom], maxZoom: 16 });
  }

  function drawStreet(street, color) {
    L.polyline(street.lines, { color: '#fff', weight: 11, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(quizLayer);
    L.polyline(street.lines, { color, weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(quizLayer);
  }

  // ---------- Geometrie ----------
  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = a.x + t * dx, y = a.y + t * dy;
    return { d: Math.hypot(p.x - x, p.y - y), x, y };
  }

  // Nächster Punkt einer Straße zum Klick (in Bildschirmpixeln)
  function closestOnStreet(street, containerPt) {
    let best = { px: Infinity, latlng: null };
    for (const seg of street.lines) {
      let prev = map.latLngToContainerPoint(seg[0]);
      for (let i = 1; i < seg.length; i++) {
        const cur = map.latLngToContainerPoint(seg[i]);
        const r = segDist(containerPt, prev, cur);
        if (r.d < best.px) best = { px: r.d, latlng: map.containerPointToLatLng([r.x, r.y]) };
        prev = cur;
      }
    }
    return best;
  }

  // Welche (andere) Straße liegt unter dem Klick?
  function nearestStreet(containerPt, latlng, exclude) {
    let best = null;
    for (const s of STREETS) {
      if (s === exclude || !s.bounds.pad(0.05).contains(latlng)) continue;
      const r = closestOnStreet(s, containerPt);
      if (r.px > HIT_PX * 1.25 || map.distance(latlng, r.latlng) > HIT_M * 1.5) continue;
      if (!best || r.px < best.px) best = { street: s, px: r.px };
    }
    return best ? best.street : null;
  }

  // ---------- Lernlogik (vereinfachtes Leitner-System) ----------
  const WEIGHTS = [8, 4, 2, 1, 0.4];
  const UNSEEN_WEIGHT = 6;

  function boxOf(mode, key) {
    const p = progress[mode][key];
    return p ? p.box : null;
  }

  function pickStreet() {
    const candidates = poolFor(state.mode);
    const fresh = candidates.filter((s) => !state.recent.includes(s.label));
    const list = fresh.length ? fresh : candidates;
    const weights = list.map((s) => {
      const b = boxOf(activeKey(), s.label);
      return b === null ? UNSEEN_WEIGHT : WEIGHTS[b];
    });
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) {
      r -= weights[i];
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  function record(street, ok) {
    const p = progress[activeKey()][street.label] || { box: 0, seen: 0, right: 0 };
    p.seen += 1;
    if (ok) { p.right += 1; p.box = Math.min(MAX_BOX, p.box + 1); } else { p.box = 0; }
    progress[activeKey()][street.label] = p;
    saveProgress();

    state.session.total += 1;
    if (ok) { state.session.right += 1; state.session.streak += 1; } else { state.session.streak = 0; }
    state.recent.push(street.label);
    if (state.recent.length > 8) state.recent.shift();
    renderStats();
  }

  function masteredCount(mode) {
    return poolFor(mode).filter((s) => (boxOf(mode, s.label) ?? -1) >= MASTERED_BOX).length;
  }

  // ---------- Rendering ----------
  function renderStats() {
    const { right, total, streak } = state.session;
    const mode = state.mode === 'progress' ? 'find' : activeKey();
    els.stats.innerHTML = '';
    const parts = [
      ['Richtig', `${right}/${total}`],
      ['Serie', String(streak)],
      ['Gelernt', `${masteredCount(mode)}/${poolFor(mode).length}`],
    ];
    parts.forEach(([label, value], i) => {
      if (i) els.stats.append(' · ');
      els.stats.append(`${label} `);
      const b = document.createElement('b');
      b.textContent = value;
      els.stats.append(b);
    });
  }

  function setFeedback(text, kind) {
    els.feedback.textContent = text;
    els.feedback.className = `feedback ${kind}`;
    els.feedback.hidden = false;
  }

  function finishQuestion() {
    state.answered = true;
    els.next.hidden = false;
    els.next.focus({ preventScroll: true });
  }

  function nextQuestion() {
    state.answered = false;
    els.feedback.hidden = true;
    els.fact.hidden = true;
    els.promptSub.hidden = true;
    els.shortToggle.closest('label').hidden = false;
    els.choices.classList.remove('stacked');
    els.next.hidden = true;
    quizLayer.clearLayers();
    if (!poolFor(state.mode).length) {
      state.current = null;
      els.kindToggle.hidden = true;
      els.eyebrow.textContent = 'Keine Straßen';
      els.prompt.textContent = 'In diesem Gebiet gibt es keine passenden Straßen.';
      els.choices.hidden = true;
      els.typeForm.hidden = true;
      els.inputToggle.hidden = true;
      return;
    }
    state.current = pickStreet();
    if (state.mode === 'find') startFind(state.current);
    else if (state.mode === 'cross') {
      if (state.crossKind === 'where') startWhere(state.current);
      else startCross(state.current);
    } else if (state.mode === 'origin') startOrigin(state.current);
    else startName(state.current);
  }

  // --- Modus: Finden ---
  function startFind(street) {
    els.kindToggle.hidden = true;
    els.eyebrow.textContent = 'Finde auf der Karte';
    els.prompt.textContent = street.label;
    els.inputToggle.hidden = true;
    els.choices.hidden = true;
    els.typeForm.hidden = true;
    resetView();
  }

  map.on('click', (e) => {
    if (state.answered || !state.current) return;
    if (state.mode === 'find') judgeFind(e);
    else if (state.mode === 'cross' && state.crossKind === 'where') judgeWhere(e);
  });

  function judgeFind(e) {
    const street = state.current;
    const hit = closestOnStreet(street, e.containerPoint);
    const metres = map.distance(e.latlng, hit.latlng);
    const closeOnScreen = hit.px <= HIT_PX;
    const ok = closeOnScreen && metres <= HIT_M;

    quizLayer.clearLayers();
    drawStreet(street, ok ? GOOD : BAD);

    if (ok) {
      setFeedback('Richtig, getroffen!', 'good');
    } else {
      L.polyline([e.latlng, hit.latlng], { color: BAD, weight: 2, dashArray: '6 6' }).addTo(quizLayer);
      L.circleMarker(e.latlng, { radius: 7, color: '#fff', weight: 2, fillColor: BAD, fillOpacity: 1 }).addTo(quizLayer);
      let msg;
      if (closeOnScreen) {
        msg = `Knapp daneben, ${fmtDist(metres)} entfernt. Zoome näher heran, dann triffst du genauer.`;
      } else {
        msg = `Daneben, ${fmtDist(metres)} entfernt.`;
        const other = nearestStreet(e.containerPoint, e.latlng, street);
        if (other) msg += ` Dort liegt ${withArticle(other)}.`;
      }
      setFeedback(msg, 'bad');
    }
    record(street, ok);
    finishQuestion();
    const focus = ok ? street.bounds : L.latLngBounds(street.bounds.getSouthWest(), street.bounds.getNorthEast()).extend(e.latlng);
    showOrigins([street], () => fitTo(focus));
  }

  // --- Gemeinsam für Benennen und Kreuzung ---
  // Richtige Antworten: bei "Benennen" die Straße selbst, bei "Kreuzung" alle Straßen, die dort auf die markierte treffen.
  function answers() {
    return state.mode === 'cross' ? state.node.others : [state.current];
  }

  function wrongText() {
    const list = answers();
    if (state.mode === 'cross') {
      return list.length === 1
        ? `Leider nein, dort kreuzt ${withArticle(list[0], true)}.`
        : `Leider nein, dort kreuzen: ${list.slice(0, 3).map((o) => o.label).join(', ')}.`;
    }
    return `Leider nein, das ist ${withArticle(list[0])}.`;
  }

  function shuffled(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function drawNodeMarker(latlng) {
    L.circleMarker(latlng, { radius: 15, color: '#1f2430', weight: 3, fillColor: '#fff', fillOpacity: 0.35, interactive: false }).addTo(quizLayer);
    L.circleMarker(latlng, { radius: 4, color: '#1f2430', weight: 1, fillColor: '#1f2430', fillOpacity: 1, interactive: false }).addTo(quizLayer);
  }

  // Zeigt nach der Antwort die Straße(n) und ggf. den Kreuzungspunkt in den Ergebnisfarben
  function revealAnswer(ok) {
    quizLayer.clearLayers();
    if (state.mode === 'cross') {
      answers().forEach((o) => drawStreet(o, GOOD));
      drawStreet(state.current, ACCENT);
      drawNodeMarker(state.node.latlng);
    } else {
      drawStreet(state.current, ok ? GOOD : BAD);
    }
  }

  function renderAnswerInput(buildOptions) {
    if (state.nameInput === 'choice') {
      els.typeForm.hidden = true;
      els.choices.hidden = false;
      els.choices.innerHTML = '';
      shuffled(buildOptions()).forEach((opt) => {
        const btn = document.createElement('button');
        btn.textContent = opt.label;
        btn.dataset.key = opt.label;
        btn.addEventListener('click', () => judgeChoice(opt, btn));
        els.choices.appendChild(btn);
      });
    } else {
      els.choices.hidden = true;
      els.typeForm.hidden = false;
      els.typeInput.value = '';
      els.datalist.innerHTML = '';
      els.typeInput.disabled = false;
      els.typeInput.focus({ preventScroll: true });
    }
  }

  // --- Modus: Benennen ---
  function distractors(street, count) {
    const [lat, lng] = street.center;
    const scale = Math.cos((lat * Math.PI) / 180);
    const near = STREETS
      .filter((s) => s !== street && s.norm !== street.norm)
      .map((s) => ({ s, d: Math.hypot((s.center[0] - lat), (s.center[1] - lng) * scale) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 10)
      .map((x) => x.s);
    return shuffled(near).slice(0, count);
  }

  function startName(street) {
    els.kindToggle.hidden = true;
    els.eyebrow.textContent = 'Auf der Karte markiert';
    els.prompt.textContent = 'Wie heißt diese Straße?';
    els.inputToggle.hidden = false;
    drawStreet(street, ACCENT);
    renderAnswerInput(() => [street, ...distractors(street, 3)]);

    // Erst nach dem Aufbau der Card (Höhe steht fest) die Straße ins Bild holen.
    // Bei weit herausgezoomter Ansicht (Gesamtübersicht) immer auf die Straße zoomen.
    if (map.getZoom() < 13) {
      map.fitBounds(street.bounds, { maxZoom: 16, paddingTopLeft: [40, 60], paddingBottomRight: [40, els.card.offsetHeight + 50] });
    } else {
      fitTo(street.bounds);
    }
  }

  // --- Modus: Kreuzung ---
  // Nächstgelegene Straßen (nach Mittelpunkt) als Auffüller für Falschantworten
  function nearbyStreets(latlng, excludedIdx, excludedNorms, count) {
    const scale = Math.cos((latlng.lat * Math.PI) / 180);
    const near = STREETS
      .filter((s) => !excludedIdx.has(s.idx) && !excludedNorms.has(s.norm) && (state.includeShort || s.len >= MIN_LEN))
      .map((s) => ({ s, d: Math.hypot(s.center[0] - latlng.lat, (s.center[1] - latlng.lng) * scale) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, count * 3)
      .map((x) => x.s);
    return shuffled(near).slice(0, count);
  }

  // Eine richtige Antwort plus drei Falschantworten. Plausibelste Falschantworten:
  // andere Straßen, die dieselbe Straße an anderer Stelle kreuzen (nahe Stellen zuerst).
  function crossOptions(street, node) {
    const answer = node.others[Math.floor(Math.random() * node.others.length)];
    const excludedIdx = new Set([street.idx, ...node.others.map((o) => o.idx)]);
    const excludedNorms = new Set([street.norm, ...node.others.map((o) => o.norm)]);
    const seen = new Set(excludedIdx);
    const cand = [];
    for (const n of crossNodes(street)) {
      if (n.latlng.equals(node.latlng)) continue;
      const d = node.latlng.distanceTo(n.latlng);
      for (const o of n.others) {
        if (seen.has(o.idx) || excludedNorms.has(o.norm)) continue;
        seen.add(o.idx);
        cand.push({ o, d });
      }
    }
    const picked = shuffled(cand.sort((a, b) => a.d - b.d).slice(0, 6).map((c) => c.o)).slice(0, 3);
    if (picked.length < 3) {
      const taken = new Set([...excludedIdx, ...picked.map((p) => p.idx)]);
      picked.push(...nearbyStreets(node.latlng, taken, excludedNorms, 3 - picked.length));
    }
    return [answer, ...picked];
  }

  // Wählt eine zufällige Kreuzung der Straße, möglichst eine, die zuletzt nicht dran war
  function chooseNode(street) {
    const nodes = crossNodes(street);
    const key = (n) => `${street.idx}:${n.latlng.lat},${n.latlng.lng}`;
    const fresh = nodes.filter((n) => !state.recentNodes.includes(key(n)));
    const list = fresh.length ? fresh : nodes;
    const node = list[Math.floor(Math.random() * list.length)];
    state.recentNodes.push(key(node));
    if (state.recentNodes.length > 30) state.recentNodes.shift();
    return node;
  }

  function startCross(street, reuse = false) {
    if (!reuse) state.node = chooseNode(street);
    const node = state.node;
    setKindToggle('cross');
    els.kindToggle.hidden = false;
    els.eyebrow.textContent = 'Kreuzung';
    els.prompt.textContent = `Welche Straße kreuzt ${withArticle(street, true)} an der Markierung?`;
    els.inputToggle.hidden = false;
    drawStreet(street, ACCENT);
    drawNodeMarker(node.latlng);
    renderAnswerInput(() => crossOptions(street, node));
    // Auf die Kreuzung zoomen, im freien Bereich oberhalb der Card
    map.fitBounds(L.latLngBounds([node.latlng, node.latlng]), {
      maxZoom: 15, paddingTopLeft: [40, 60], paddingBottomRight: [40, els.card.offsetHeight + 50],
    });
  }

  // --- Modus: Kreuzung, Variante "Wo?" ---
  function startWhere(street) {
    state.node = chooseNode(street);
    state.target = state.node.others[Math.floor(Math.random() * state.node.others.length)];
    setKindToggle('cross');
    els.kindToggle.hidden = false;
    els.inputToggle.hidden = true;
    els.choices.hidden = true;
    els.typeForm.hidden = true;
    els.eyebrow.textContent = 'Kreuzung auf der Karte finden';
    els.prompt.textContent = `Wo kreuzen sich ${street.label} und ${state.target.label}?`;
    resetView();
  }

  function judgeWhere(e) {
    const a = state.current;
    const b = state.target;
    // Zwei Straßen können sich mehrfach treffen: jede gemeinsame Kreuzung zählt
    const shared = crossNodes(a).filter((n) => n.others.includes(b));
    let best = null;
    for (const n of shared) {
      const metres = map.distance(e.latlng, n.latlng);
      if (!best || metres < best.metres) {
        best = { n, metres, px: map.latLngToContainerPoint(n.latlng).distanceTo(e.containerPoint) };
      }
    }
    const closeOnScreen = best.px <= HIT_NODE_PX;
    const ok = closeOnScreen && best.metres <= HIT_NODE_M;
    compactAnswerCard(null, null);

    quizLayer.clearLayers();
    drawStreet(a, ok ? GOOD : BAD);
    drawStreet(b, ok ? GOOD : BAD);
    shared.forEach((n) => drawNodeMarker(n.latlng));

    if (ok) {
      setFeedback('Richtig, getroffen!', 'good');
    } else {
      L.polyline([e.latlng, best.n.latlng], { color: BAD, weight: 2, dashArray: '6 6' }).addTo(quizLayer);
      L.circleMarker(e.latlng, { radius: 7, color: '#fff', weight: 2, fillColor: BAD, fillOpacity: 1 }).addTo(quizLayer);
      setFeedback(
        closeOnScreen
          ? `Knapp daneben, ${fmtDist(best.metres)} entfernt. Zoome näher heran, dann triffst du genauer.`
          : `Daneben, ${fmtDist(best.metres)} von der Kreuzung entfernt.`,
        'bad',
      );
    }
    record(a, ok);
    finishQuestion();
    const focus = L.latLngBounds(shared.map((n) => n.latlng));
    if (!ok) focus.extend(e.latlng);
    showOrigins([a, b], () => (ok ? ensureVisible(best.n.latlng) : fitTo(focus)));
  }

  function judgeChoice(opt, btn) {
    if (state.answered) return;
    const list = answers();
    const ok = list.includes(opt);
    const keys = new Set(list.map((o) => o.label));
    els.choices.querySelectorAll('button').forEach((b) => {
      b.disabled = true;
      if (keys.has(b.dataset.key)) b.classList.add('good');
    });
    if (!ok) btn.classList.add('bad');
    compactAnswerCard(keys, btn);
    revealAnswer(ok);
    setFeedback(ok ? 'Richtig!' : wrongText(), ok ? 'good' : 'bad');
    record(state.current, ok);
    finishQuestion();
    showAnswerOrigins();
  }

  // Tipp-Vorschläge erst ab zwei Buchstaben (bei ~10.000 Straßen wäre eine volle Liste zu träge und verriete zu viel)
  els.typeInput.addEventListener('input', () => {
    const q = normalize(els.typeInput.value);
    els.datalist.innerHTML = '';
    if (q.length < 2) return;
    const hits = [];
    for (const [name, norm] of uniqueNames) {
      if (norm.includes(q)) hits.push([name, norm.startsWith(q) ? 0 : 1]);
      if (hits.length >= 300) break;
    }
    hits.sort((a, b) => a[1] - b[1]).slice(0, 20).forEach(([name]) => {
      const opt = document.createElement('option');
      opt.value = name;
      els.datalist.appendChild(opt);
    });
  });

  els.typeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.answered || (state.mode !== 'name' && state.mode !== 'cross')) return;
    if (state.mode === 'cross' && state.crossKind === 'where') return;
    const guess = normalize(els.typeInput.value);
    if (!guess) return;
    const list = answers();
    const exact = list.some((o) => o.norm === guess);
    const near = exact ? null : list.find((o) => guess.length >= 8 && levenshtein(guess, o.norm) <= 1);
    const ok = exact || Boolean(near);
    els.typeInput.disabled = true;
    els.datalist.innerHTML = '';
    compactAnswerCard(null, null);
    revealAnswer(ok);
    if (exact) setFeedback('Richtig!', 'good');
    else if (near) setFeedback(`Fast, richtig geschrieben: ${near.name}`, 'good');
    else setFeedback(wrongText(), 'bad');
    record(state.current, ok);
    finishQuestion();
    showAnswerOrigins();
  });

  // Beschriftung und Auswahl des Umschalters je Modus (Kreuzung und Herkunft haben je zwei Fragearten)
  function setKindToggle(mode) {
    const opts = mode === 'origin'
      ? [['name', 'Mit Straßenname'], ['map', 'Auf der Karte']]
      : [['name', 'Welche Straße?'], ['where', 'Wo?']];
    const current = mode === 'origin' ? state.originKind : state.crossKind;
    els.kindToggle.querySelectorAll('button').forEach((b, i) => {
      b.dataset.kind = opts[i][0];
      b.textContent = opts[i][1];
      b.setAttribute('aria-pressed', String(opts[i][0] === current));
    });
  }

  // --- Modus: Herkunft ---
  const cap =(s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

  function lifespan(n) {
    if (n.k !== 'p') return '';
    if (n.b && n.e) return `${n.b}–${n.e}`;
    if (n.b) return `* ${n.b}`;
    return n.e ? `† ${n.e}` : '';
  }

  // Kurzbeschreibung mit Lebensdaten (die Wikidata-Beschreibung nennt sie manchmal schon)
  function namesakeSub(n) {
    const years = lifespan(n);
    if (years && !/\d{4}/.test(n.d || '')) return n.d ? `${cap(n.d)} (${years})` : years;
    return cap(n.d || '');
  }

  // Name zur Anzeige: bei Texten aus der Wikipedia ohne Namensteil der ganze Text
  const shownName = (n) => n.n || n.t || '';

  // Ob die Beschreibung als Auswahloption taugt. Wikidata-Beschreibungen sind konkret; bei Wikipedia-Texten
  // sind kurze wie "Maler" oder "Vorname" zu unbestimmt (viele Straßen hätten dieselbe).
  function hasDesc(n) {
    if (!n.t) return Boolean(n.d);
    const d = n.d || '';
    return d.length >= 12 && d.split(/\s+/).filter(Boolean).length >= 3;
  }

  // Verrät die Beschreibung die Antwort? Z. B. "Kurfürst von Brandenburg" beim Kurfürstendamm.
  // Verglichen werden die ersten fünf Buchstaben aller längeren Wörter; allgemeine Wörter zählen nicht.
  const GENERIC_WORDS = new Set([
    'stadt', 'strasse', 'platz', 'gemeinde', 'ortsteil', 'region', 'deutscher', 'deutsche', 'preussischer',
    'preussische', 'berlin', 'landkreis', 'brandenburg', 'sachsen', 'bayern', 'niedersachsen', 'schleswig',
    'holstein', 'nordrhein', 'westfalen', 'thueringen', 'mecklenburg', 'vorpommern', 'rheinland', 'pfalz',
    'hessen', 'baden', 'wuerttemberg', 'kreisstadt', 'grossstadt', 'ortschaft', 'dorf', 'fluss', 'bahnhof',
  ]);
  const plainWords = (s) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z]+/).filter((w) => w.length >= 5);

  function leaksName(street, n) {
    const own = plainWords(street.name.replace(/(straße|strasse|platz|weg|allee|damm|ufer|gasse|steig|chaussee|promenade|ring)$/i, ''));
    const desc = plainWords(n.d || '').filter((w) => !GENERIC_WORDS.has(w));
    return own.some((a) => desc.some((b) => a.slice(0, 5) === b.slice(0, 5)));
  }

  // Für "mit Straßenname": brauchbare Beschreibung, die die Antwort nicht verrät
  const askableByDesc = (street, n) => hasDesc(n) && !leaksName(street, n);

  function wikiUrl(n) {
    return `https://de.wikipedia.org/wiki/${encodeURIComponent(n.w.replace(/ /g, '_'))}`;
  }

  // Auswahlkarten mit Titel und Untertitel (Herkunft)
  function renderOptionCards(options, describe, onPick) {
    els.inputToggle.hidden = true;
    els.typeForm.hidden = true;
    els.choices.hidden = false;
    els.choices.classList.add('stacked');
    els.choices.innerHTML = '';
    shuffled(options).forEach((opt) => {
      const { key, title, sub } = describe(opt);
      const btn = document.createElement('button');
      btn.dataset.key = key;
      const strong = document.createElement('strong');
      strong.textContent = title;
      btn.appendChild(strong);
      if (sub) {
        const small = document.createElement('small');
        small.textContent = sub;
        btn.appendChild(small);
      }
      btn.addEventListener('click', () => onPick(opt, btn));
      els.choices.appendChild(btn);
    });
  }

  // Falschantworten: Namensgeber gleicher Art (Person, Ort, anderes) von Straßen in der Nähe,
  // bei Personen möglichst gleichen Geschlechts. uniqueDesc: keine zwei Optionen mit gleicher Beschreibung.
  function namesakeDistractors(street, list, count, uniqueDesc) {
    const target = list[0];
    const seen = new Set(list.map((n) => n.q));
    const usedDesc = new Set(list.map((n) => descKey(n)));
    const scale = Math.cos((street.center[0] * Math.PI) / 180);
    const cands = [];
    for (const [label, arr] of Object.entries(origins)) {
      const s = streetByLabel.get(label);
      if (!s) continue;
      const d = Math.hypot(s.center[0] - street.center[0], (s.center[1] - street.center[1]) * scale);
      for (const n of arr) {
        if (uniqueDesc && !askableByDesc(street, n)) continue; // ohne brauchbare Beschreibung gäbe es nur den Namen; verratende wären irreführend
        if (n.k === target.k && !seen.has(n.q)) cands.push({ n, d, sameGender: target.k !== 'p' || n.g === target.g });
      }
    }
    cands.sort((a, b) => a.d - b.d);
    const picked = [];
    const take = (filter) => {
      let looked = 0;
      for (const c of cands) {
        if (looked++ >= count * 40) break; // nur aus den nächsten Kandidaten ziehen
        if (seen.has(c.n.q) || !filter(c)) continue;
        if (uniqueDesc && usedDesc.has(descKey(c.n))) continue;
        seen.add(c.n.q);
        usedDesc.add(descKey(c.n));
        picked.push(c.n);
      }
    };
    take((c) => c.sameGender);
    if (picked.length < count * 3) take(() => true);
    return shuffled(picked.slice(0, count * 4)).slice(0, count);
  }

  function descKey(n) {
    return (namesakeSub(n) || n.n).toLowerCase();
  }

  // Zwei Fragearten:
  //  name: der Straßenname steht da, die Optionen zeigen nur Beschreibungen (der Name des Namensgebers
  //        würde sonst oft die Antwort verraten, z. B. bei "Agnes-Wabnitz-Straße")
  //  map:  die Straße ist nur markiert, die Optionen zeigen Name und Beschreibung
  function startOrigin(street) {
    const list = origins[street.label];
    const named = state.originKind === 'name';
    state.originAnswers = list;
    const askable = named ? list.filter((n) => askableByDesc(street, n)) : list; // "mit Straßenname": nur brauchbare, nicht verratende Beschreibungen
    state.originTarget = askable[Math.floor(Math.random() * askable.length)];
    setKindToggle('origin');
    els.kindToggle.hidden = false;
    els.eyebrow.textContent = 'Namensherkunft';
    els.prompt.textContent = named ? `Wonach ist ${withArticle(street)} benannt?` : 'Wonach ist die markierte Straße benannt?';
    drawStreet(street, ACCENT);

    const options = [state.originTarget, ...namesakeDistractors(street, list, 3, named)];
    const describe = named
      ? (n) => ({ key: n.q, title: namesakeSub(n) || shownName(n), sub: '' })
      : (n) => ({ key: n.q, title: shownName(n), sub: n.n ? namesakeSub(n) : '' });
    renderOptionCards(options, describe, judgeOrigin);

    if (map.getZoom() < 13) {
      map.fitBounds(street.bounds, { maxZoom: 16, paddingTopLeft: [40, 60], paddingBottomRight: [40, els.card.offsetHeight + 50] });
    } else {
      fitTo(street.bounds);
    }
  }

  const extLink = (href, text) => {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = text;
    return a;
  };

  // Info-Karte zu Namensgebern. Jeder Block ist eine Straße (mit Titel) oder, im Herkunfts-Modus, nur die Namensgeber.
  // Texte aus der Wikipedia bekommen am Ende eine gemeinsame Quellenzeile (CC BY-SA 4.0).
  function renderFactBlocks(blocks, maxPerBlock = 3) {
    els.fact.innerHTML = '';
    const body = document.createElement('div'); // auf kleinen Bildschirmen scrollbar; die Quellenzeile bleibt außerhalb
    body.className = 'fact-body';
    els.fact.appendChild(body);
    const pageIdx = [];
    blocks.forEach(({ title, namesakes }) => {
      namesakes.slice(0, maxPerBlock).forEach((n, i) => {
        const p = document.createElement('p');
        if (title) {
          const t = document.createElement('strong');
          t.textContent = i === 0 ? `${title}: ` : '';
          if (i === 0) p.appendChild(t);
        }
        if (n.t) {
          p.append(n.t);
          if (!pageIdx.includes(n.p)) pageIdx.push(n.p);
        } else {
          const name = document.createElement(title ? 'span' : 'strong');
          name.textContent = n.n;
          p.appendChild(name);
          const sub = namesakeSub(n);
          if (sub) p.append(` – ${sub}`);
          if (n.w) p.append(' ', extLink(wikiUrl(n), 'Wikipedia ↗'));
        }
        body.appendChild(p);
      });
    });
    const pages = pageIdx.map((i) => originPages[i]).filter(Boolean);
    if (pages.length) {
      const src = document.createElement('p');
      src.className = 'src';
      src.append('Quelle: Wikipedia, ');
      pages.forEach((page, i) => {
        const title = encodeURIComponent(page.t.replace(/ /g, '_'));
        if (i) src.append(', ');
        src.append(extLink(`https://de.wikipedia.org/wiki/${title}`, page.t.replace(/^Liste der /, '')),
          ' (', extLink(`https://de.wikipedia.org/w/index.php?title=${title}&action=history`, 'Autoren'), ')');
      });
      src.append(', ', extLink('https://creativecommons.org/licenses/by-sa/4.0/deed.de', 'CC BY-SA 4.0'), ', gekürzt');
      els.fact.appendChild(src);
    }
    els.fact.hidden = !blocks.some((b) => b.namesakes.length);
  }

  // Info-Karte im Herkunfts-Modus: nur die Namensgeber der abgefragten Straße
  function renderFact(namesakes) {
    renderFactBlocks([{ namesakes }]);
  }

  // Hält einen Punkt im sichtbaren Bereich oberhalb der Card, ohne den Zoom zu ändern
  function ensureVisible(latlng) {
    const size = map.getSize();
    const bottom = els.card.offsetHeight + 50;
    const p = map.latLngToContainerPoint(latlng);
    if (p.x >= 20 && p.x <= size.x - 20 && p.y >= 60 && p.y <= size.y - bottom) return;
    map.fitBounds(L.latLngBounds([latlng, latlng]), {
      maxZoom: map.getZoom(), paddingTopLeft: [40, 60], paddingBottomRight: [40, bottom],
    });
  }

  // Herkunft der beteiligten Straßen als Zusatzzeile nach der Antwort (Finden, Benennen, Kreuzung).
  // `view` bringt die Karte danach wieder in Ordnung, denn die Card wird dadurch höher.
  function showOrigins(streets, view) {
    const draw = () => {
      const blocks = [...new Set(streets)]
        .filter((s) => origins[s.label])
        .map((s) => ({ title: s.label, namesakes: origins[s.label] }));
      if (!blocks.length) { els.fact.hidden = true; return; }
      renderFactBlocks(blocks, 2);
      if (view) view();
    };
    if (origins) { draw(); return; }
    if (view) view();
    loadOrigins().then((ok) => { // noch nicht geladen: nachreichen, falls die Frage noch aktuell ist
      if (ok && state.answered && state.current === streets[0]) draw();
    });
  }

  // Nach der Antwort wird die Card durch Rückmeldung und Info-Karte höher: Umschalter und unbeteiligte
  // Optionen ausblenden, damit die Karte sichtbar bleibt (beim nächsten Frage-Start erscheinen sie wieder).
  function compactAnswerCard(keepKeys, chosen) {
    els.kindToggle.hidden = true;
    els.inputToggle.hidden = true;
    els.shortToggle.closest('label').hidden = true;
    if (keepKeys) {
      els.choices.querySelectorAll('button').forEach((b) => { b.hidden = !keepKeys.has(b.dataset.key) && b !== chosen; });
    }
  }

  // Nach einer Antwort in Benennen oder Kreuzung (Auswahl oder getippt)
  function showAnswerOrigins() {
    const street = state.current;
    if (state.mode === 'cross') {
      showOrigins([street, ...state.node.others.slice(0, 2)], () => ensureVisible(state.node.latlng));
    } else {
      showOrigins([street], () => fitTo(street.bounds));
    }
  }

  function judgeOrigin(opt, btn) {
    if (state.answered) return;
    const street = state.current;
    const answers = state.originAnswers;
    const ok = answers.some((n) => n.q === opt.q);
    const keys = new Set(answers.map((n) => n.q));
    els.choices.querySelectorAll('button').forEach((b) => {
      b.disabled = true;
      if (keys.has(b.dataset.key)) b.classList.add('good');
    });
    if (!ok) btn.classList.add('bad');
    // Nach der Antwort nur die richtige (und die gewählte) Option stehen lassen: so bleibt mehr Karte sichtbar
    compactAnswerCard(keys, btn);

    quizLayer.clearLayers();
    drawStreet(street, ok ? GOOD : BAD);

    const names = answers.slice(0, 2).map((n) => shownName(n)).join(' und ');
    if (state.originKind === 'map') {
      setFeedback(ok ? `Richtig! Das ist ${withArticle(street)}.` : `Leider nein, das ist ${withArticle(street)}, benannt nach ${names}.`, ok ? 'good' : 'bad');
    } else {
      setFeedback(ok ? 'Richtig!' : `Leider nein, ${withArticle(street)} ist nach ${names} benannt.`, ok ? 'good' : 'bad');
    }
    renderFact(answers);
    record(street, ok);
    finishQuestion();
    fitTo(street.bounds); // die Card ist jetzt höher: Straße sicher im sichtbaren Bereich halten
  }

  // --- Modus: Fortschritt ---
  // Mittlere Leitner-Box über die Modi, in denen die Straße schon geübt wurde (null = noch nie geübt)
  function streetScore(street) {
    const boxes = LEARN_KEYS.map((k) => progress[k][street.label]).filter(Boolean).map((p) => p.box);
    return boxes.length ? boxes.reduce((a, b) => a + b, 0) / boxes.length : null;
  }

  function progressColor(street) {
    const avg = streetScore(street);
    if (avg === null) return '#8a8f98';
    if (avg < 1) return '#e4572e';
    if (avg < MASTERED_BOX) return '#f2a33a';
    return '#2e9e5b';
  }

  function showProgress() {
    quizLayer.clearLayers();
    progressLayer.clearLayers();
    const streets = pool();
    const detailed = streets.length <= PROGRESS_DETAIL_LIMIT;
    streets.forEach((s) => {
      if (detailed) {
        L.polyline(s.lines, { color: '#fff', weight: 8, opacity: 0.9, lineCap: 'round', interactive: false, renderer: progressRenderer }).addTo(progressLayer);
      }
      const line = L.polyline(s.lines, {
        color: progressColor(s), weight: detailed ? 4.5 : 3, opacity: 1, lineCap: 'round', renderer: progressRenderer,
        interactive: detailed,
      });
      if (detailed) line.bindTooltip(s.label, { sticky: true });
      line.addTo(progressLayer);
    });
    progressLayer.addTo(map);
    const secure = streets.filter((s) => (streetScore(s) ?? -1) >= MASTERED_BOX).length;
    els.progressTitle.textContent = `${secure} von ${streets.length} Straßen sicher`;
    els.progressModes.innerHTML = '';
    LEARN_MODES.forEach(([key, label]) => {
      const li = document.createElement('li');
      const b = document.createElement('b');
      b.textContent = `${masteredCount(key)}/${poolFor(key).length}`;
      li.append(label, b);
      els.progressModes.appendChild(li);
    });
    resetView();
  }

  // ---------- Modus und Gebiet wechseln ----------
  async function setMode(mode) {
    state.mode = mode;
    state.answered = false;
    els.tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    const isProgress = mode === 'progress';
    els.quiz.hidden = isProgress;
    els.progressView.hidden = !isProgress;

    // Kreuzungs- und Herkunftsdaten werden erst geladen, wenn sie gebraucht werden
    const needCross = (mode === 'cross' || isProgress) && !crossings;
    const needOrigins = (mode === 'origin' || isProgress) && !origins;
    if (needCross || needOrigins) {
      if (!isProgress) {
        quizLayer.clearLayers();
        els.eyebrow.textContent = '';
        els.prompt.textContent = mode === 'origin' ? 'Lade Namensherkunft …' : 'Lade Kreuzungen …';
        [els.choices, els.typeForm, els.inputToggle, els.kindToggle, els.feedback, els.fact, els.promptSub, els.next]
          .forEach((el) => { el.hidden = true; });
      }
      const [crossOk, originsOk] = await Promise.all([
        needCross ? loadCrossings() : true,
        needOrigins ? loadOrigins() : true,
      ]);
      if (state.mode !== mode) return; // inzwischen wurde ein anderer Modus gewählt
      if (!isProgress && !(crossOk && originsOk)) {
        els.prompt.textContent = 'Die Daten für diesen Modus konnten nicht geladen werden.';
        return;
      }
    }
    renderStats();
    if (isProgress) {
      showProgress();
    } else {
      map.removeLayer(progressLayer);
      nextQuestion();
      // Herkunftsdaten im Hintergrund holen: Finden, Benennen und Kreuzung zeigen sie nach der Antwort
      if (mode !== 'origin') loadOrigins();
    }
  }

  function applyScopeChange() {
    poolCache = null;
    state.recent = [];
    setMode(state.mode);
  }

  // ---------- Events ----------
  els.tabs.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  els.scope.addEventListener('change', () => {
    state.scope = els.scope.value;
    try { localStorage.setItem(SCOPE_KEY, state.scope); } catch (e) { /* ignorieren */ }
    applyScopeChange();
  });

  els.next.addEventListener('click', nextQuestion);

  els.inputToggle.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      state.nameInput = b.dataset.input;
      els.inputToggle.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (!state.answered && state.current) {
        quizLayer.clearLayers();
        if (state.mode === 'name') startName(state.current);
        else if (state.mode === 'cross') startCross(state.current, true);
      }
    });
  });

  els.kindToggle.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      const field = state.mode === 'origin' ? 'originKind' : 'crossKind';
      if (state[field] === b.dataset.kind) return;
      state[field] = b.dataset.kind;
      if (state.mode === 'cross' || state.mode === 'origin') {
        nextQuestion();
        renderStats();
      }
    });
  });

  els.shortToggle.addEventListener('change', () => {
    state.includeShort = els.shortToggle.checked;
    buildScopeSelect();
    applyScopeChange();
  });

  els.reset.addEventListener('click', () => {
    if (!window.confirm('Gesamten Lernfortschritt wirklich zurücksetzen?')) return;
    progress = emptyProgress();
    state.session = { right: 0, total: 0, streak: 0 };
    saveProgress();
    renderStats();
    showProgress();
  });

  // Nur zum Testen: mit ?debug in der URL sind Karte und Zustand von außen erreichbar
  if (new URLSearchParams(location.search).has('debug')) window.__wts = { map, state, STREETS, withArticle, crossNodes, loadCrossings, loadOrigins, getOrigins: () => origins };

  buildScopeSelect();
  map.fitBounds(scopeBounds());
  setMode('find');
})();

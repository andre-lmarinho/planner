/* =========================================================================
   layout — lenses over the same graph
   ========================================================================= */
const NW = 176, NH = 56, RW = 170, RH = 42, GX = 22;
const BANDS = [
  {id:'req', label:'Business requirements'},
  {id:'app', label:'Applications'},
  {id:'runtime', label:'The glue · cross-cutting strategies', glue:true},
  {id:'data', label:'Data, identity & access'},
  {id:'integ', label:'Integrations'},
  {id:'found', label:'Foundation'},
];
const PER_ROW = 4;
function archLayout(nodes){
  const pos = new Map(), rows = {}, side = [];
  BANDS.forEach(b => rows[b.id] = []);
  for (const n of nodes){
    const band = n.kind === 'req' ? 'req' : n.kind === 'gap' ? n.band : n.cat;
    if (band === 'qual' || band === 'deliv') side.push(n); else rows[band].push(n);
  }
  const rowW = r => r.reduce((s, n) => s + n.w, 0) + Math.max(0, r.length-1)*GX;
  const chunks = {}; let maxW = 560;
  for (const b in rows){ chunks[b] = []; for (let i = 0; i < rows[b].length; i += PER_ROW) chunks[b].push(rows[b].slice(i, i+PER_ROW)); chunks[b].forEach(r => maxW = Math.max(maxW, rowW(r))); }
  let y = 0; const bands = [];
  for (const b of BANDS){
    if (!chunks[b.id].length && b.id !== 'app') continue;
    const ch = chunks[b.id].length ? chunks[b.id] : [[]];
    const h = b.id === 'req' ? RH : NH, lineH = h + 12;
    const band = {...b, y: y - h/2 - 16, top: y - h/2 - 32};
    ch.forEach((r, li) => { let x = -rowW(r)/2; for (const n of r){ pos.set(n.id, {x: x + n.w/2, y: y + li*lineH}); x += n.w + GX; } });
    const bottom = y + (ch.length-1)*lineH + h/2;
    band.sep = bottom + 24; band.bottom = bottom + 14;
    bands.push(band);
    y = bottom + 24 + 46 + NH/2;
  }
  const sx = maxW/2 + 70;
  const appBand = bands.find(b => b.id === 'app');
  const sideTop = (appBand ? appBand.y + 16 : 0) + NH/2;
  const perCol = Math.max(5, Math.ceil(side.length / 2));
  side.forEach((n, i) => pos.set(n.id, {x: sx + NW/2 + Math.floor(i / perCol) * (NW + 14), y: sideTop + (i % perCol)*(NH+12)}));
  return {pos, guides:{bands, left:-maxW/2, right:maxW/2, side:sx, sideTop: sideTop - NH/2 - 16, sideBottom: sideTop + Math.min(side.length, perCol)*(NH+12), sideCount: side.length}};
}

/** Plan: stages flow top to bottom; PRs of the same stage sit side by side (up to 4 per row). */
function planLayout(nodes, plan){
  const pos = new Map(), boxes = [];
  const levels = []; plan.prs.forEach(p => (levels[p.level] = levels[p.level] || []).push(p));
  const PAD = 14, HEAD = 48, GAP = 10, BGX = 26, ROWGAP = 60, MAXB = 4;
  let y = 0; const rowsOut = [];
  levels.forEach((lv, li) => {
    for (let k = 0; k < lv.length; k += MAXB){
      const dims = lv.slice(k, k+MAXB).map(p => { const n = p.units.length; const cc = n >= 7 ? 3 : n >= 3 ? 2 : 1; const rr = Math.ceil(n/cc);
        return {p, cc, rr, w: cc*NW + (cc-1)*12 + PAD*2, h: HEAD + rr*NH + (rr-1)*GAP + PAD}; });
      const rowH = Math.max(...dims.map(d => d.h));
      const totalW = dims.reduce((s, d) => s + d.w, 0) + (dims.length-1)*BGX;
      let x = -totalW/2;
      for (const d of dims){
        boxes.push({id:d.p.id, p:d.p, x, y, w:d.w, h:d.h});
        d.p.units.forEach((u, i) => { const ri = Math.floor(i / d.cc), ci = i % d.cc; pos.set(u.id, {x: x + PAD + ci*(NW+12) + NW/2, y: y + HEAD + ri*(NH+GAP) + NH/2}); });
        x += d.w + BGX;
      }
      rowsOut.push({y, h:rowH, left:-totalW/2, label: k ? '' : plan.prs.length === 1 ? 'Single PR' : `Stage ${li+1}`});
      y += rowH + (k + MAXB < lv.length ? 28 : ROWGAP);
    }
  });
  const minLeft = Math.min(...rowsOut.map(r => r.left));
  const gapNodes = nodes.filter(n => n.kind === 'gap');
  if (gapNodes.length){
    const per = 4, first = Math.min(per, gapNodes.length);
    gapNodes.forEach((n, i) => { const r = Math.floor(i/per), cnt = Math.min(per, gapNodes.length - r*per), tw = cnt*NW + (cnt-1)*12;
      pos.set(n.id, {x: -tw/2 + (i%per)*(NW+12) + NW/2, y: y + 22 + NH/2 + r*(NH+12)}); });
    rowsOut.push({y: y - 4, left: -(first*NW + (first-1)*12)/2, label:'Outside the plan · pending decisions', gap:true, labelOnly:true});
  }
  return {pos, boxes, rows: rowsOut, minLeft};
}

/** Flow: stations stacked; the flow goes down the spine on the left (and the response comes back up). */
const FW = 640, FHEAD = 184;
function flowLayout(flow){
  let y = 0; const st = [];
  for (const s of flow.stations){
    let cx = FHEAD, cy = 14; const chips = [];
    for (const ch of s.checks){
      const w = Math.min(FW - FHEAD - 14, Math.round(ch.label.length * 6.1 + 36));
      if (cx + w > FW - 12 && cx > FHEAD){ cx = FHEAD; cy += 34; }
      chips.push({...ch, x:cx, y:cy, w}); cx += w + 8;
    }
    const h = Math.max(66, cy + 26 + 14);
    st.push({...s, y, h, chips});
    y += h + (s.async ? 18 : 24);
  }
  return {st, height:y};
}

export { NW, NH, RW, RH, GX, BANDS, PER_ROW, archLayout, planLayout, FW, FHEAD, flowLayout };

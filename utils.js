export function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

const TECH_COLORS = ['#2d6a4f', '#1d3557', '#6a1a2e', '#4a3a00', '#1a3a4a', '#3a1a4a'];
const _map = {};
let _idx = 0;

export function techColor(tech) {
  if (!tech || tech.trim().toLowerCase() === 'n/a') return '#555';
  const t = tech.trim();
  if (!_map[t]) _map[t] = TECH_COLORS[_idx++ % TECH_COLORS.length];
  return _map[t];
}

// Canonical stage order across all views
const STAGE_ORDER = ['Room 1', 'Room 2', 'A', 'B', 'C', 'D', 'E', 'F'];

// Normalize area string for comparison: "Rm 1", "RM1", "room1" → "Room 1"
function normalizeArea(area) {
  if (!area) return '';
  const s = area.trim();
  const rm = s.match(/^(?:room|rm)\s*(\d+)$/i);
  if (rm) return `Room ${rm[1]}`;
  return s.toUpperCase();
}

export function stageRank(area) {
  if (!area || area.trim().toLowerCase() === 'n/a') return 999;
  const norm = normalizeArea(area);
  const idx = STAGE_ORDER.findIndex(s => normalizeArea(s) === norm);
  return idx >= 0 ? idx : 500;
}

export function sortByStage(jobs) {
  return [...jobs].sort((a, b) => stageRank(a.area) - stageRank(b.area));
}

export { STAGE_ORDER };

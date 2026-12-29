import { roundQty } from './calculations.js';

export interface RoomGeometry {
  id: string;
  name: string;
  floorLabel: string;
  widthM: number;
  lengthM: number;
  ceilingHeightM: number;
  doorCount: number;
  windowCount: number;
  glassPartitionM: number;
  joineryRunM: number;
  floorSwatchHex: string;
  wallSwatchHex: string;
  floorMaterialLabel: string;
  wallMaterialLabel: string;
  floorTexturePattern?: string;
  wallTexturePattern?: string;
}

export interface HabitabilityIssue {
  roomName: string;
  severity: 'warn' | 'info';
  code: string;
  message: string;
}

export interface RoomTakeoff {
  id: string;
  name: string;
  floorAreaSqm: number;
  perimeterLm: number;
  grossWallAreaSqm: number;
  netPaintAreaSqm: number;
  ceilingAreaSqm: number;
  skirtingLm: number;
  ergonomicsAlerts: string[];
}

export function computeRoomTakeoff(room: RoomGeometry): RoomTakeoff {
  const w = Math.max(1, room.widthM);
  const l = Math.max(1, room.lengthM);
  const h = Math.max(2, room.ceilingHeightM);

  const floorAreaSqm = roundQty(w * l);
  const perimeterLm = roundQty(2 * (w + l));
  const grossWallAreaSqm = roundQty(perimeterLm * h);
  const openingsArea = room.doorCount * 2.0 + room.windowCount * 2.4 + room.glassPartitionM * h;
  const netPaintAreaSqm = roundQty(Math.max(0, grossWallAreaSqm - openingsArea));
  const ceilingAreaSqm = floorAreaSqm;
  const skirtingLm = roundQty(Math.max(0, perimeterLm - room.doorCount * 0.9 - room.glassPartitionM));

  const alerts: string[] = [];
  if (Math.min(w, l) < 2.2) {
    alerts.push('Narrow clear span (< 2.2m): verify wheelchair / ergonomic circulation clearance.');
  }
  if (h < 2.6) {
    alerts.push('Low ceiling height (< 2.6m): verify AC duct & sprinkler drop clearance.');
  }
  if (room.joineryRunM > l * 1.1) {
    alerts.push('Joinery run exceeds primary wall length — verify corner L-return layout.');
  }

  return {
    id: room.id,
    name: room.name,
    floorAreaSqm,
    perimeterLm,
    grossWallAreaSqm,
    netPaintAreaSqm,
    ceilingAreaSqm,
    skirtingLm,
    ergonomicsAlerts: alerts,
  };
}

function esc(v: string | number): string {
  return String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export interface DrawingMeta {
  companyName: string;
  projectCode: string;
  projectTitle: string;
  drawingNo: string;
  sheetTitle: string;
  scaleLabel: string;
  revision: string;
  stageStamp: 'PRELIMINARY — FOR PROPOSAL' | 'FOR AUTHORITY' | 'IFC' | 'AS-BUILT';
  dateLabel: string;
}

function renderTitleBlock(meta: DrawingMeta, w: number, h: number): string {
  const bx = w - 290;
  const by = h - 78;
  return `
  <rect x="${bx}" y="${by}" width="274" height="62" fill="#FFFFFF" stroke="#162026" stroke-width="1.2"/>
  <line x1="${bx}" y1="${by + 20}" x2="${bx + 274}" y2="${by + 20}" stroke="#162026" stroke-width="0.8"/>
  <line x1="${bx + 170}" y1="${by + 20}" x2="${bx + 170}" y2="${by + 62}" stroke="#162026" stroke-width="0.8"/>
  <text x="${bx + 8}" y="${by + 14}" font-size="9.5" font-weight="700" fill="#0F5C5E">${esc(meta.companyName)} — ${esc(meta.projectCode)}</text>
  <text x="${bx + 8}" y="${by + 34}" font-size="9" font-weight="600" fill="#162026">${esc(meta.sheetTitle)}</text>
  <text x="${bx + 8}" y="${by + 46}" font-size="7.5" fill="#4C5D66">${esc(meta.projectTitle.slice(0, 34))}</text>
  <text x="${bx + 8}" y="${by + 57}" font-size="7" font-weight="700" fill="#8A5E1E">${esc(meta.stageStamp)}</text>
  <text x="${bx + 178}" y="${by + 34}" font-size="7.5" fill="#4C5D66">DWG: ${esc(meta.drawingNo)}</text>
  <text x="${bx + 178}" y="${by + 46}" font-size="7.5" fill="#4C5D66">Scale: ${esc(meta.scaleLabel)} | Rev ${esc(meta.revision)}</text>
  <text x="${bx + 178}" y="${by + 57}" font-size="7.5" fill="#4C5D66">Date: ${esc(meta.dateLabel)}</text>`;
}

/**
 * Deterministic scaled 2D floor plan SVG computed strictly from room geometry.
 */
export function buildFloorPlanSvg(rooms: RoomGeometry[], meta: DrawingMeta): string {
  const W = 960;
  const H = 560;
  const marginX = 48;
  const marginY = 54;
  const usableW = W - marginX * 2 - 40;
  const totalWidthM = Math.max(4, rooms.reduce((s, r) => s + Math.max(1, r.widthM), 0));
  const maxLenM = Math.max(4, ...rooms.map((r) => Math.max(1, r.lengthM)));
  const gapPx = 14;
  const availWForRooms = usableW - gapPx * Math.max(0, rooms.length - 1);
  const scale = Math.min(availWForRooms / totalWidthM, (H - marginY - 120) / maxLenM);

  let cursorX = marginX;
  const shapes: string[] = [];

  for (const room of rooms) {
    const rw = Math.max(1, room.widthM) * scale;
    const rh = Math.max(1, room.lengthM) * scale;
    const x = cursorX;
    const y = marginY + 18;
    const wall = 6;
    const area = roundQty(room.widthM * room.lengthM);

    shapes.push(`
      <g>
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}"
              fill="${esc(room.floorSwatchHex || '#EEF1F0')}" stroke="#162026" stroke-width="${wall}" />
        ${room.glassPartitionM > 0 ? `<line x1="${(x + rw).toFixed(1)}" y1="${(y + 12).toFixed(1)}" x2="${(x + rw).toFixed(1)}" y2="${(y + Math.min(rh - 12, room.glassPartitionM * scale)).toFixed(1)}" stroke="#0F5C5E" stroke-width="4" stroke-dasharray="6,3"/>` : ''}
        ${room.doorCount > 0 ? `<path d="M ${(x + 14).toFixed(1)} ${(y + rh).toFixed(1)} A 26 26 0 0 1 ${(x + 40).toFixed(1)} ${(y + rh - 26).toFixed(1)}" fill="none" stroke="#4C5D66" stroke-width="1"/><line x1="${(x + 14).toFixed(1)}" y1="${(y + rh).toFixed(1)}" x2="${(x + 14).toFixed(1)}" y2="${(y + rh - 26).toFixed(1)}" stroke="#162026" stroke-width="1.5"/>` : ''}
        ${room.joineryRunM > 0 ? `<rect x="${(x + 8).toFixed(1)}" y="${(y + 8).toFixed(1)}" width="${Math.min(rw - 16, Math.max(24, room.joineryRunM * scale)).toFixed(1)}" height="18" fill="#B59B78" fill-opacity="0.7" stroke="#5A462C" stroke-width="1"/>` : ''}
        <line x1="${x.toFixed(1)}" y1="${(y - 12).toFixed(1)}" x2="${(x + rw).toFixed(1)}" y2="${(y - 12).toFixed(1)}" stroke="#0F5C5E" stroke-width="1"/>
        <text x="${(x + rw / 2).toFixed(1)}" y="${(y - 16).toFixed(1)}" text-anchor="middle" font-size="9" fill="#0F5C5E" font-weight="600">${Math.round(room.widthM * 1000)} mm</text>
        <text x="${(x + rw / 2).toFixed(1)}" y="${(y + rh / 2 - 6).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#162026">${esc(room.name)}</text>
        <text x="${(x + rw / 2).toFixed(1)}" y="${(y + rh / 2 + 8).toFixed(1)}" text-anchor="middle" font-size="9" fill="#4C5D66">${area} sqm · H ${room.ceilingHeightM.toFixed(1)}m</text>
        <text x="${(x + rw / 2).toFixed(1)}" y="${(y + rh + 14).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="600" fill="#4C5D66">${Math.round(room.lengthM * 1000)} mm depth</text>
        <text x="${(x + rw / 2).toFixed(1)}" y="${(y + rh + 25).toFixed(1)}" text-anchor="middle" font-size="7.3" fill="#62737D">${esc(room.floorMaterialLabel)}</text>
      </g>
    `);
    cursorX += rw + gapPx;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="background:#FAFBFB;border:1px solid #D4DCE0;border-radius:6px;font-family:'IBM Plex Sans',Arial,sans-serif">
    <defs>
      <pattern id="draftGrid" width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#E7ECEE" stroke-width="0.6"/>
      </pattern>
    </defs>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#draftGrid)"/>
    <rect x="16" y="16" width="${W - 32}" height="${H - 32}" fill="none" stroke="#162026" stroke-width="1"/>
    <text x="30" y="36" font-size="11" font-weight="700" fill="#162026">SCALED 2D FLOOR PLAN (DETERMINISTIC SURVEY GEOMETRY)</text>
    ${shapes.join('')}
    <text x="30" y="${H - 32}" font-size="8" fill="#4C5D66">Legend: Solid black = structural/drywall  |  Dashed teal = glazed partition  |  Brown hatch = bespoke joinery run  |  Arc = door swing</text>
    ${renderTitleBlock(meta, W, H)}
  </svg>`;
}

/**
 * Reflected Ceiling Plan (RCP) showing recessed cove line, LED layout, AC diffusers, and DCD fire sensors.
 */
export function buildRcpSvg(rooms: RoomGeometry[], meta: DrawingMeta): string {
  const W = 960;
  const H = 560;
  const marginX = 48;
  const marginY = 54;
  const totalWidthM = Math.max(4, rooms.reduce((s, r) => s + Math.max(1, r.widthM), 0));
  const maxLenM = Math.max(4, ...rooms.map((r) => Math.max(1, r.lengthM)));
  const gapPx = 14;
  const scale = Math.min((W - marginX * 2 - 40 - gapPx * Math.max(0, rooms.length - 1)) / totalWidthM, (H - marginY - 120) / maxLenM);

  let cx = marginX;
  const blocks: string[] = [];

  for (const room of rooms) {
    const rw = Math.max(1, room.widthM) * scale;
    const rh = Math.max(1, room.lengthM) * scale;
    const y = marginY + 18;
    const cove = Math.min(18, rw * 0.12, rh * 0.12);
    const cols = Math.max(1, Math.round(room.widthM / 2.6));
    const rows = Math.max(1, Math.round(room.lengthM / 2.8));
    const fixtures: string[] = [];

    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const fx = cx + ((i + 0.5) / cols) * rw;
        const fy = y + ((j + 0.5) / rows) * rh;
        fixtures.push(`<circle cx="${fx.toFixed(1)}" cy="${fy.toFixed(1)}" r="5" fill="#F2C94C" stroke="#8A5E1E" stroke-width="1"/>`);
      }
    }
    const sx = cx + rw * 0.5;
    const sy = y + rh * 0.5;
    blocks.push(`
      <g>
        <rect x="${cx.toFixed(1)}" y="${y.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="#F6F8F8" stroke="#162026" stroke-width="2"/>
        <rect x="${(cx + cove).toFixed(1)}" y="${(y + cove).toFixed(1)}" width="${Math.max(10, rw - cove * 2).toFixed(1)}" height="${Math.max(10, rh - cove * 2).toFixed(1)}" fill="none" stroke="#0F5C5E" stroke-width="1" stroke-dasharray="4,3"/>
        ${fixtures.join('')}
        <rect x="${(sx - 18).toFixed(1)}" y="${(y + 12).toFixed(1)}" width="36" height="8" fill="#B8D4E3" stroke="#1D4E68" stroke-width="0.8"/>
        <circle cx="${(sx + rw * 0.25).toFixed(1)}" cy="${(sy + rh * 0.22).toFixed(1)}" r="6" fill="#FFFFFF" stroke="#A62E2E" stroke-width="1.2"/>
        <text x="${(sx + rw * 0.25).toFixed(1)}" y="${(sy + rh * 0.22 + 3).toFixed(1)}" text-anchor="middle" font-size="7" font-weight="700" fill="#A62E2E">S</text>
        <text x="${sx.toFixed(1)}" y="${(y + rh + 15).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#162026">${esc(room.name)}</text>
        <text x="${sx.toFixed(1)}" y="${(y + rh + 26).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#4C5D66">CH ${(room.ceilingHeightM - 0.35).toFixed(2)}m</text>
      </g>
    `);
    cx += rw + gapPx;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="background:#FAFBFB;border:1px solid #D4DCE0;border-radius:6px;font-family:'IBM Plex Sans',Arial,sans-serif">
    <rect x="16" y="16" width="${W - 32}" height="${H - 32}" fill="none" stroke="#162026" stroke-width="1"/>
    <text x="30" y="36" font-size="11" font-weight="700" fill="#162026">REFLECTED CEILING PLAN (RCP) — LIGHTING, HVAC & DCD COORDINATION</text>
    ${blocks.join('')}
    <text x="30" y="${H - 32}" font-size="8" fill="#4C5D66">Legend: Dashed teal = recessed LED cove  |  Yellow circle = downlight  |  Blue bar = AC linear diffuser  |  Red S = DCD smoke/sprinkler zone</text>
    ${renderTitleBlock(meta, W, H)}
  </svg>`;
}

/**
 * Architectural Sectional Drawing (vertical wall-to-slab assembly buildup) for a representative zone.
 */
export function buildSectionDrawingSvg(room: RoomGeometry, meta: DrawingMeta): string {
  const W = 960;
  const H = 560;
  const floorY = 390;
  const soffitY = 120;
  const drawH = floorY - soffitY;
  const totalMm = Math.round(room.ceilingHeightM * 1000);
  const pxPerMm = drawH / Math.max(2400, totalMm);
  const dropY = soffitY + 350 * pxPerMm;
  const counterTopY = floorY - 900 * pxPerMm;
  const wallX = 180;
  const roomW = 460;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="background:#FAFBFB;border:1px solid #D4DCE0;border-radius:6px;font-family:'IBM Plex Sans',Arial,sans-serif">
    <rect x="16" y="16" width="${W - 32}" height="${H - 32}" fill="none" stroke="#162026" stroke-width="1"/>
    <text x="30" y="36" font-size="11" font-weight="700" fill="#162026">SECTION A–A — ${esc(room.name.toUpperCase())} ASSEMBLY & JOINERY BUILDUP</text>

    <!-- Structural ceiling slab -->
    <rect x="${wallX - 24}" y="${soffitY - 26}" width="${roomW + 48}" height="26" fill="#C9D1D4" stroke="#162026" stroke-width="1.2"/>
    <text x="${wallX + 10}" y="${soffitY - 9}" font-size="8.5" font-weight="600" fill="#162026">RC SOFFIT SLAB (MEP PLENUM ABOVE)</text>

    <!-- Suspended gypsum ceiling -->
    <rect x="${wallX}" y="${dropY}" width="${roomW - 56}" height="10" fill="#FFFFFF" stroke="#0F5C5E" stroke-width="1.5"/>
    <rect x="${wallX + roomW - 56}" y="${soffitY + 120 * pxPerMm}" width="56" height="${(dropY - (soffitY + 120 * pxPerMm)).toFixed(1)}" fill="#FFFFFF" stroke="#0F5C5E" stroke-width="1" stroke-dasharray="4,2"/>
    <line x1="${wallX + roomW - 44}" y1="${dropY - 2}" x2="${wallX + roomW - 8}" y2="${dropY - 2}" stroke="#F2C94C" stroke-width="3"/>

    <!-- Structural floor slab & tile buildup -->
    <rect x="${wallX - 24}" y="${floorY + 18}" width="${roomW + 48}" height="32" fill="#C9D1D4" stroke="#162026" stroke-width="1.2"/>
    <rect x="${wallX}" y="${floorY}" width="${roomW}" height="18" fill="${esc(room.floorSwatchHex || '#D8CFC2')}" stroke="#162026" stroke-width="1"/>

    <!-- Back wall & glass partition -->
    <rect x="${wallX - 14}" y="${soffitY}" width="14" height="${drawH}" fill="#DFE5E7" stroke="#162026" stroke-width="1.2"/>
    <rect x="${wallX}" y="${dropY + 10}" width="${roomW}" height="${(floorY - dropY - 10).toFixed(1)}" fill="${esc(room.wallSwatchHex || '#EEF0ED')}" opacity="0.5"/>
    <rect x="${wallX + roomW}" y="${dropY + 10}" width="10" height="${(floorY - dropY - 10).toFixed(1)}" fill="#B7DEE0" stroke="#0F5C5E" stroke-width="1.5"/>

    <!-- Bespoke joinery counter -->
    <rect x="${wallX + 40}" y="${counterTopY}" width="160" height="${(floorY - counterTopY).toFixed(1)}" fill="#C4A882" stroke="#5A462C" stroke-width="1.2"/>
    <rect x="${wallX + 36}" y="${counterTopY - 8}" width="168" height="8" fill="#E8E4DE" stroke="#162026" stroke-width="1"/>

    <!-- Dimension lines (left, architectural vertical ticks) -->
    <line x1="100" y1="${soffitY}" x2="100" y2="${floorY}" stroke="#0F5C5E" stroke-width="1"/>
    <line x1="94" y1="${soffitY}" x2="106" y2="${soffitY}" stroke="#0F5C5E" stroke-width="1"/>
    <line x1="94" y1="${floorY}" x2="106" y2="${floorY}" stroke="#0F5C5E" stroke-width="1"/>
    <text x="90" y="${((soffitY + floorY) / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 90 ${((soffitY + floorY) / 2).toFixed(1)})" font-size="8.5" font-weight="600" fill="#0F5C5E">SSL–FFL ${totalMm} mm</text>
    <line x1="138" y1="${dropY}" x2="138" y2="${floorY}" stroke="#4C5D66" stroke-width="1"/>
    <line x1="132" y1="${dropY}" x2="144" y2="${dropY}" stroke="#4C5D66" stroke-width="1"/>
    <line x1="132" y1="${floorY}" x2="144" y2="${floorY}" stroke="#4C5D66" stroke-width="1"/>
    <text x="128" y="${((dropY + floorY) / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 128 ${((dropY + floorY) / 2).toFixed(1)})" font-size="8" fill="#4C5D66">CH ${Math.max(2100, totalMm - 350)} mm</text>

    <!-- Callouts (right) -->
    <g font-size="8.5" fill="#162026">
      <line x1="${wallX + roomW - 20}" y1="${dropY + 4}" x2="680" y2="165" stroke="#4C5D66" stroke-width="0.8"/>
      <text x="686" y="168" font-weight="600">12.5mm gypsum ceiling + LED cove</text>

      <line x1="${wallX + roomW + 6}" y1="${dropY + 80}" x2="680" y2="235" stroke="#4C5D66" stroke-width="0.8"/>
      <text x="686" y="238" font-weight="600">12mm tempered acoustic glazing</text>
      <text x="686" y="250" fill="#4C5D66">Slim aluminium channel, silicone sealed</text>

      <line x1="${wallX + 204}" y1="${counterTopY}" x2="680" y2="310" stroke="#4C5D66" stroke-width="0.8"/>
      <text x="686" y="313" font-weight="600">${room.joineryRunM > 0 ? 'Joinery counter (900mm H)' : 'Typical joinery detail (900mm H)'}</text>
      <text x="686" y="325" fill="#4C5D66">${room.joineryRunM > 0 ? 'Engineered quartz top + MR-MDF carcass' : 'Shown as reference datum when applicable'}</text>

      <line x1="${wallX + 280}" y1="${floorY + 8}" x2="680" y2="380" stroke="#4C5D66" stroke-width="0.8"/>
      <text x="686" y="383" font-weight="600">${esc(room.floorMaterialLabel.slice(0, 32))}</text>
      <text x="686" y="395" fill="#4C5D66">25mm screed + adhesive + FFL datum</text>
    </g>

    <text x="30" y="${H - 32}" font-size="8" fill="#4C5D66">Wall finish: ${esc(room.wallMaterialLabel)}  |  Not a stamped structural/IFC drawing until verified by licensed engineer.</text>
    ${renderTitleBlock(meta, W, H)}
  </svg>`;
}

/**
 * Interior wall elevation derived strictly from plan geometry so plan and elevation never disagree.
 * Pattern adapted from MIT-licensed Rumeasiyan/roomsmith elevation principles.
 */
export function buildWallElevationSvg(
  room: RoomGeometry,
  wallSide: 'north' | 'east' | 'south' | 'west',
  meta: DrawingMeta,
): string {
  const W = 960;
  const H = 560;
  const isEW = wallSide === 'east' || wallSide === 'west';
  const wallLenM = Math.max(1, isEW ? room.lengthM : room.widthM);
  const ceilM = Math.max(2.2, room.ceilingHeightM);
  const clearChM = Math.max(2.0, ceilM - 0.35);

  const padL = 110;
  const padT = 86;
  const usableW = 680;
  const usableH = 310;
  const scale = Math.min(usableW / wallLenM, usableH / ceilM);
  const rw = wallLenM * scale;
  const rh = ceilM * scale;
  const chOffset = (ceilM - clearChM) * scale;
  const x0 = padL + (usableW - rw) / 2;
  const yTop = padT + (usableH - rh) / 2;
  const yFloor = yTop + rh;

  const features: string[] = [];

  if (wallSide === 'north' && room.joineryRunM > 0) {
    const jw = Math.min(rw - 24, room.joineryRunM * scale);
    const jh = Math.min(rh * 0.45, 0.9 * scale);
    const jx = x0 + (rw - jw) / 2;
    features.push(`
      <rect x="${jx.toFixed(1)}" y="${(yFloor - jh).toFixed(1)}" width="${jw.toFixed(1)}" height="${jh.toFixed(1)}" fill="#C4A882" stroke="#5A462C" stroke-width="1.3"/>
      <rect x="${(jx - 3).toFixed(1)}" y="${(yFloor - jh - 6).toFixed(1)}" width="${(jw + 6).toFixed(1)}" height="6" fill="#E8E4DE" stroke="#162026" stroke-width="0.9"/>
      <text x="${(jx + jw / 2).toFixed(1)}" y="${(yFloor - jh / 2 + 3).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#2F2414">Joinery run · ${Math.round(room.joineryRunM * 1000)} mm</text>
    `);
  }

  if (wallSide === 'east' && room.glassPartitionM > 0) {
    const gw = Math.min(rw - 12, room.glassPartitionM * scale);
    const gh = Math.max(40, rh - chOffset - 8);
    features.push(`
      <rect x="${(x0 + 6).toFixed(1)}" y="${(yTop + chOffset).toFixed(1)}" width="${gw.toFixed(1)}" height="${gh.toFixed(1)}" fill="#B7DEE0" fill-opacity="0.6" stroke="#0F5C5E" stroke-width="1.5"/>
      <text x="${(x0 + 6 + gw / 2).toFixed(1)}" y="${(yTop + chOffset + gh / 2).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#0F5C5E">12mm acoustic glazing</text>
    `);
  }

  if (wallSide === 'south' && room.doorCount > 0) {
    const dw = Math.min(rw * 0.4, 0.95 * scale);
    const dh = Math.min(rh - chOffset - 6, 2.1 * scale);
    const dx = x0 + 24;
    features.push(`
      <rect x="${dx.toFixed(1)}" y="${(yFloor - dh).toFixed(1)}" width="${dw.toFixed(1)}" height="${dh.toFixed(1)}" fill="#F6F2EB" stroke="#162026" stroke-width="1.5"/>
      <circle cx="${(dx + dw - 10).toFixed(1)}" cy="${(yFloor - dh * 0.48).toFixed(1)}" r="2.5" fill="#8A5E1E"/>
      <text x="${(dx + dw / 2).toFixed(1)}" y="${(yFloor - dh - 6).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#4C5D66">D1 · 950×2100</text>
    `);
  }

  if (wallSide === 'west' && room.windowCount > 0) {
    const ww = Math.min(rw * 0.55, 1.8 * scale);
    const wh = Math.min(rh * 0.45, 1.3 * scale);
    const sillY = yFloor - Math.min(rh * 0.28, 0.9 * scale);
    const wx = x0 + (rw - ww) / 2;
    features.push(`
      <rect x="${wx.toFixed(1)}" y="${(sillY - wh).toFixed(1)}" width="${ww.toFixed(1)}" height="${wh.toFixed(1)}" fill="#DCEEF5" stroke="#1D4E68" stroke-width="1.4"/>
      <line x1="${(wx + ww / 2).toFixed(1)}" y1="${(sillY - wh).toFixed(1)}" x2="${(wx + ww / 2).toFixed(1)}" y2="${sillY.toFixed(1)}" stroke="#1D4E68" stroke-width="0.9"/>
      <text x="${(wx + ww / 2).toFixed(1)}" y="${(sillY + 13).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#1D4E68">W1 · sill 900 mm</text>
    `);
  }

  const label = wallSide.charAt(0).toLocaleUpperCase('en-AE') + wallSide.slice(1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="background:#FAFBFB;border:1px solid #D4DCE0;border-radius:6px;font-family:'IBM Plex Sans',Arial,sans-serif">
    <rect x="16" y="16" width="${W - 32}" height="${H - 32}" fill="none" stroke="#162026" stroke-width="1"/>
    <text x="30" y="36" font-size="11" font-weight="700" fill="#162026">${esc(label)} Wall Elevation — ${esc(room.name)}</text>
    <rect x="${x0.toFixed(1)}" y="${yTop.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${esc(room.wallSwatchHex || '#EEF0ED')}" stroke="#162026" stroke-width="2"/>
    <line x1="${(x0 - 20).toFixed(1)}" y1="${yFloor.toFixed(1)}" x2="${(x0 + rw + 20).toFixed(1)}" y2="${yFloor.toFixed(1)}" stroke="#162026" stroke-width="2.5"/>
    <line x1="${(x0 - 12).toFixed(1)}" y1="${(yTop + chOffset).toFixed(1)}" x2="${(x0 + rw + 12).toFixed(1)}" y2="${(yTop + chOffset).toFixed(1)}" stroke="#0F5C5E" stroke-width="1" stroke-dasharray="5,3"/>
    <rect x="${x0.toFixed(1)}" y="${(yFloor - 8).toFixed(1)}" width="${rw.toFixed(1)}" height="8" fill="${esc(room.floorSwatchHex || '#D8CFC2')}" fill-opacity="0.7" stroke="#4C5D66" stroke-width="0.6"/>
    ${features.length > 0 ? features.join('') : `<text x="${(x0 + rw / 2).toFixed(1)}" y="${(yTop + rh / 2).toFixed(1)}" text-anchor="middle" font-size="9" fill="#62737D">Solid wall finish — ${esc(room.wallMaterialLabel)}</text>`}
    <line x1="${x0.toFixed(1)}" y1="${(yFloor + 28).toFixed(1)}" x2="${(x0 + rw).toFixed(1)}" y2="${(yFloor + 28).toFixed(1)}" stroke="#0F5C5E" stroke-width="1"/>
    <text x="${(x0 + rw / 2).toFixed(1)}" y="${(yFloor + 42).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#0F5C5E">${Math.round(wallLenM * 1000)} mm wall length</text>
    <line x1="${(x0 - 38).toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${(x0 - 38).toFixed(1)}" y2="${yFloor.toFixed(1)}" stroke="#4C5D66" stroke-width="1"/>
    <text x="${(x0 - 48).toFixed(1)}" y="${((yTop + yFloor) / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 ${(x0 - 48).toFixed(1)} ${((yTop + yFloor) / 2).toFixed(1)})" font-size="8" fill="#4C5D66">SSL–FFL ${Math.round(ceilM * 1000)} mm</text>
    <text x="${(x0 + rw + 16).toFixed(1)}" y="${(yTop + chOffset + 3).toFixed(1)}" font-size="7.5" fill="#0F5C5E">CH ${Math.round(clearChM * 1000)}</text>
    <text x="30" y="${H - 32}" font-size="8" fill="#4C5D66">Derived deterministically from survey plan · Skirting 100mm H · Wall: ${esc(room.wallMaterialLabel)}</text>
    ${renderTitleBlock(meta, W, H)}
  </svg>`;
}

/**
 * Generates a geometry-locked AI image render prompt (inspired by MIT Rumeasiyan/roomsmith)
 * so external render models style lighting and material mood without inventing openings.
 */
export function buildRenderConstraintPrompt(room: RoomGeometry, projectTitle: string): string {
  const area = roundQty(room.widthM * room.lengthM);
  const solidWalls = [
    room.joineryRunM > 0 ? null : 'North wall (solid finish)',
    room.glassPartitionM > 0 ? null : 'East wall (solid finish)',
    room.doorCount > 0 ? null : 'South wall (solid finish)',
    room.windowCount > 0 ? null : 'West wall (solid finish)',
  ].filter(Boolean);

  return [
    `Photoreal architectural interior render for ${projectTitle} — ${room.name}.`,
    `EXACT ROOM DIMENSIONS (DO NOT ALTER): ${Math.round(room.widthM * 1000)} mm wide × ${Math.round(room.lengthM * 1000)} mm deep (${area} sqm), slab height ${Math.round(room.ceilingHeightM * 1000)} mm, clear ceiling ${Math.round((room.ceilingHeightM - 0.35) * 1000)} mm.`,
    `OPENING INVENTORY (EXACT COUNT): ${room.doorCount} door(s), ${room.windowCount} window(s), ${room.glassPartitionM > 0 ? `${Math.round(room.glassPartitionM * 1000)} mm acoustic glass partition on East wall` : 'no glazed partition'}.`,
    solidWalls.length ? `SOLID WALLS (NO OPENINGS ALLOWED): ${solidWalls.join('; ')}.` : 'All four walls carry assigned architectural elements.',
    `JOINERY: ${room.joineryRunM > 0 ? `${Math.round(room.joineryRunM * 1000)} mm bespoke counter run along North wall (900 mm H).` : 'No fixed built-in joinery counter.'}`,
    `MATERIALS: Floor — ${room.floorMaterialLabel} (${room.floorSwatchHex}). Walls — ${room.wallMaterialLabel} (${room.wallSwatchHex}).`,
    `STYLE: True architectural lens (verticals straight, f/8), warm layered daylight + CRI90 LED cove lighting, no invented windows or skylights, no text or logos.`,
  ].join('\n');
}

/**
 * Ergonomic and habitability lint checks inspired by MIT 3dneweraai/3d-new-era-ai rules.
 */
export function checkRoomHabitability(rooms: RoomGeometry[]): HabitabilityIssue[] {
  const issues: HabitabilityIssue[] = [];
  for (const room of rooms) {
    const area = room.widthM * room.lengthM;
    if (Math.min(room.widthM, room.lengthM) < 2.2) {
      issues.push({
        roomName: room.name,
        severity: 'warn',
        code: 'MIN_SPAN',
        message: 'Clear span below 2.2 m — verify accessible wheelchair turning radius (1.5 m).',
      });
    }
    if (room.ceilingHeightM < 2.75) {
      issues.push({
        roomName: room.name,
        severity: 'warn',
        code: 'PLENUM_HEIGHT',
        message: 'Slab height under 2.75 m leaves limited plenum for AC ducts, sprinkler drops, and recessed lighting.',
      });
    }
    if (area > 60 && room.doorCount < 2) {
      issues.push({
        roomName: room.name,
        severity: 'warn',
        code: 'EGRESS_DOORS',
        message: `Zone exceeds 60 sqm (${roundQty(area)} sqm) with fewer than 2 doors — confirm Civil Defence egress requirement.`,
      });
    }
    if (room.glassPartitionM > room.lengthM) {
      issues.push({
        roomName: room.name,
        severity: 'info',
        code: 'GLAZING_RETURN',
        message: 'Glazed partition length exceeds room depth — confirm L-return glazing layout on shop drawings.',
      });
    }
  }
  return issues;
}

function dxfAscii(text: string): string {
  return text.replace(/[^\x20-\x7E]/g, ' ').slice(0, 120);
}

/**
 * Pure ASCII AutoCAD DXF R12 (AC1009) export in millimeters with named layers.
 * Layer conventions adapted from MIT-licensed 3dneweraai/3d-new-era-ai (`newera-draw/src/dxf.rs`).
 * Directly readable by AutoCAD, Revit, Rhino, SketchUp, FreeCAD, and Blender.
 */
export function buildFloorPlanDxf(rooms: RoomGeometry[], projectCode: string): string {
  const out: string[] = [];
  const pair = (code: number, value: string | number) => {
    out.push(String(code), String(value));
  };

  // Header
  pair(0, 'SECTION');
  pair(2, 'HEADER');
  pair(9, '$ACADVER');
  pair(1, 'AC1009');
  pair(9, '$INSUNITS');
  pair(70, 4); // millimeters
  pair(0, 'ENDSEC');

  // Layers table
  const layers: Array<[string, number]> = [
    ['WALLS', 7],
    ['GLAZING', 4],
    ['JOINERY', 30],
    ['DOORS', 3],
    ['ROOMS', 2],
    ['DIMS', 5],
    ['TEXT', 7],
  ];
  pair(0, 'SECTION');
  pair(2, 'TABLES');
  pair(0, 'TABLE');
  pair(2, 'LAYER');
  pair(70, layers.length);
  for (const [name, color] of layers) {
    pair(0, 'LAYER');
    pair(2, name);
    pair(70, 0);
    pair(62, color);
    pair(6, 'CONTINUOUS');
  }
  pair(0, 'ENDTAB');
  pair(0, 'ENDSEC');

  const addLine = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return;
    pair(0, 'LINE');
    pair(8, layer);
    pair(10, x1.toFixed(1));
    pair(20, y1.toFixed(1));
    pair(30, '0');
    pair(11, x2.toFixed(1));
    pair(21, y2.toFixed(1));
    pair(31, '0');
  };

  const addRect = (layer: string, x: number, y: number, w: number, h: number) => {
    addLine(layer, x, y, x + w, y);
    addLine(layer, x + w, y, x + w, y + h);
    addLine(layer, x + w, y + h, x, y + h);
    addLine(layer, x, y + h, x, y);
  };

  const addText = (layer: string, x: number, y: number, height: number, text: string) => {
    pair(0, 'TEXT');
    pair(8, layer);
    pair(10, x.toFixed(1));
    pair(20, y.toFixed(1));
    pair(30, '0');
    pair(40, height.toFixed(1));
    pair(1, dxfAscii(text));
  };

  // Entities
  pair(0, 'SECTION');
  pair(2, 'ENTITIES');

  let cursorX = 0;
  const gapMm = 500;
  for (const room of rooms) {
    const wMm = Math.max(1000, room.widthM * 1000);
    const lMm = Math.max(1000, room.lengthM * 1000);
    const area = roundQty((wMm / 1000) * (lMm / 1000));

    addRect('WALLS', cursorX, 0, wMm, lMm);
    addText('ROOMS', cursorX + 300, lMm / 2 + 200, 220, `${room.name} (${area} sqm)`);
    addText('TEXT', cursorX + 300, lMm / 2 - 150, 150, `H ${Math.round(room.ceilingHeightM * 1000)} mm | ${room.floorMaterialLabel}`);

    // Dimension line above room
    addLine('DIMS', cursorX, lMm + 450, cursorX + wMm, lMm + 450);
    addText('DIMS', cursorX + wMm / 2 - 300, lMm + 580, 160, `${Math.round(wMm)} mm`);

    // Glazed partition on east wall
    if (room.glassPartitionM > 0) {
      const gMm = Math.min(lMm, room.glassPartitionM * 1000);
      addLine('GLAZING', cursorX + wMm + 40, lMm - gMm, cursorX + wMm + 40, lMm);
    }

    // Bespoke joinery counter along north wall
    if (room.joineryRunM > 0) {
      const jMm = Math.min(wMm - 400, room.joineryRunM * 1000);
      addRect('JOINERY', cursorX + 200, lMm - 900, jMm, 700);
    }

    // Door leaf marker along south wall
    if (room.doorCount > 0) {
      addLine('DOORS', cursorX + 400, 0, cursorX + 400, 900);
    }

    cursorX += wMm + gapMm;
  }

  addText('TEXT', 0, -600, 180, `${projectCode} - PRELIMINARY SURVEY GEOMETRY (MM) - EXPORTED FROM QIYAS`);

  pair(0, 'ENDSEC');
  pair(0, 'EOF');
  return out.join('\n') + '\n';
}

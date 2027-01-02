/**
 * A projection as a picture to send someone: the attacker, the target, the expected damage and
 * kills, each weapon's share and the buffs in play, drawn on a canvas in Salvo's colours.
 */

export type ShareCardLine = { label: string; models: number; dealt: number; killed: number };

export type ShareCard = {
  /** The combined unit, e.g. "Allarus Custodians ×3 + Trajann Valoris". */
  attacker: string;
  /** Its detachments and the phase. */
  attackerDetail: string;
  target: string;
  /** The target's statline and size. */
  targetDetail: string;
  dealt: number;
  killed: number;
  targetModels: number;
  lines: ShareCardLine[];
  buffs: string[];
  /** Where the card says it came from. */
  site: string;
};

const WIDTH = 1080;
const PAD = 56;
const SCALE = 2;
const COLOR = {
  bg: "#0f0f11",
  panel: "#1b1b1f",
  recessed: "#0c0c0e",
  border: "#2e2e34",
  text: "#ededf0",
  muted: "#a8a8b2",
  dim: "#8a8a94",
  accent: "#14b8a6",
  accentDim: "#0d4a44",
};
const FONT = {
  heading: '"Barlow Condensed", system-ui, sans-serif',
  body: '"Barlow", system-ui, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, Menlo, monospace',
};

/** Two decimals, as the projection shows them. */
const num = (value: number) => value.toFixed(2);

/** `text` cut to `width` with an ellipsis. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** The buff chips laid out in rows within `width`: each chip's x, row and width. */
function chipRows(ctx: CanvasRenderingContext2D, buffs: string[], width: number) {
  ctx.font = `500 22px ${FONT.body}`;
  const chips: { text: string; x: number; row: number; w: number }[] = [];
  let x = 0;
  let row = 0;
  for (const buff of buffs) {
    const text = fit(ctx, buff, width - 32);
    const w = ctx.measureText(text).width + 32;
    if (x > 0 && x + w > width) {
      x = 0;
      row += 1;
    }
    chips.push({ text, x, row, w });
    x += w + 12;
  }
  return { chips, rows: buffs.length ? row + 1 : 0 };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/** The card drawn on a new canvas at twice its layout size. */
export function drawShareCard(card: ShareCard): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const inner = WIDTH - PAD * 2;
  const { chips, rows } = chipRows(ctx, card.buffs, inner);

  const LINE_H = 52;
  // Drawn on a canvas taller than any card, then cropped to where the footer ends.
  const room = 600 + card.lines.length * LINE_H + rows * 52 + 400;
  canvas.width = WIDTH * SCALE;
  canvas.height = room * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = COLOR.bg;
  ctx.fillRect(0, 0, WIDTH, room);
  ctx.fillStyle = COLOR.accent;
  ctx.fillRect(0, 0, WIDTH, 6);

  let y = PAD + 28;
  ctx.font = `700 34px ${FONT.heading}`;
  ctx.fillStyle = COLOR.accent;
  ctx.fillText("SALVO", PAD, y);
  const brand = ctx.measureText("SALVO").width;
  ctx.font = `600 20px ${FONT.heading}`;
  ctx.fillStyle = COLOR.dim;
  ctx.fillText("40K DAMAGE CALCULATOR", PAD + brand + 16, y);
  y += 40 + 48;

  ctx.font = `600 40px ${FONT.body}`;
  ctx.fillStyle = COLOR.text;
  ctx.fillText(fit(ctx, card.attacker, inner), PAD, y);
  y += 34;
  ctx.font = `400 22px ${FONT.body}`;
  ctx.fillStyle = COLOR.muted;
  ctx.fillText(fit(ctx, card.attackerDetail, inner), PAD, y);
  y += 24 + 40;

  ctx.font = `600 22px ${FONT.heading}`;
  ctx.fillStyle = COLOR.dim;
  ctx.fillText("VS", PAD, y);
  const vs = ctx.measureText("VS").width + 12;
  ctx.font = `600 30px ${FONT.body}`;
  ctx.fillStyle = COLOR.text;
  ctx.fillText(fit(ctx, card.target, inner - vs), PAD + vs, y);
  y += 32;
  ctx.font = `400 20px ${FONT.mono}`;
  ctx.fillStyle = COLOR.muted;
  ctx.fillText(fit(ctx, card.targetDetail, inner), PAD, y);
  y += 32;

  // Headline: the combined unit's expected damage dealt and models killed.
  roundRect(ctx, PAD, y, inner, 176, 16, COLOR.panel, COLOR.accentDim);
  const half = inner / 2;
  for (const [index, [label, value, suffix]] of ([
    ["EXPECTED DAMAGE", num(card.dealt), ""],
    ["MODELS KILLED", num(card.killed), `of ${card.targetModels}`],
  ] as const).entries()) {
    const x = PAD + 32 + index * half;
    ctx.font = `600 22px ${FONT.heading}`;
    ctx.fillStyle = COLOR.muted;
    ctx.fillText(label, x, y + 52);
    ctx.font = `500 76px ${FONT.mono}`;
    ctx.fillStyle = COLOR.accent;
    ctx.fillText(value, x, y + 136);
    if (suffix) {
      const w = ctx.measureText(value).width;
      ctx.font = `400 24px ${FONT.body}`;
      ctx.fillStyle = COLOR.dim;
      ctx.fillText(suffix, x + w + 12, y + 136);
    }
  }
  y += 176 + 40;

  if (card.lines.length) {
    const cols = { models: PAD + inner - 330, dealt: PAD + inner - 150, killed: PAD + inner };
    ctx.font = `600 18px ${FONT.heading}`;
    ctx.fillStyle = COLOR.dim;
    ctx.fillText("WEAPON", PAD, y);
    ctx.textAlign = "right";
    ctx.fillText("MODELS", cols.models, y);
    ctx.fillText("DAMAGE", cols.dealt, y);
    ctx.fillText("KILLED", cols.killed, y);
    ctx.textAlign = "left";
    y += 16;
    for (const line of card.lines) {
      ctx.fillStyle = COLOR.border;
      ctx.fillRect(PAD, y, inner, 1);
      const base = y + 36;
      ctx.font = `500 24px ${FONT.body}`;
      ctx.fillStyle = COLOR.text;
      ctx.fillText(fit(ctx, line.label, cols.models - PAD - 110), PAD, base);
      ctx.font = `400 24px ${FONT.mono}`;
      ctx.textAlign = "right";
      ctx.fillStyle = COLOR.muted;
      ctx.fillText(line.models > 0 ? String(line.models) : "—", cols.models, base);
      ctx.fillStyle = COLOR.text;
      ctx.fillText(num(line.dealt), cols.dealt, base);
      ctx.fillText(num(line.killed), cols.killed, base);
      ctx.textAlign = "left";
      y += LINE_H;
    }
    y += 40;
  }

  if (rows) {
    ctx.font = `600 18px ${FONT.heading}`;
    ctx.fillStyle = COLOR.dim;
    ctx.fillText("BUFFS IN PLAY", PAD, y);
    y += 20;
    ctx.font = `500 22px ${FONT.body}`;
    for (const chip of chips) {
      const top = y + chip.row * 52;
      roundRect(ctx, PAD + chip.x, top, chip.w, 40, 8, COLOR.recessed, COLOR.accentDim);
      ctx.fillStyle = COLOR.text;
      ctx.fillText(chip.text, PAD + chip.x + 16, top + 28);
    }
    y += rows * 52 + 28;
  }

  ctx.font = `400 18px ${FONT.body}`;
  ctx.fillStyle = COLOR.dim;
  ctx.fillText(`Expected values · ${card.site}`, PAD, y + 8);
  const height = y + PAD;

  const cropped = document.createElement("canvas");
  cropped.width = WIDTH * SCALE;
  cropped.height = height * SCALE;
  cropped.getContext("2d")!.drawImage(canvas, 0, 0);
  return cropped;
}

/** The card as a PNG, once the page's fonts are ready to draw it in. */
export async function shareCardPng(card: ShareCard): Promise<Blob> {
  await document.fonts.ready;
  const canvas = drawShareCard(card);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The image could not be drawn"))), "image/png"));
}

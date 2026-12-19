/**
 * 全局风格参数，对应 archive/docs/art-spec.md。所有场景颜色只在这里改，保证视觉一致。
 * 准则：深靛蓝的黑暗底色；暖色只属于火和灯；其余低饱和（HSV 饱和度 ≤ 0.55，火与窗光除外）。
 */
export const PALETTE = {
  background: '#05070f',
  skyTop: '#04060d',
  skyHorizon: '#14224a',
  fog: '#18233f',

  hemiSky: '#36477f',
  hemiGround: '#4a3020',
  moon: '#6a80b8',

  fire: '#ffb050',
  fireMid: '#ffc062',
  fireCore: '#ffe3a0',
  ember: '#8a3010',

  soil: '#6b4e34',
  soilDark: '#4a3624',
  litter: '#4a3a22',
  moss: '#3b4a2a',
  path: '#8a6d4a',

  trunk: '#5a3020',
  canopy: '#7c8c3c',
  canopyDark: '#33401e',
  fern: '#6f8a3c',
  grass: '#7a7640',
  stone: '#4f5258',
  log: '#3a2418',

  wood: '#6b4430',
  woodDark: '#4d3324',
  roof: '#3a3430',
  brass: '#b8934a',
  cloth: '#5e5c44',
  visor: '#0a1018',
  marshmallow: '#f2ead8',
  paper: '#b9ad8c',
  bookCover: '#5a3a2a',
  windowGlow: '#ffb866',
  bulb: '#ffd08a',
  smoke: '#2a3550',
  mist: '#2a3a68',

  starCool: '#dfe8ff',
  starWarm: '#ffc890',

  planetA: '#5b8a6b',
  planetB: '#2f4f3a',
  planetRim: '#a8d8c0',
} as const;

export const WORLD = {
  /** 营地空地半径（米），树木在此半径外才开始出现 */
  clearingRadius: 14,
  /** 森林最外圈半径 */
  forestRadius: 80,
  seed: 20261219,
} as const;

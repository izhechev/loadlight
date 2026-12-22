import { z } from 'zod'

// Rows of a 14px sprite, with a pixel on each side reserved for the outline.
// 1–4 shade the enamel, w is white, g is gold, k is ink.
export const sprites = {
  music: '.........3333/......3311113/...3311113333/...1333333..3/...3........3/...3........3/...3........3/...3.....2333/.233.....1233/1133.....344./3344',
  book: '...222222222/...1wwwwwww4/..1wwwwwwww4/.12222222223/.13222222223/.1322gggg223/.13222222223/.132wwwwww23/.13222222223/.13222222223/.13333333333/.44444444444',
  home: '......g...44/.....g2g..44/....g222g.44/...g22222g44/..g2222222g/.g333333333g/g44444444444g/..wwwwwwwww/..wkkwwgggw/..w11wwgkgw/..wwwwwgggw/..444444444',
  leaf: '..........22/.......21113/....21111123/...211112323/..2111123223/.2111123223/.2111232233/.212322233/.1232233/..3333/.3/3',
  coin: '....111111/...1ww22223/..1w22442223/.1w2444442233/.122422222233/.122444442233/.222222242233/.222444442233/..3222442233/...33222233/....433334',
  calendar: '..44.....44/.14411111443/1222222222233/1333333333333/wwwwwwwwwwww3/wkkwkkwkkwww3/wwwwwwwwwwww3/wkkwggwkkwww3/wwwwggwwwwww3/wkkwkkwkkwww3/wwwwwwwwwwww3/444444444444',
  moon: '.....111/...1122/..1122....g/.11222...gwg/.12222....g/.122223/.2222233....1/.22222233331/..222222222/...3333333/.....444',
  case: '....44444/....4...4/.11111111111/1222222222223/1222222222223/133333gg33333/144444gg44443/1222222222223/1222222222223/1333333333333/.44444444444',
  code: '.11111111111/1333333333gg3/1kkkkkkkkkkk3/1k1kkkkk1kkk3/1kk1kkkk1kkk3/1kkk1kk1kkkk3/1kk1kkk1kkkk3/1k1kkk1kwwwk3/1kkkkkkkkkkk3/1333333333333/.....44/..33333333',
  heart: '..1111..1111/.1ww222222223/1ww22222222223/1w222222222223/12222222222223/.222222222223/..2222222223/...22222223/....222223/.....2223/......33',
  bag: '.....4444/....4....4/....4....4/..1141111413/..1222222223/..1222222223/.11222ww22233/.1222wwww2223/.12222ww22223/.122222222223/13333333333333/44444444444444',
  inbox: '...11111111/...1wwwwww3/..21wkkkkw32/..21wwwwww32/.231wkkkkw332/.231wwwwww332/12344444444323/11111....11113/12222111122223/12222222222223/13333333333333/.444444444444',
  folder: '.11111/122222211111/1333333333333/13wwwwwwwwww3/1wwwwwwwwwww3/11111111111111/12222222222223/12222222222223/12222222222223/13333333333333/.444444444444',
  star: '......1/.....112/.....122/....11223/1111222222222/.12222222223/..222222223/...2222223/...2222223/..222333223/..233...333/.33.......33',
  game: '..1111..1111/.122222222223/.12k222222g23/12kkk2222g2223/122k2222222223/12223333332223/1233......3323/33..........33',
  plane: '......1/.....112/.....112/.....112/....21123/..221112333/2211111223333/3333311233333/.....123/.....123/....22233/...3333333',
  camera: '....11111/...1222223/.11111111111/1222222222gg3/1333444443333/1224kw11k4223/1224k112k4223/1224k223k4223/1224kkkkk4223/1333444443333/.44444444444',
  gift: '...gg...gg/..g..g.g..g/...ggggggg/11111ggg11111/12222ggg22223/33333ggg33333/.1222ggg2223/.1222ggg2223/.1222ggg2223/.1333ggg3333/.4444ggg4444',
} as const

export const tones = {
  blue: ['000080','0080ff'],
  green: ['008000','00ff00'],
  red: ['800000','ff0000'],
  gold: ['808000','ffff00'],
  purple: ['800080','ff00ff'],
  teal: ['008080','00ffff'],
  pink: ['800040','ff80c0'],
  gray: ['808080','c0c0c0'],
  brown: ['804000','c68140'],
} as const
export const motifs = Object.keys(sprites) as (keyof typeof sprites)[]
export const colors = Object.keys(tones) as (keyof typeof tones)[]
// The model supplies pixels, never markup. A broken drawing can still carry a valid recommendation.
const drawing = z.string().max(209).refine(raw => {
  const rows = raw.split('/')
  if (rows.length < 6 || rows.length > 14 || rows.some(row => !/^[.12wk34g]{1,14}$/.test(row))) return false
  const pixels = raw.replace(/[./]/g, '')
  // The model sometimes repeats a solid tile with just a few accent pixels.
  const detail = pixels.replace(/[23]/g, '').length
  if (detail < Math.ceil(pixels.length * 0.14)) return false
  const area = Math.max(...rows.map(row => row.length)) * rows.length
  if (pixels.length > area * 0.94 && detail < pixels.length * 0.28) return false
  return pixels.length >= 18 && new Set(pixels).size >= 2 &&
    rows.filter(row => /[^.]/.test(row)).length >= 6 &&
    rows.some(row => /[^.].{4,}[^.]/.test(row)) && /[23]/.test(raw)
})
export const design = z.object({
  motif: z.enum(motifs),
  color: z.enum(colors),
  accent: z.enum(colors),
  pixels: drawing.optional().catch(undefined),
})
export type Design = z.infer<typeof design>
const clues: [RegExp, Design['motif'], Design['color']][] = [
  [/music|xaos|музик|🎵/i,'music','purple'],
  [/study|university|exam|school|универс|🎓/i,'book','blue'],
  [/routines|habit|garden|🌿/i,'leaf','green'],
  [/home|housing|moving|дом|🏡/i,'home','red'],
  [/money|finance|bank|бюджет|💶/i,'coin','gold'],
  [/people|dates|schedule|calendar/i,'calendar','red'],
  [/someday|sleep|postponed|💤/i,'moon','gold'],
  [/work|internship|career|работа/i,'case','gold'],
  [/coding|software|dev|програм/i,'code','teal'],
  [/health|fitness|спорт/i,'heart','red'],
  [/shopping|wishlist|покупки/i,'bag','pink'],
  [/inbox/i,'inbox','blue'],
  [/game|gaming/i,'game','purple'],
  [/travel|trip|flight/i,'plane','blue'],
  [/photo|video|film/i,'camera','teal'],
  [/birthday|gift/i,'gift','pink'],
]

export function localDesign(name: string): Design {
  const match = clues.find(([test]) => test.test(name))
  return { motif: match?.[1] ?? 'folder', color: match?.[2] ?? 'gold', accent: 'gold' }
}

export function projectLabel(name: string) {
  return name.replace(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Modifier}]*\s*)+/u, '') || name
}

const classicColors: Record<Design['motif'], readonly [string, string]> = {
  home: ['800000','ff4730'], calendar: ['800000','ff4730'], book: tones.blue,
  music: ['000080','008080'], coin: tones.gold, case: tones.brown,
  code: tones.gray, heart: tones.red, folder: tones.gold, leaf: tones.green,
  moon: tones.gold, bag: tones.pink, inbox: tones.blue, star: tones.gold,
  game: tones.gray, plane: tones.teal, camera: tones.gray, gift: tones.red,
}

export function pixelPaths({ motif, color, accent, pixels: drawing }: Design) {
  const [base, light] = drawing ? tones[color] : classicColors[motif]
  const pixels = new Map<number, string>()
  const rows = (drawing ?? sprites[motif]).split('/')
  const left = Math.floor((16 - Math.max(...rows.map(row => row.length))) / 2)
  const top = Math.floor((16 - rows.length) / 2)
  rows.forEach((row, y) => [...row].forEach((value, x) => {
    if (value === '.') return
    const pos = (top + y) * 16 + left + x
    for (const offset of [-16,-1,1,16]) if (!pixels.has(pos + offset)) pixels.set(pos + offset, '000000')
    const pale = base === '808000' ? 'ffff80' : base
    const palette: Record<string, string> = {
      '1': !drawing && motif === 'code' && y > 1 ? '00ff60' : 'ffffff',
      '2': (x + y) % 2 ? light : pale,
      '3': base, '4': '000000', w: 'ffffff', k: '000000',
      g: drawing ? tones[accent][1] : motif === 'home' ? '800000' : 'ffff00',
    }
    pixels.set(pos, palette[value])
  }))
  const paths = new Map<string, string>()
  pixels.forEach((fill, pos) => paths.set(fill, (paths.get(fill) ?? '') + 'M' + (pos % 16) + ' ' + Math.floor(pos / 16) + 'h1v1h-1z'))
  return paths
}

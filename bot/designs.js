'use strict'
// Redstone farms the bot can build by itself. Each design lists parts as { p: [x, y, z], b: block, f: facing, s: state }, origin at the low corner, y 0 = first layer above the ground.
// `water` = source cells, `plant` = [cell, item].
const N = 'north'; const S = 'south'; const E = 'east'; const W = 'west' // `f` is the block state's own "facing"
const C = 'cobblestone'
/** Observers see the plant reach its third block and pistons cut a whole row; water carries it to a chest. */
function row(plant) {
  const o = []; const cane = plant !== 'bamboo'; for (let x = 0; x <= 9; x++) { o.push({ p: [x, 0, 0], b: C }); if (x !== 8 && x !== 9) o.push({ p: [x, 0, 1], b: C }); if (x < 9) o.push({ p: [x, 0, 2], b: C }) }
  o.push({ p: [9, 0, 1], b: 'chest', f: W }, { p: [8, 0, 1], b: 'hopper', f: E }); for (let y = 1; y <= 4; y++) for (let x = 0; x <= 9; x++) o.push({ p: [x, y, 0], b: C })
  for (let y = 1; y <= 2; y++) o.push({ p: [0, y, 1], b: C }); o.push({ p: [9, 1, 1], b: 'cobblestone_slab', s: { type: 'bottom' } })
  for (let x = 1; x <= 8; x++) o.push({ p: [x, 1, 2], b: 'dirt' }); for (const x of [0, 9]) for (let y = 1; y <= 2; y++) o.push({ p: [x, y, 2], b: C })
  for (let x = 1; x <= 8; x++) o.push({ p: [x, 0, 3], b: C }, { p: [x, 1, 3], b: C }, { p: [x, 2, 3], b: C }, { p: [x, 3, 3], b: 'piston', f: N }, { p: [x, 3, 4], b: C }, { p: [x, 4, 3], b: 'observer', f: N }, { p: [x, 4, 4], b: 'redstone_wire' })
  return { id: cane ? 'auto_cane' : 'auto_bamboo', size: [10, 5], parts: o, water: [[1, 1, 1]], plant: Array.from({ length: 8 }, (_, i) => [[i + 1, 2, 2], plant]), chest: [9, 0, 1] }
}
/** Hoppers feed ore and fuel to a row of furnaces and empty them into a chest. */
function smelter(n = 4) {
  const o = []; for (let i = 0; i < n; i++) o.push({ p: [i * 2, 0, 1], b: 'chest', f: S }, { p: [i * 2, 0, 2], b: 'hopper', f: N }, { p: [i * 2, 1, 2], b: 'furnace', f: S }, { p: [i * 2, 2, 2], b: 'hopper', f: 'down' }, { p: [i * 2, 3, 2], b: 'chest', f: S }, { p: [i * 2, 1, 3], b: 'hopper', f: N }, { p: [i * 2, 2, 3], b: 'chest', f: S }); return { id: 'auto_smelter', size: [n * 2, 4], parts: o }
}
const DESIGNS = { auto_cane: () => row('sugar_cane'), auto_bamboo: () => row('bamboo'), auto_smelter: smelter }
module.exports = { DESIGNS }

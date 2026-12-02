// Actual two-colour studies from Sanzo Wada's Dictionary of Color Combinations.
// Screen swatches: https://sanzocolors.com/ . Each plate retains its own pair
// from the first poster to its live material, legend and return film.
const pairs = {
  '4f-xyz': ['Nile Blue', '#bce4e5', '#68dcd2', 'Etruscan Red', '#c55347', '#ff976a'],
  '4f-z3': ['Light Mauve', '#9a72aa', '#c0a6ff', 'Cinnamon Buff', '#fdc57e', '#ffa45f'],
  '3d-z2': ['Benzol Green', '#00978d', '#58e0b1', 'Grayish Lavender', '#b5b1d8', '#e4b2ec'],
  '3d-xy': ['Deep Lyons Blue', '#1c4286', '#75aeef', 'Yellow', '#fff200', '#ffc053'],
  '2p-z': ['Slate Color', '#34454c', '#85bdc7', 'Corinthian Pink', '#f8b6ba', '#ff8fab'],
}

export function orbitalPalette(model) {
  // The third swatch in each sign is its brushed finish, tuned on the dark stage.
  const [positiveName, positive, positiveGlaze, negativeName, negative, negativeGlaze] = pairs[model]
  return {positiveName, positive, positiveGlaze, negativeName, negative, negativeGlaze}
}

export function pigmentRGB(hex) {
  return [1,3,5].map(start => parseInt(hex.slice(start,start+2),16)/255)
}

function tint(a,b,weight) {
  const from=pigmentRGB(a), to=pigmentRGB(b)
  return '#'+from.map((v,i)=>Math.round(255*(v+(to[i]-v)*weight)).toString(16).padStart(2,'0')).join('')
}

export function studioPalette(pair) {
  const bg='#e3eae5',fg='#192d34'
  return {
    name:'nothingham',bg,fg,
    accent:tint(fg,pair.positive,.28),
    railA:tint(pair.positive,'#e3eeea',.38),
    railB:tint(pair.negative,'#e3eeea',.25),
  }
}

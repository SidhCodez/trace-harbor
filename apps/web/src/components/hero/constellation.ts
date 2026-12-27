/** Original decorative 3D geometry. This is not repository or engine data. */
export type Particle = {
  x: number; y: number; z: number
  size: number; angle: number; color: string; shade: number; ambient: boolean
}
const colors = ['#8052ff', '#a48aff', '#ffb829', '#15846e', '#e477b6', '#6389ff', '#53cda5']
const fraction = (value: number) => value - Math.floor(value)
const sample = (index: number, offset: number) => fraction(Math.sin(index * 12.9898 + offset * 78.233) * 43758.5453)

/** Two folded cortical hemispheres, a smaller cerebellum and a tapered stem. */
export function makeConstellation(count = 4200): Particle[] {
  return Array.from({ length: count }, (_, index) => {
    const longitude = index * 2.3999632297
    const vertical = sample(index, 1) * 2 - 1
    const ring = Math.sqrt(1 - vertical * vertical)
    const latitude = Math.asin(vertical)
    const nx = Math.cos(longitude) * ring, nz = Math.sin(longitude) * ring
    // Warped ridges create the folded surface, with darker valleys between them.
    const ridge = Math.sin(latitude * 13 + Math.sin(longitude * 3) * 2.4)
      * Math.cos(longitude * 8 + Math.sin(latitude * 5) * 1.6)
    const fold = 1 + ridge * 0.09
    const side = index % 2 ? 1 : -1
    let x = side * (0.185 + nx * 0.17 * fold)
    let y = 0.045 + vertical * 0.285 * fold
    let z = nz * 0.37 * fold
    let shade = 0.45 + (ridge + 1) * 0.275
    const part = index / count
    if (part > 0.89 && part <= 0.96) {
      // Rounded, finely folded volume below the back of the cerebral hemispheres.
      const fold = 1 + Math.sin(latitude * 28) * 0.06
      x = nx * 0.18 * fold; y = -0.22 + vertical * 0.12 * fold; z = -0.22 + nz * 0.15
      shade = 0.65 + Math.sin(latitude * 28) * 0.25
    } else if (part > 0.96 && part <= 0.985) {
      const along = sample(index, 2)
      const radius = 0.044 * (1 - along * 0.6)
      x = Math.cos(longitude) * radius
      y = -0.23 - along * 0.24
      z = -0.12 + Math.sin(longitude) * radius + along * 0.07
    }
    const ambient = part > 0.985
    return {
      x: ambient ? sample(index, 3) - 0.5 : x,
      y: ambient ? sample(index, 4) - 0.5 : y,
      z: ambient ? -0.5 : z,
      size: 0.6 + sample(index, 5) * 1.1,
      angle: sample(index, 6) * Math.PI * 2,
      shade, ambient,
      color: colors[Math.floor(sample(index, 8) * colors.length)],
    }
  })
}

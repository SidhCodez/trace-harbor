import { useRef } from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { useMotion } from '@/components/layout/state'
import { makeConstellation } from './constellation'

const particles = makeConstellation()

/** One decorative canvas. No graph input, viewport control, scroll timeline or WebGL. */
export function Constellation() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { reduced } = useMotion()
  useGSAP(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    let width = 0, height = 0, lastPaint = 0, elapsed = 0
    let inView = true, focused = document.hasFocus(), ticking = false
    // Perspective-project real XYZ geometry; the canvas never moves or controls the map.
    const projected = particles.map((point, index) => ({ point, index, x: 0, y: 0, depth: 0, perspective: 1 }))
    function draw(time = 0) {
      context!.clearRect(0, 0, width, height)
      const small = width < 400
      const size = Math.min(width, height) * 1.02
      const yaw = 0.65 + time * 0.16
      const pitch = 0.24 + Math.sin(time * 0.22) * 0.1
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
      for (const item of projected) {
        const p = item.point
        // Rotate around the vertical axis, then tilt toward the viewer.
        const x = p.x * cy + p.z * sy
        const z = p.z * cy - p.x * sy
        const y = p.y * cp - z * sp
        item.depth = p.y * sp + z * cp
        item.perspective = 2.4 / (2.4 - item.depth)
        item.x = width / 2 + (p.ambient ? p.x : x * item.perspective) * size
        item.y = height * 0.46 - (p.ambient ? p.y : y * item.perspective) * size
      }
      // Back-to-front ordering plus depth-dependent size/opacity makes rotation legible.
      projected.sort((a, b) => a.depth - b.depth)
      for (const item of projected) {
        const p = item.point
        if (small && item.index % 3 !== 0) continue
        const radius = p.size * item.perspective * (small ? 0.85 : 1)
        context!.beginPath()
        for (let vertex = 0; vertex < 3; vertex++) {
          const angle = p.angle + vertex * Math.PI * 2 / 3 + time * 0.025
          const px = item.x + Math.cos(angle) * radius, py = item.y + Math.sin(angle) * radius
          if (vertex === 0) context!.moveTo(px, py)
          else context!.lineTo(px, py)
        }
        context!.closePath()
        context!.strokeStyle = p.color
        context!.globalAlpha = p.ambient ? 0.18 : Math.min(1, Math.max(0.12, (item.depth + 0.45) * 1.35)) * p.shade
        context!.lineWidth = 0.9
        context!.stroke()
      }
      context!.globalAlpha = 1
    }
    function tick(time: number) {
      if (time - lastPaint < 1 / 30) return
      elapsed += Math.min(time - lastPaint, 0.05)
      lastPaint = time
      draw(elapsed)
    }
    function sync() {
      const animate = !reduced && inView && focused && !document.hidden
      if (animate && !ticking) { gsap.ticker.add(tick); ticking = true }
      if (!animate && ticking) { gsap.ticker.remove(tick); ticking = false }
      element!.dataset.motion = reduced ? 'static' : animate ? 'running' : 'paused'
    }
    function resize() {
      const bounds = element!.getBoundingClientRect()
      width = bounds.width; height = bounds.height
      const density = Math.min(window.devicePixelRatio || 1, 2)
      element!.width = Math.round(width * density); element!.height = Math.round(height * density)
      context!.setTransform(density, 0, 0, density, 0, 0)
      draw(elapsed)
      element!.dataset.ready = 'true'
    }
    const observer = new ResizeObserver(resize)
    const visibility = new IntersectionObserver(entries => { inView = entries[0].isIntersecting; sync() })
    const focus = () => { focused = true; sync() }
    const blur = () => { focused = false; sync() }
    observer.observe(element); visibility.observe(element)
    window.addEventListener('focus', focus); window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', sync)
    resize(); sync()
    return () => {
      gsap.ticker.remove(tick); observer.disconnect(); visibility.disconnect()
      window.removeEventListener('focus', focus); window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', sync)
    }
  }, { dependencies: [reduced], revertOnUpdate: true })
  return <div className="constellation" aria-hidden="true">
    <canvas ref={canvas} />
    <img className="constellation-fallback" src="/constellation.webp" alt="" width="1200" height="1200" />
  </div>
}

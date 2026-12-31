import { useEffect, useRef, useState } from 'react'

type ParticleAgentState = 'idle' | 'thinking' | 'research' | 'review'

export function ParticleAgent({ state = 'idle', className = '' }: { state?: ParticleAgentState; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef(state)
  const [canvasSupported, setCanvasSupported] = useState(true)
  useEffect(() => { stateRef.current = state }, [state])

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const context = el.getContext('2d')
    if (!context) { setCanvasSupported(false); return }
    let raf = 0
    let visible = true
    let focused = true
    let hidden = document.hidden
    let reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'true'
    const motion = () => reduced || !visible || !focused || hidden ? 'paused' : 'running'
    const draw = (now: number) => {
      const rect = el.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(1, Math.round(rect.width * dpr))
      const height = Math.max(1, Math.round(rect.height * dpr))
      if (el.width !== width || el.height !== height) { el.width = width; el.height = height }
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, rect.width, rect.height)
      const small = rect.width < 600
      const cx = rect.width / 2
      const cy = rect.height * (small ? .4 : .56)
      const scale = Math.min(rect.width, rect.height) * (small ? .88 : .72)
      const active = stateRef.current
      const speed = active === 'thinking' ? .0014 : active === 'research' ? .0008 : .00025
      const pulse = active === 'review' ? Math.sin(now * .004) * .12 : 0
      context.globalCompositeOperation = 'lighter'
      particles.forEach((particle, index) => {
        const drift = Math.sin(now * speed + particle.phase) * (.006 + particle.z * .012)
        const x = cx + (particle.x + drift + Math.sin(now * .00035 + particle.phase) * .008) * scale
        const y = cy + (particle.y + pulse * (particle.edge ? 1 : .25)) * scale
        const rim = particle.edge ? .32 : 0
        const glow = .24 + particle.z * .36 + (active === 'thinking' ? .12 : 0) + rim
        context.fillStyle = particle.edge ? `rgba(70, 182, 137, ${glow})` : `rgba(35, 93, 74, ${glow})`
        context.beginPath(); context.arc(x, y, particle.size, 0, Math.PI * 2); context.fill()
        if (index % 22 === 0) { context.strokeStyle = 'rgba(97, 218, 165, .1)'; context.lineWidth = .7; context.beginPath(); context.moveTo(cx, cy - scale * .1); context.lineTo(x, y); context.stroke() }
      })
      raf = motion() === 'running' ? requestAnimationFrame(draw) : 0
    }
    const syncMotion = () => {
      el.dataset.motion = reduced ? 'static' : motion()
      if (motion() === 'running' && !raf) raf = requestAnimationFrame(draw)
      if (motion() !== 'running' && raf) { cancelAnimationFrame(raf); raf = 0 }
    }
    const onBlur = () => { focused = false; syncMotion() }
    const onFocus = () => { focused = true; syncMotion() }
    const onVisibility = () => { hidden = document.hidden; syncMotion() }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onMedia = (event: MediaQueryListEvent) => { reduced = event.matches; syncMotion() }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; syncMotion() })
    observer.observe(el)
    const mutation = new MutationObserver(() => { reduced = document.documentElement.dataset.reduceMotion === 'true' || media.matches; syncMotion() })
    mutation.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] })
    window.addEventListener('blur', onBlur); window.addEventListener('focus', onFocus); document.addEventListener('visibilitychange', onVisibility); media.addEventListener('change', onMedia)
    const random = (seed: number) => {
      const x = Math.sin(seed * 12.9898) * 43758.5453
      return x - Math.floor(x)
    }
    const particles = Array.from({ length: 1250 }, (_, index) => {
      const head = index < 850
      const seed = index + 1
      const angle = random(seed * 1.73) * Math.PI * 2
      const radius = Math.sqrt(random(seed * 2.41))
      const headWidth = 0.31 * (1 - radius * 0.08)
      const headHeight = 0.42 * (1 - radius * 0.04)
      const headX = Math.cos(angle) * headWidth * radius
      const headY = 0.13 + Math.sin(angle) * headHeight * radius
      const shoulderT = random(seed * 3.11)
      const shoulderX = (random(seed * 3.77) * 2 - 1) * (0.2 + shoulderT * 0.68)
      const shoulderY = -0.3 - shoulderT * 0.42 + Math.abs(shoulderX) * 0.08
      return {
        x: head ? headX : shoulderX,
        y: head ? headY : shoulderY,
        z: random(seed * 5.37),
        phase: random(seed * 6.19) * 6.28,
        size: .65 + random(seed * 7.03) * 1.05,
        edge: head && radius > .72,
      }
    })
    el.dataset.ready = 'true'
    syncMotion()
    return () => { cancelAnimationFrame(raf); observer.disconnect(); mutation.disconnect(); window.removeEventListener('blur', onBlur); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVisibility); media.removeEventListener('change', onMedia) }
  }, [])

  return <div className={`particle-agent overflow-hidden ${className}`} aria-hidden="true">{canvasSupported ? <canvas ref={canvas} /> : <img className="particle-agent__fallback" src="/constellation.webp" alt="" />}</div>
}

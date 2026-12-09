import { useEffect, useRef, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { IconButton } from './ui'

/** Circumference of the r=16 progress ring. */
const C = 2 * Math.PI * 16

/** Refresh button with a ring that fills up over `ms`, then runs `onTick` and starts over.
 *  Timing uses setTimeout (the animation is only visual), and stops while the window is hidden. */
export function RefreshButton({
  onPress,
  ms,
  paused,
  resetKey,
  onTick
}: {
  onPress: () => void
  ms: number
  paused: boolean
  resetKey: number
  onTick: () => void
}) {
  const [cycle, setCycle] = useState(0)
  const [hidden, setHidden] = useState(() => document.hidden)
  const tick = useRef(onTick)
  tick.current = onTick
  const progress = useRef<SVGCircleElement>(null)

  useEffect(() => {
    const onVis = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const stopped = paused || hidden
  useEffect(() => {
    if (stopped) return
    let alive = true
    const t = setTimeout(async () => {
      await tick.current()
      if (alive) setCycle((c) => c + 1)
    }, ms)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [stopped, resetKey, cycle, ms])

  useEffect(() => {
    const el = progress.current
    if (!el) return
    if (stopped) {
      el.style.display = 'none'
      return
    }
    el.style.display = ''
    el.style.strokeDasharray = String(C)
    el.style.strokeDashoffset = String(C)
    const anim = el.animate([{ strokeDashoffset: C }, { strokeDashoffset: 0 }], { duration: ms, easing: 'linear', fill: 'forwards' })
    return () => anim.cancel()
  }, [stopped, resetKey, cycle, ms])

  return (
    <div className="relative" title={`Refresh (F5) · auto-refresh every ${ms / 1000}s`}>
      <IconButton label="Refresh (F5)" onPress={onPress}>
        <RotateCw className="size-[18px]" />
      </IconButton>
      <svg viewBox="0 0 36 36" className="pointer-events-none absolute inset-0 size-9 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="16" fill="none" stroke="var(--separator)" strokeWidth={2} />
        <circle
          ref={progress}
          cx="18"
          cy="18"
          r="16"
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C}
        />
      </svg>
    </div>
  )
}

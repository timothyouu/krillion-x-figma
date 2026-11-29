import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { RULER_STEP_PX as STEP_PX, RULER_UNITS_PER_STEP as METRES_PER_STEP, rulerBracket } from '../features/dive/depthMeasure'
import { FALL_CURVE } from '../features/dive/diveMotion'
import { formatDepth } from '../lib/tiers'
import { DepthMeasure, type DepthMeasureCue } from './DepthMeasure'
import { useMediaQuery } from './useMediaQuery'

const STEPS = 50

interface DepthGaugeProps {
  depthM: number
  duration: number
  /** A scored landing: bracket the distance between the previous depth and the new one. */
  measure?: DepthMeasureCue | null
}

/** A canvas ruler that scrolls past the fixed depth guide. */
export function DepthGauge(props: DepthGaugeProps) {
  const visible = useMediaQuery('(min-width: 1280px)', true)
  return visible ? <DesktopDepthGauge {...props} /> : null
}

function DesktopDepthGauge({ depthM, duration, measure = null }: DepthGaugeProps) {
  const stepsDown = Math.min(depthM / METRES_PER_STEP, STEPS)
  const guide = useRef<HTMLDivElement>(null)
  const guideY = useGuideOffset(guide, measure?.id)
  const bracket = measure && guideY !== null ? rulerBracket(measure.depthPx, guideY) : null
  const style = {
    '--ruler-duration': duration + 'ms',
    '--fall-curve': FALL_CURVE,
    '--ruler-length': STEPS * STEP_PX + 'px',
    '--ruler-depth': stepsDown / STEPS,
    '--ruler-offset': -stepsDown * STEP_PX + 'px',
  } as CSSProperties

  return (
    <div className="dive-depth-gauge" role="img" aria-label={`Depth ${formatDepth(depthM)}`} style={style}>
      <div className="dive-depth-gauge__strip" aria-hidden="true">
        <div className="dive-depth-gauge__range" />
        <div className="dive-depth-ruler">
          {Array.from({ length: STEPS + 1 }, (_, i) => (
            <div className="dive-depth-gauge__mark" key={i} style={{ top: i * STEP_PX }}>
              <span className="dive-depth-gauge__tick" data-size={i % 10 === 0 ? 'major' : i % 5 === 0 ? 'medium' : 'minor'} />
              {i % 10 === 0 ? <span className="dive-depth-gauge__number">{formatDepth(i * METRES_PER_STEP)}</span> : null}
            </div>
          ))}
        </div>
      </div>
      <div ref={guide} className="dive-depth-gauge__guide" aria-hidden="true">
        <span className="dive-depth-gauge__readout">YOU <span>{formatDepth(depthM)}</span></span>
      </div>
      {measure && bracket ? (
        <DepthMeasure
          key={measure.id}
          variant="ruler"
          depthPx={measure.depthPx}
          fallMs={measure.fallMs}
          style={{ top: bracket.top, height: bracket.height }}
        />
      ) : null}
    </div>
  )
}

/** The YOU guide's position (min(30dvh, 285px)) in px, read when a measurement starts. Null while hidden. */
function useGuideOffset(guide: RefObject<HTMLDivElement | null>, cueId: string | undefined): number | null {
  const [offset, setOffset] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = guide.current
    if (!cueId || !element) return
    setOffset(element.offsetParent ? element.offsetTop : null)
  }, [guide, cueId])
  return offset
}

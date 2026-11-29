import { describe, expect, it } from 'vitest'
import { curveMidpoint, curvePath, sampleCurve } from './flowGeometry'

const CURVE = [
  { x: 0, y: 0 },
  { x: 40, y: 0 },
  { x: 60, y: 100 },
  { x: 100, y: 100 },
]

describe('sampleCurve', () => {
  it('starts and ends on the curve endpoints', () => {
    const points = sampleCurve(CURVE, 12)
    expect(points).toHaveLength(13)
    expect(points[0]).toEqual(CURVE[0])
    expect(points[12]).toEqual(CURVE[3])
  })

  it('passes through the documented midpoint', () => {
    const points = sampleCurve(CURVE, 10)
    const middle = points[5]!
    const expected = curveMidpoint(CURVE)
    expect(middle.x).toBeCloseTo(expected.x, 6)
    expect(middle.y).toBeCloseTo(expected.y, 6)
  })

  it('keeps every sample inside the control hull', () => {
    const xs = CURVE.map((point) => point.x)
    const ys = CURVE.map((point) => point.y)
    for (const point of sampleCurve(CURVE, 24)) {
      expect(point.x).toBeGreaterThanOrEqual(Math.min(...xs))
      expect(point.x).toBeLessThanOrEqual(Math.max(...xs))
      expect(point.y).toBeGreaterThanOrEqual(Math.min(...ys))
      expect(point.y).toBeLessThanOrEqual(Math.max(...ys))
    }
  })

  it('defaults to 24 segments and degrades gracefully', () => {
    expect(sampleCurve(CURVE)).toHaveLength(25)
    expect(sampleCurve([])).toEqual([])
    expect(sampleCurve([{ x: 3, y: 4 }])).toEqual([{ x: 3, y: 4 }])
  })
})

describe('curvePath', () => {
  it('writes the control points into SVG path data', () => {
    expect(curvePath(CURVE)).toBe('M 0 0 C 40 0, 60 100, 100 100')
    expect(curvePath([])).toBe('')
  })
})

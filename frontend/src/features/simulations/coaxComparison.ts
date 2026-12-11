import { MeasurementFileError, parseTouchstone } from '../measurements/touchstone.js'
import type { CoaxParameter, CoaxResult } from './coaxProject.ts'

type CoaxTrace = { db: (number | null)[], phaseDeg: (number | null)[] }

type CoaxReference = {
  filename: string
  ports: 2
  resistanceOhms: 50
  frequencyHz: number[]
  traces: Record<Uppercase<CoaxParameter>, CoaxTrace>
}

export function parseCoaxReference(filename: string, text: string): CoaxReference {
  const incompatible = 'The comparison requires a two-port Touchstone file with a shared 50 Ω reference.'
  if (!/\.s2p$/i.test(filename)) throw new MeasurementFileError(incompatible)
  const parsed = parseTouchstone(filename, text)
  if (parsed.ports !== 2 || parsed.resistanceOhms !== 50) throw new MeasurementFileError(incompatible)
  return {
    filename: parsed.filename,
    ports: 2,
    resistanceOhms: 50,
    frequencyHz: parsed.frequencyHz,
    traces: parsed.traces as CoaxReference['traces'],
  }
}

function principalDegrees(angle: number): number {
  const remainder = angle % 360
  if (remainder > 180) return remainder - 360
  if (remainder < -180) return remainder + 360
  return remainder
}

export function compareCoaxReference(result: CoaxResult, reference: CoaxReference, parameter: CoaxParameter) {
  const sourceTrace = reference.traces[parameter.toUpperCase() as Uppercase<CoaxParameter>]
  const simulationIndexes = new Map(result.frequency_hz.map((hz, index) => [hz, index]))
  const frequencyHz: number[] = []
  const trace: CoaxTrace = { db: [], phaseDeg: [] }
  const residual: CoaxTrace = { db: [], phaseDeg: [] }
  const isTransmission = parameter === 's21' || parameter === 's12'
  let maxMagnitudeDeltaDb: number | null = null
  let maxPhaseDeltaDeg: number | null = null

  for (const [index, frequency] of reference.frequencyHz.entries()) {
    const simulationIndex = simulationIndexes.get(frequency)
    if (simulationIndex === undefined) continue

    const [real, imaginary] = result[parameter][simulationIndex]
    const magnitude = Math.hypot(real, imaginary)
    const importedDb = sourceTrace.db[index]
    const importedPhase = sourceTrace.phaseDeg[index]
    frequencyHz.push(frequency)
    trace.db.push(importedDb)
    const magnitudeDelta = importedDb !== null && magnitude > 0 ? importedDb - 20 * Math.log10(magnitude) : null
    residual.db.push(magnitudeDelta)
    if (magnitudeDelta !== null) {
      maxMagnitudeDeltaDb = Math.max(maxMagnitudeDeltaDb ?? 0, Math.abs(magnitudeDelta))
    }

    let overlayPhase = importedPhase === null ? null : principalDegrees(importedPhase)
    let phaseDelta: number | null = null
    if (isTransmission && overlayPhase !== null) {
      // Align the displayed phase branch to the fixed line delay, without modifying the input file.
      const idealPhase = -360 * frequency * (result.reference_delay_ps * 1e-12)
      if (magnitude > 0) {
        const simulatedPhase = Math.atan2(imaginary, real) * (180 / Math.PI)
        phaseDelta = principalDegrees(overlayPhase - simulatedPhase)
        maxPhaseDeltaDeg = Math.max(maxPhaseDeltaDeg ?? 0, Math.abs(phaseDelta))
      }
      overlayPhase = idealPhase + principalDegrees(overlayPhase - principalDegrees(idealPhase))
    }
    trace.phaseDeg.push(overlayPhase)
    residual.phaseDeg.push(phaseDelta)
  }

  return { frequencyHz, trace, residual, matchedCount: frequencyHz.length, maxMagnitudeDeltaDb, maxPhaseDeltaDeg }
}

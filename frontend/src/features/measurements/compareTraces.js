function clipToRecordedSamples({ frequencyHz, traces }, traceKey, [startHz, endHz]) {
  const start = frequencyHz.findIndex((frequency) => frequency >= startHz)
  const firstOutside = frequencyHz.findIndex((frequency) => frequency > endHz)
  const end = firstOutside === -1 ? frequencyHz.length : firstOutside
  const { db, phaseDeg } = traces[traceKey]

  return {
    frequencyHz: frequencyHz.slice(start, end),
    trace: { db: db.slice(start, end), phaseDeg: phaseDeg.slice(start, end) },
  }
}

function summarizeExactDeltas(first, second) {
  let firstIndex = 0
  let secondIndex = 0
  let sampleCount = 0
  let meanDb = 0
  let maxAbsDb = 0

  while (firstIndex < first.frequencyHz.length && secondIndex < second.frequencyHz.length) {
    const firstFrequency = first.frequencyHz[firstIndex]
    const secondFrequency = second.frequencyHz[secondIndex]
    if (firstFrequency === secondFrequency) {
      const firstDb = first.trace.db[firstIndex]
      const secondDb = second.trace.db[secondIndex]
      if (firstDb !== null && secondDb !== null) {
        const difference = secondDb - firstDb
        sampleCount += 1
        meanDb = meanDb * (1 - 1 / sampleCount) + difference / sampleCount
        maxAbsDb = Math.max(maxAbsDb, Math.abs(difference))
      }
    }
    if (firstFrequency <= secondFrequency) firstIndex += 1
    if (secondFrequency <= firstFrequency) secondIndex += 1
  }

  if (sampleCount === 0) return null
  if (!Number.isFinite(maxAbsDb)) return { sampleCount, meanDb: null, maxAbsDb: null }
  return { sampleCount, meanDb, maxAbsDb }
}

/** Compare two parsed traces with increasing frequency axes and matching fixtures. */
export function compareTraces(first, second, traceKey) {
  if (first.ports !== second.ports) return { ok: false, reason: 'port-count' }
  if (first.resistanceOhms !== second.resistanceOhms) return { ok: false, reason: 'reference-impedance' }
  if (!Object.hasOwn(first.traces, traceKey) || !Object.hasOwn(second.traces, traceKey)) return { ok: false, reason: 'trace' }

  const startHz = Math.max(first.frequencyHz[0], second.frequencyHz[0])
  const endHz = Math.min(first.frequencyHz.at(-1), second.frequencyHz.at(-1))
  if (!(startHz <= endHz)) return { ok: false, reason: 'no-overlap' }

  const rangeHz = [startHz, endHz]
  const clippedFirst = clipToRecordedSamples(first, traceKey, rangeHz)
  const clippedSecond = clipToRecordedSamples(second, traceKey, rangeHz)
  if (clippedFirst.frequencyHz.length === 0 || clippedSecond.frequencyHz.length === 0) {
    return { ok: false, reason: 'no-overlap-samples' }
  }

  return {
    ok: true,
    rangeHz,
    first: clippedFirst,
    second: clippedSecond,
    deltaDb: summarizeExactDeltas(clippedFirst, clippedSecond),
  }
}

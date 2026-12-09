export const TOUCHSTONE_MAX_BYTES = 2 * 1024 * 1024
export const TOUCHSTONE_MAX_POINTS = 10_000

const FREQUENCY_UNITS = {
  HZ: { label: 'Hz', exponent: 0 },
  KHZ: { label: 'kHz', exponent: 3 },
  MHZ: { label: 'MHz', exponent: 6 },
  GHZ: { label: 'GHz', exponent: 9 },
}
const FORMATS = new Set(['RI', 'MA', 'DB'])
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const NONZERO_SIGNIFICAND = /^[^e]*[1-9]/i

export class MeasurementFileError extends Error {
  constructor(source, { values = {}, line, filename } = {}) {
    const detail = source.replace(/\{(\w+)\}/g, (placeholder, key) => {
      const value = values[key]
      return typeof value === 'number' ? value.toLocaleString('en-US') : (value ?? placeholder)
    })
    const located = line == null ? detail : `Line ${line}: ${detail}`
    super(filename ? `${filename}: ${located}` : located)
    this.source = source
    this.values = values
    this.line = line
    this.filename = filename
  }
}

function fail(line, source, values) {
  throw new MeasurementFileError(source, { line, values })
}

function readNumber(token, line, label, decimalShift = 0) {
  if (!NUMBER.test(token ?? '')) fail(line, '{field} must be a finite decimal number.', { field: label })
  if (!NONZERO_SIGNIFICAND.test(token)) return 0
  const [significand, exponent = '0'] = token.split(/e/i)
  // Apply the unit in decimal before rounding to a float so equivalent frequencies match across units.
  const value = Number(decimalShift ? `${significand}e${Number(exponent) + decimalShift}` : token)
  if (!Number.isFinite(value) || value === 0) {
    fail(line, '{field} is outside the supported numeric range.', { field: label })
  }
  return value
}

function readOptions(lineText, line) {
  let frequencyUnit = FREQUENCY_UNITS.GHZ
  let format = 'MA'
  let resistanceOhms = 50
  const seen = new Set()
  const tokens = lineText.slice(1).trim().toUpperCase().split(/[ \t]+/).filter(Boolean)

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    const category = Object.hasOwn(FREQUENCY_UNITS, token) ? 'unit' : FORMATS.has(token) ? 'format' : token
    if (seen.has(category)) fail(line, 'An option is specified more than once.')
    seen.add(category)

    switch (category) {
      case 'unit':
        frequencyUnit = FREQUENCY_UNITS[token]
        break
      case 'format':
        format = token
        break
      case 'S':
        break
      case 'R':
        index += 1
        resistanceOhms = readNumber(tokens[index], line, 'Reference resistance')
        if (resistanceOhms <= 0) fail(line, 'Reference resistance must be greater than zero.')
        if (NUMBER.test(tokens[index + 1] ?? '')) {
          fail(line, 'Reference resistances per port are unsupported. Use a shared reference resistance.')
        }
        break
      default:
        fail(line, 'Unsupported option. Use S parameters, Hz/kHz/MHz/GHz, RI/MA/DB and one reference resistance.')
    }
  }

  return { frequencyUnit, format, resistanceOhms }
}

function readPair(first, second, format, line) {
  if (format === 'RI') {
    const scale = Math.max(Math.abs(first), Math.abs(second))
    if (scale === 0) return { db: null, phaseDeg: null }
    // Keep the magnitude calculation finite even when the inputs approach either floating-point limit.
    const db = 20 * (Math.log10(scale) + Math.log10(Math.hypot(first / scale, second / scale)))
    return { db, phaseDeg: Math.atan2(second, first) * (180 / Math.PI) }
  }
  if (format === 'DB') return { db: first, phaseDeg: second }
  if (first < 0) fail(line, 'MA magnitude cannot be negative.')
  if (first === 0) return { db: null, phaseDeg: null }
  return { db: 20 * Math.log10(first), phaseDeg: second }
}

export function parseTouchstone(filename, text) {
  if (typeof filename !== 'string' || !/\.s[12]p$/i.test(filename)) {
    throw new MeasurementFileError('Choose a Touchstone 1.0 .s1p or .s2p file.')
  }
  if (typeof text !== 'string') throw new MeasurementFileError('Could not read the file as text.')
  if (text.length > TOUCHSTONE_MAX_BYTES || new TextEncoder().encode(text).length > TOUCHSTONE_MAX_BYTES) {
    throw new MeasurementFileError('The file is larger than {size}.', { values: { size: '2 MiB' } })
  }

  const ports = /\.s1p$/i.test(filename) ? 1 : 2
  const traceNames = ports === 1 ? ['S11'] : ['S11', 'S21', 'S12', 'S22']
  const traces = Object.fromEntries(traceNames.map((name) => [name, { db: [], phaseDeg: [] }]))
  const frequencyHz = []
  let options

  for (const [index, rawLine] of text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).entries()) {
    const line = index + 1
    const data = rawLine.split('!', 1)[0].trim()
    if (!data) continue
    if (data.startsWith('[')) fail(line, 'Touchstone 2.x keywords are unsupported. Use Touchstone 1.0.')
    if (data.startsWith('#')) {
      // Only the first option line defines the file's format.
      options ??= readOptions(data, line)
      continue
    }
    if (!options) fail(line, 'An option line beginning with # is required before the data.')
    if (frequencyHz.length === TOUCHSTONE_MAX_POINTS) {
      fail(line, 'The file exceeds {limit} data points.', { limit: TOUCHSTONE_MAX_POINTS })
    }

    const fields = data.split(/[ \t]+/)
    if (ports === 2 && fields.length === 5) fail(line, 'A five-value row may contain unsupported noise data.')
    if (fields.length !== 1 + 2 * traceNames.length) {
      fail(line, 'Expected one frequency and {pairs} S-parameter pair(s) for a .s{ports}p file.', {
        pairs: traceNames.length, ports,
      })
    }
    const hz = readNumber(fields[0], line, 'Frequency in hertz', options.frequencyUnit.exponent)
    if (hz < 0) fail(line, 'Frequency in hertz must be non-negative.')
    if (frequencyHz.length && hz <= frequencyHz.at(-1)) {
      fail(line, 'Frequencies must be in strictly increasing order.')
    }
    frequencyHz.push(hz)

    for (const [traceIndex, name] of traceNames.entries()) {
      const first = readNumber(fields[1 + 2 * traceIndex], line, `${name} value`)
      const second = readNumber(fields[2 + 2 * traceIndex], line, `${name} value`)
      const { db, phaseDeg } = readPair(first, second, options.format, line)
      traces[name].db.push(db)
      traces[name].phaseDeg.push(phaseDeg)
    }
  }
  if (!options) throw new MeasurementFileError('An option line beginning with # is required.')
  if (!frequencyHz.length) throw new MeasurementFileError('No S-parameter data points were found.')

  const { frequencyUnit, format, resistanceOhms } = options
  return { filename, ports, resistanceOhms, unit: frequencyUnit.label, format, frequencyHz, traces }
}

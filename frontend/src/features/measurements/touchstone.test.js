import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { parseTouchstone, TOUCHSTONE_MAX_BYTES, TOUCHSTONE_MAX_POINTS } from './touchstone.js'

const CLOSE_ENOUGH = 1e-12

test('maps asymmetric two-port RI data in Touchstone 1.0 order', () => {
  const measurement = parseTouchstone('Bench device.S2P', [
    '\ufeff! Fixture exercises BOM, CRLF, scientific notation, and trailing comments.',
    '# s R 75 MHz ri',
    '1.5e3\t.3 .4 .6 .8 -.3 .4 0 0 ! S21 and S12 intentionally differ.',
    '2000 1 0 0 1 0 -1 -1 0',
  ].join('\r\n'))

  assert.equal(measurement.filename, 'Bench device.S2P')
  assert.equal(measurement.ports, 2)
  assert.equal(measurement.resistanceOhms, 75)
  assert.equal(measurement.unit, 'MHz')
  assert.equal(measurement.format, 'RI')
  assert.deepEqual(measurement.frequencyHz, [1.5e9, 2e9])
  assert.deepEqual(Object.keys(measurement.traces), ['S11', 'S21', 'S12', 'S22'])
  assert.ok(Math.abs(measurement.traces.S11.db[0] - 20 * Math.log10(0.5)) < CLOSE_ENOUGH)
  assert.ok(Math.abs(measurement.traces.S21.db[0]) < CLOSE_ENOUGH)
  assert.ok(Math.abs(measurement.traces.S12.db[0] - 20 * Math.log10(0.5)) < CLOSE_ENOUGH)
  assert.ok(Math.abs(measurement.traces.S21.phaseDeg[0] - 53.13010235415598) < CLOSE_ENOUGH)
  assert.ok(Math.abs(measurement.traces.S12.phaseDeg[0] - 126.86989764584402) < CLOSE_ENOUGH)
  assert.deepEqual(measurement.traces.S22, { db: [null, 0], phaseDeg: [null, 180] })
})

test('applies option defaults individually and ignores subsequent option lines', () => {
  const defaultMeasurement = parseTouchstone('bench.s1p', '! comment\r#\r1 0.1 -450\r')
  assert.equal(defaultMeasurement.resistanceOhms, 50)
  assert.equal(defaultMeasurement.unit, 'GHz')
  assert.equal(defaultMeasurement.format, 'MA')
  assert.deepEqual(defaultMeasurement.frequencyHz, [1e9])
  assert.deepEqual(defaultMeasurement.traces.S11, { db: [-20], phaseDeg: [-450] })
  assert.deepEqual(Object.keys(defaultMeasurement.traces), ['S11'])

  const mixedOptions = parseTouchstone('bench.s1p', '# kHz\n1 1 10\n# Hz S DB R 75\n2 0 -67')
  assert.equal(mixedOptions.resistanceOhms, 50)
  assert.deepEqual(mixedOptions.frequencyHz, [1000, 2000])
  assert.deepEqual(mixedOptions.traces.S11, { db: [0, null], phaseDeg: [10, null] })
})

test('preserves exact DB input, including DC, positive dB and values outside linear float range', () => {
  const measurement = parseTouchstone('fixed-device.s1p', '# Hz dB r 50\n0 -8000 -4.25e1\n10 +3.5 0')
  assert.equal(measurement.unit, 'Hz')
  assert.equal(measurement.format, 'DB')
  assert.deepEqual(measurement.frequencyHz, [0, 10])
  assert.deepEqual(measurement.traces.S11, { db: [-8000, 3.5], phaseDeg: [-42.5, 0] })
})

test('converts RI values without intermediate magnitude overflow or underflow', () => {
  const measurement = parseTouchstone('fixture.s1p', '# Hz RI\n0 1.7e308 1.7e308\n1 5e-324 5e-324')
  const { db, phaseDeg } = measurement.traces.S11
  assert.ok(Number.isFinite(db[0]) && db[0] > 6164)
  assert.ok(Number.isFinite(db[1]) && db[1] < -6450)
  assert.deepEqual(phaseDeg, [45, 45])
})

test('normalizes equivalent frequencies across units without intermediate rounding', () => {
  const hertz = parseTouchstone('bench.s1p', '# Hz\n1000000001 1 0')
  const ghz = parseTouchstone('bench.s1p', '# GHz\n1.000000001 1 0')
  const mhz = parseTouchstone('bench.s1p', '# MHz\n1000000001e-6 1 0')
  assert.deepEqual(ghz.frequencyHz, hertz.frequencyHz)
  assert.deepEqual(mhz.frequencyHz, hertz.frequencyHz)
})

test('rejects ambiguous or unsupported syntax with a useful error', () => {
  const cases = [
    ['empty.s1p', '', /option line/i],
    ['blank.s2p', '# MHz S RI', /no S-parameter data/i],
    ['headerless.s1p', '1 1 0', /line 1.+option line/i],
    ['renamed.s1p', '[Version] 2.1\n#', /line 1.+Touchstone 2.x/i],
    ['unsupported.s3p', '#', /\.s1p or \.s2p/],
    ['wrong-type.s1p', '# MHz Z RI\n1 1 0', /line 1.+Unsupported option/i],
    ['wrong-unit.s1p', '# THz\n1 1 0', /line 1.+Unsupported option/i],
    ['resistance.s1p', '# R\n1 1 0', /line 1.+Reference resistance/i],
    ['impedance.s2p', '# R 50 75\n1 1 0 1 0 1 0 1 0', /line 1.+per port/i],
    ['duplicate.s1p', '# MA RI\n1 1 0', /line 1.+more than once/i],
    ['negative-ohms.s1p', '# R -50\n1 1 0', /line 1.+greater than zero/i],
    ['noise.s2p', '#\n2 1 0 1 0 1 0 1 0\n1 1 0 1 0', /line 3.+noise data/i],
    ['width.s2p', '#\n1 1 0', /line 2.+4 S-parameter/i],
    ['split.s2p', '#\n1 1 0 1\n0 1 0 1 0', /line 2.+4 S-parameter/i],
    ['invalid-ma.s1p', '#\n1 -.1 0', /line 2.+magnitude cannot be negative/i],
    ['bad-order.s1p', '#\n2 1 0\n1 1 0', /line 3.+strictly increasing/i],
    ['duplicate-frequency.s1p', '#\n1 1 0\n1.000 1 0', /line 3.+strictly increasing/i],
    ['negative-frequency.s1p', '#\n-1 1 0', /line 2.+non-negative/i],
    ['overflow.s1p', '#\n1e300 1 0', /line 2.+outside the supported numeric range/i],
    ['invalid-number.s1p', '#\n1 0x1 NaN', /line 2.+finite decimal number/i],
    ['nan.s1p', '#\n1 1 NaN', /line 2.+finite decimal number/i],
    ['infinity.s1p', '# DB\n1 -Inf 0', /line 2.+finite decimal number/i],
    ['too-large.s1p', '#\n1 1e500 0', /line 2.+outside the supported numeric range/i],
    ['too-small.s1p', '#\n1 1e-500 0', /line 2.+outside the supported numeric range/i],
  ]

  for (const [filename, content, error] of cases) {
    assert.throws(() => parseTouchstone(filename, content), error, filename)
  }
})

test('enforces a bounded file size and data-point count', () => {
  const nonAsciiComment = 'é'.repeat(TOUCHSTONE_MAX_BYTES / 2)
  assert.throws(() => parseTouchstone('large.s1p', `!${nonAsciiComment}\n#\n1 1 0`), /larger than 2 MiB/i)
  const maxSweep = ['# Hz MA', ...Array.from({ length: TOUCHSTONE_MAX_POINTS }, (_, point) => `${point} 1 0`)].join('\n')
  assert.equal(parseTouchstone('full.s1p', maxSweep).frequencyHz.length, TOUCHSTONE_MAX_POINTS)
  assert.throws(() => parseTouchstone('overfull.s1p', `${maxSweep}\n${TOUCHSTONE_MAX_POINTS} 1 0`), /exceeds 10,000 data points/i)
})

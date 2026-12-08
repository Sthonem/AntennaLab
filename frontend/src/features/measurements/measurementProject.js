import { MeasurementFileError, parseTouchstone, TOUCHSTONE_MAX_BYTES } from './touchstone.js'

const PROJECT_FORMAT = 'antennalab-measurements'
const PROJECT_VERSION = 1
export const PROJECT_MAX_BYTES = 2 * TOUCHSTONE_MAX_BYTES * 6 + 128 * 1024
export const PROJECT_NOTES_LIMIT = 2000

export function encodeMeasurementProject({ files, parameter, mode, fixtureConfirmed, notes }) {
  return JSON.stringify({
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    files: files.map(({ filename, text }) => ({ filename, text })),
    view: { parameter, mode, fixtureConfirmed, notes },
  })
}

export function decodeMeasurementProject(text) {
  if (text.length > PROJECT_MAX_BYTES || new TextEncoder().encode(text).length > PROJECT_MAX_BYTES) {
    throw new MeasurementFileError('The project exceeds the supported file size.')
  }

  let project
  try {
    project = JSON.parse(text)
  } catch {
    throw new MeasurementFileError('The project file contains invalid JSON.')
  }
  if (project?.format !== PROJECT_FORMAT || project.version !== PROJECT_VERSION) {
    throw new MeasurementFileError('Unsupported AntennaLab project format or version.')
  }
  if (!Array.isArray(project.files) || project.files.length < 1 || project.files.length > 2) {
    throw new MeasurementFileError('A project must contain one or two Touchstone files.')
  }

  const files = project.files.map((file, index) => {
    const filename = file?.filename
    if (typeof filename !== 'string' || filename.length > 255 || /[/\\\u0000-\u001f]/.test(filename)) {
      throw new MeasurementFileError('File {file} has an invalid name.', { values: { file: index === 0 ? 'A' : 'B' } })
    }
    try {
      return { filename, text: file.text, data: parseTouchstone(filename, file.text) }
    } catch (error) {
      throw new MeasurementFileError(error.source ?? error.message, { values: error.values, line: error.line, filename })
    }
  })
  const view = project.view
  if (typeof view?.parameter !== 'string' || !Object.hasOwn(files[0].data.traces, view.parameter) || !['db', 'phaseDeg'].includes(view.mode)
    || typeof view.fixtureConfirmed !== 'boolean' || (view.fixtureConfirmed && files.length !== 2)
    || typeof view.notes !== 'string' || view.notes.length > PROJECT_NOTES_LIMIT) {
    throw new MeasurementFileError('The project contains invalid view settings or notes.')
  }
  return { files, parameter: view.parameter, mode: view.mode, fixtureConfirmed: view.fixtureConfirmed, notes: view.notes }
}

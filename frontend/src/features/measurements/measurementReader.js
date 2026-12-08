import { decodeMeasurementProject } from './measurementProject.js'
import { MeasurementFileError, parseTouchstone } from './touchstone.js'

self.addEventListener('message', async ({ data: { file, isProject } }) => {
  let text
  try {
    text = await file.text()
  } catch {
    self.postMessage({ error: { source: 'The selected file could not be read.' } })
    return
  }

  try {
    const result = isProject ? decodeMeasurementProject(text) : {
      filename: file.name, text, data: parseTouchstone(file.name, text),
    }
    self.postMessage({ result })
  } catch (error) {
    const detail = error instanceof MeasurementFileError
      ? { source: error.source, values: error.values, line: error.line, filename: error.filename }
      : { source: 'The selected file could not be read.' }
    self.postMessage({ error: detail })
  }
})

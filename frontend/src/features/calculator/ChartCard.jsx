import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, X } from 'lucide-react'
import { useTranslator } from '../../shared/language.jsx'
import './ChartCard.css'

const chartCardTr = {
  'Expand {title}': '{title} grafiğini genişlet',
  'Close chart': 'Grafiği kapat',
}

export default function ChartCard({ title, icon: Icon, className = '', children }) {
  const t = useTranslator(chartCardTr)
  const dialogId = useId()
  const titleId = `${dialogId}-title`
  const dialog = useRef(null)
  const inlineSlot = useRef(null)
  const dialogSlot = useRef(null)
  const expandButton = useRef(null)
  const [chartHost, setChartHost] = useState(null)

  useLayoutEffect(() => {
    // Move the portal container to expand the chart without remounting its contents.
    const slot = inlineSlot.current
    const host = slot.ownerDocument.createElement('div')
    host.className = 'al-chart-content'
    slot.append(host)
    setChartHost(host)
    return () => host.remove()
  }, [])

  function expandChart() {
    if (!chartHost || dialog.current.open) return
    inlineSlot.current.style.minBlockSize = `${inlineSlot.current.getBoundingClientRect().height}px`
    dialog.current.showModal()
    dialogSlot.current.append(chartHost)
  }

  function restoreChart() {
    if (dialog.current.open) return
    inlineSlot.current.append(chartHost)
    inlineSlot.current.style.removeProperty('min-block-size')
    expandButton.current.focus({ preventScroll: true })
  }

  return (
    <section className={`al-viz-card al-chart-card ${className}`.trim()}>
      <div className="al-chart-card-header">
        <h2 className="al-viz-head">{Icon && <Icon size={13} aria-hidden="true" />} {title}</h2>
        <button ref={expandButton} className="al-icon-btn" type="button" aria-haspopup="dialog"
          aria-controls={dialogId} aria-label={t('Expand {title}', { title })}
          title={t('Expand {title}', { title })} onClick={expandChart}>
          <Maximize2 size={15} aria-hidden="true" />
        </button>
      </div>
      <div ref={inlineSlot} className="al-chart-inline" />
      <dialog id={dialogId} ref={dialog} className="al-chart-dialog" aria-labelledby={titleId} onClose={restoreChart}>
        <div className="al-chart-dialog-header">
          <h2 id={titleId}>{Icon && <Icon size={18} aria-hidden="true" />} {title}</h2>
          <button className="al-icon-btn" type="button" aria-label={t('Close chart')}
            title={t('Close chart')} onClick={() => dialog.current.close()}>
            <X size={19} aria-hidden="true" />
          </button>
        </div>
        <div ref={dialogSlot} className="al-chart-dialog-body" />
      </dialog>
      {chartHost && createPortal(children, chartHost)}
    </section>
  )
}

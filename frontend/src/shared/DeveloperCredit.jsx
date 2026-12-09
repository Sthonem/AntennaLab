import { useTranslator } from './language'

export default function DeveloperCredit() {
  const t = useTranslator()
  return (
    <p className="developer-credit">
      {t('Developed by')} <a href="https://github.com/Sthonem" target="_blank" rel="noreferrer">Erdem Aslan</a>
    </p>
  )
}

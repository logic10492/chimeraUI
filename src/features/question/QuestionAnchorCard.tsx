import { useTranslation } from 'react-i18next'
import { ExternalLinkIcon, QuestionIcon } from '../../components/Icons'

interface QuestionAnchorCardProps {
  quoteText: string
  onJump: () => void
}

/** 疑问分屏顶部的锚点引用卡片 */
export function QuestionAnchorCard({ quoteText, onJump }: QuestionAnchorCardProps) {
  const { t } = useTranslation('chat')

  return (
    <div className="shrink-0 border-b border-border-200/50 bg-bg-200/30 px-3 py-2">
      <div className="flex items-center gap-1.5 text-[length:var(--fs-xs)] text-text-400">
        <QuestionIcon size={12} />
        <span>{t('questionSplit.anchorLabel')}</span>
      </div>
      <div className="mt-1 line-clamp-3 text-[length:var(--fs-sm)] leading-relaxed text-text-200">
        「{quoteText}」
      </div>
      <button
        type="button"
        onClick={onJump}
        className="mt-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[length:var(--fs-xs)] text-accent-main-100 transition-colors hover:bg-accent-main-100/10"
      >
        <span>{t('questionSplit.fromParent')}</span>
        <span aria-hidden="true">·</span>
        <span>{t('questionSplit.jump')}</span>
        <ExternalLinkIcon size={10} />
      </button>
    </div>
  )
}
import { forwardRef, useId } from 'react'
import { Lock } from 'lucide-react'

export interface PremiumModalProps {
  open: boolean
  onActivate: () => void
  onClose: () => void
  title?: string
  description?: string
  position?: 'absolute' | 'fixed'
}

const RING = 'outline-none focus:ring-2 focus:ring-[#EDEDEE] focus:ring-offset-2 focus:ring-offset-[#161617]'

export const PremiumModal = forwardRef<HTMLDivElement, PremiumModalProps>(function PremiumModal(
  {
    open,
    onActivate,
    onClose,
    title = '1080p доступно в Premium',
    description = 'На тарифе Free доступны 480p и 720p. Демо-режим Premium включает 1080p на этом устройстве.',
    position = 'absolute',
  },
  ref,
) {
  const titleId = useId()

  if (!open) return null

  return (
    <div
      className={`${position} inset-0 z-20 flex items-center justify-center bg-black/70 p-8`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex w-[480px] max-w-full flex-col gap-6 rounded-2xl border border-white/10 bg-[#161617] p-8"
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-[#A1A1A6]">
            <Lock size={16} strokeWidth={1.5} />
            <span className="text-sm">Тариф Free</span>
          </div>
          <h2 id={titleId} className="text-xl font-medium text-[#EDEDEE]">
            {title}
          </h2>
          <p className="text-base text-[#A1A1A6]">{description}</p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            data-nav=""
            data-nav-initial=""
            onClick={onActivate}
            className={`h-12 w-full rounded-lg bg-[#E8B04B] px-4 text-base font-medium text-[#17120A] transition-colors duration-150 hover:bg-[#EDBC62] ${RING}`}
          >
            Активировать демо-режим Premium
          </button>
          <button
            type="button"
            data-nav=""
            onClick={onClose}
            className={`h-12 w-full rounded-lg px-4 text-base text-[#A1A1A6] transition-colors duration-150 hover:bg-white/10 hover:text-[#EDEDEE] ${RING}`}
          >
            Не сейчас
          </button>
        </div>
      </div>
    </div>
  )
})

export default PremiumModal

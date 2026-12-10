import { useSpringPresence } from '../../lib/physics'

export function AnimatedPresence({
  show,
  children,
  className,
}: {
  show: boolean
  children: React.ReactNode
  className?: string
}) {
  const { shouldRender, ref } = useSpringPresence<HTMLDivElement>(show, {
    from: { opacity: 0, scale: 0.9 },
    to: { opacity: 1, scale: 1 },
    spring: 'popover',
  })

  if (!shouldRender) return null

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  )
}

/**
 * ExpandableSection - 平滑高度展开动画
 * 使用 CSS Grid 技巧实现从 0 到实际高度的平滑过渡
 * 同时处理 margin 过渡，避免隐藏时占用空间
 */
export function ExpandableSection({
  show,
  children,
  className = '',
}: {
  show: boolean
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity,margin] duration-300 ease-out ${
        show ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 !m-0'
      } ${className}`}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  )
}

import * as React from "react"

interface AvatarImageProps {
  /** 头像地址；为 null/空时不渲染 img，直接显示 fallback */
  src: string | null | undefined
  /** 无头像或加载失败时的占位内容（通常是首字母） */
  fallback: React.ReactNode
  className?: string
  fallbackClassName?: string
}

/**
 * 带加载失败回退的头像图。<img> 的 src 为空不会发起请求，
 * 因此无头像时只渲染 fallback。
 */
function AvatarImage({ src, fallback, className, fallbackClassName }: AvatarImageProps) {
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    setFailed(false)
  }, [src])

  if (!src || failed) {
    return <span className={fallbackClassName}>{fallback}</span>
  }

  return <img src={src} alt="" className={className} onError={() => setFailed(true)} />
}

export { AvatarImage }
export type { AvatarImageProps }

import * as React from 'react'
import { cn } from '@/lib/utils'

/** 凹陷输入框（trough fill + 顶部内阴影），键盘聚焦时显示高对比度青菜绿焦点轮廓 */
export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => {
  return (
    <input
      ref={ref}
      className={cn(
        'mf-inset h-11 w-full px-4 text-base text-ink placeholder:text-secondary/70 sm:text-[15px]',
        'focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        className,
      )}
      {...props}
    />
  )
})
Input.displayName = 'Input'

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      className={cn(
        'mf-inset min-h-[88px] w-full px-4 py-3 text-base text-ink placeholder:text-secondary/70 sm:text-[15px]',
        'focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        className,
      )}
      {...props}
    />
  )
})
Textarea.displayName = 'Textarea'

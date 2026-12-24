/** The blueberry drawing from the prototype: a blue circle with a smile. Decorative. */
export function BlueberryHead({ size, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="50" cy="50" r="47" fill="#185FA5" />
      <circle cx="37" cy="46" r="5" fill="#fff" />
      <circle cx="63" cy="46" r="5" fill="#fff" />
      <path d="M37 61 Q50 71 63 61" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" fill="none" />
    </svg>
  )
}

export default function Mascot({ size }: { size: number }) {
  return <BlueberryHead size={size} />
}

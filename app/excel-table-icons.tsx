import type {SVGProps} from 'react';

type IconProps = SVGProps<SVGSVGElement> & {size?: number};

function Svg({size = 13, children, ...props}: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function IconAlignLeft(p: IconProps) {
  return <Svg {...p}><path d="M2 3.5h12M2 8h8M2 12.5h10" /></Svg>;
}
export function IconAlignCenter(p: IconProps) {
  return <Svg {...p}><path d="M2 3.5h12M4 8h8M3 12.5h10" /></Svg>;
}
export function IconAlignRight(p: IconProps) {
  return <Svg {...p}><path d="M2 3.5h12M6 8h8M4 12.5h10" /></Svg>;
}
export function IconPin(p: IconProps) {
  return <Svg {...p}><path d="M9.5 2.5l4 4-2.5 2.5.5 3-3-3-3.5 3.5M6.5 5.5L9.5 2.5M4 8l2.5-2.5" /></Svg>;
}
export function IconPinOff(p: IconProps) {
  return <Svg {...p}><path d="M2 2l12 12M9.5 2.5l4 4-1.5 1.5M5.5 10.5L2.5 13.5" /></Svg>;
}
export function IconEyeOff(p: IconProps) {
  return <Svg {...p}><path d="M2 2l12 12M6.7 6.7a2 2 0 002.6 2.6M4.2 4.6C2.9 5.5 2 6.8 1.5 8c1.1 2.5 3.6 4.2 6.5 4.2 1.2 0 2.3-.3 3.3-.8M9.5 3.9c2.2.5 4 2 5 4.1-.4.9-1 1.7-1.7 2.3" /></Svg>;
}
export function IconRows(p: IconProps) {
  return <Svg {...p}><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M2 6.2h12M2 9.8h12" /></Svg>;
}
export function IconWrap(p: IconProps) {
  return <Svg {...p}><path d="M2 4h12M2 8h9.5a2 2 0 010 4H9m0 0l1.8-1.8M9 12l1.8 1.8M2 12h4" /></Svg>;
}
export function IconColumns(p: IconProps) {
  return <Svg {...p}><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M6 2.5v11M10 2.5v11" /></Svg>;
}
export function IconPalette(p: IconProps) {
  return <Svg {...p}><path d="M8 2a6 6 0 100 12h1.2a1.3 1.3 0 00.9-2.2 1.3 1.3 0 01.9-2.2H12a2 2 0 002-2A5.6 5.6 0 008 2z" /><circle cx="5.5" cy="6.5" r=".7" fill="currentColor" /><circle cx="8" cy="5" r=".7" fill="currentColor" /><circle cx="10.5" cy="6.5" r=".7" fill="currentColor" /></Svg>;
}
export function IconCopy(p: IconProps) {
  return <Svg {...p}><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M3.5 10.5h-.8a1.2 1.2 0 01-1.2-1.2V3.7a1.2 1.2 0 011.2-1.2h5.6a1.2 1.2 0 011.2 1.2v.8" /></Svg>;
}
export function IconReset(p: IconProps) {
  return <Svg {...p}><path d="M3 6.5A5.5 5.5 0 118 13.5 5.4 5.4 0 013.6 11M3 3v3.5h3.5" /></Svg>;
}
export function IconPlus(p: IconProps) {
  return <Svg {...p}><path d="M8 3v10M3 8h10" /></Svg>;
}
export function IconTrash(p: IconProps) {
  return <Svg {...p}><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></Svg>;
}
export function IconClose(p: IconProps) {
  return <Svg {...p}><path d="M4 4l8 8M12 4l-8 8" /></Svg>;
}
export function IconSortAsc(p: IconProps) {
  return <Svg {...p}><path d="M5 13V3m0 0L2.5 5.5M5 3l2.5 2.5M10 12h4M10 8h3M10 4h2" /></Svg>;
}
export function IconSortDesc(p: IconProps) {
  return <Svg {...p}><path d="M5 3v10m0 0L2.5 10.5M5 13l2.5-2.5M10 4h4M10 8h3M10 12h2" /></Svg>;
}

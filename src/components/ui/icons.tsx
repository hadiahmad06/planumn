import type { SVGProps } from "react";

/** Small stroke icons (16px default). Add new ones here rather than pulling in an icon library. */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ children, size = 16, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...props}
    >
      {children}
    </svg>
  );
}

export const PlusIcon = (p: IconProps) => <Icon {...p}><path d="M8 3.5v9M3.5 8h9" /></Icon>;
export const CloseIcon = (p: IconProps) => <Icon {...p}><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></Icon>;
export const CheckIcon = (p: IconProps) => <Icon {...p}><path d="M3.5 8.5l3 3 6-7" /></Icon>;
export const DotsIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="3.5" cy="8" r="0.6" fill="currentColor" />
    <circle cx="8" cy="8" r="0.6" fill="currentColor" />
    <circle cx="12.5" cy="8" r="0.6" fill="currentColor" />
  </Icon>
);
export const CalendarIcon = (p: IconProps) => <Icon {...p}><rect x="2.5" y="3.4" width="11" height="10" rx="1.6" /><path d="M2.5 6.6h11M5.6 2v2.6M10.4 2v2.6" /></Icon>;
export const InfoIcon = (p: IconProps) => <Icon {...p}><circle cx="8" cy="8" r="5.6" /><path d="M8 7.2v3.6" /><circle cx="8" cy="5.2" r="0.5" fill="currentColor" /></Icon>;
export const LockIcon = (p: IconProps) => (
  <Icon {...p}><rect x="3.5" y="7" width="9" height="6" rx="1.2" /><path d="M5.5 7V5.2a2.5 2.5 0 015 0V7" /></Icon>
);
export const SearchIcon = (p: IconProps) => (
  <Icon {...p}><circle cx="7" cy="7" r="4.25" /><path d="M10.2 10.2L13 13" /></Icon>
);
export const FilterIcon = (p: IconProps) => (
  <Icon {...p}><path d="M2.5 4h11M4.5 8h7M6.5 12h3" /></Icon>
);
export const GripIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="6" cy="4" r="0.6" fill="currentColor" />
    <circle cx="10" cy="4" r="0.6" fill="currentColor" />
    <circle cx="6" cy="8" r="0.6" fill="currentColor" />
    <circle cx="10" cy="8" r="0.6" fill="currentColor" />
    <circle cx="6" cy="12" r="0.6" fill="currentColor" />
    <circle cx="10" cy="12" r="0.6" fill="currentColor" />
  </Icon>
);
export const SettingsIcon = (p: IconProps) => (
  <Icon {...p}><circle cx="8" cy="8" r="2" /><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" /></Icon>
);
export const AlertIcon = (p: IconProps) => (
  <Icon {...p}><path d="M8 2.2l6 10.6H2z" /><path d="M8 6.5v2.8M8 11.1v.1" /></Icon>
);

export const ArrowRightIcon = (p: IconProps) => <Icon {...p}><path d="M3 8h9.5M8.5 4l4 4-4 4" /></Icon>;
export const UploadIcon = (p: IconProps) => <Icon {...p}><path d="M8 10.5V2.8M5 5.5l3-3 3 3M2.8 10.5v1.7c0 .6.5 1.1 1.1 1.1h8.2c.6 0 1.1-.5 1.1-1.1v-1.7" /></Icon>;
export const PlayIcon = (p: IconProps) => <Icon {...p}><path d="M5.2 3.4l7 4.6-7 4.6z" /></Icon>;
export const UserIcon = (p: IconProps) => <Icon {...p}><circle cx="8" cy="5.5" r="2.6" /><path d="M2.8 13.4c.6-2.4 2.6-3.7 5.2-3.7s4.6 1.3 5.2 3.7" /></Icon>;
export const HistoryIcon = (p: IconProps) => <Icon {...p}><path d="M2.6 8a5.4 5.4 0 105.4-5.4A5.5 5.5 0 004.4 4M2.6 2.6V5h2.4M8 5v3.2l2 1.3" /></Icon>;
export const SparkleIcon = (p: IconProps) => <Icon {...p}><path d="M7 2.2l1.2 3.3 3.3 1.2-3.3 1.2L7 11.2 5.8 7.9 2.5 6.7l3.3-1.2zM12.2 10l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z" /></Icon>;
export const ListCheckIcon = (p: IconProps) => <Icon {...p}><path d="M2.5 4.2l1.1 1.1 1.9-2.1M2.5 9.2l1.1 1.1 1.9-2.1M7.8 4.4h5.7M7.8 9.4h5.7M7.8 13h5.7" /></Icon>;
export const LayersIcon = (p: IconProps) => <Icon {...p}><path d="M8 2.4l5.6 3L8 8.4l-5.6-3zM2.6 8.2L8 11.1l5.4-2.9M2.6 10.9L8 13.8l5.4-2.9" /></Icon>;
export const CompassIcon = (p: IconProps) => <Icon {...p}><circle cx="8" cy="8" r="5.6" /><path d="M10.4 5.6L9.2 9.2 5.6 10.4l1.2-3.6z" /></Icon>;
export const BarChartIcon = (p: IconProps) => <Icon {...p}><path d="M3 13.2V8.4M6.5 13.2V3.4M10 13.2V6.4M13.4 13.2V9.6" /></Icon>;
export const ShareIcon = (p: IconProps) => <Icon {...p}><path d="M6.8 9.2l2.4-2.4M5.4 7.4l-1 1a2.4 2.4 0 003.4 3.4l1-1M10.6 8.6l1-1a2.4 2.4 0 00-3.4-3.4l-1 1" /></Icon>;
export const CompareIcon = (p: IconProps) => <Icon {...p}><rect x="2.4" y="3" width="4.8" height="10" rx="1.2" /><rect x="8.8" y="3" width="4.8" height="10" rx="1.2" /></Icon>;
export const RestoreIcon = (p: IconProps) => <Icon {...p}><path d="M3 5.2h10M4 5.2l.6 7c.1.6.5 1 1.1 1h4.6c.6 0 1-.4 1.1-1l.6-7M6.2 3.2h3.6" /></Icon>;
export const DownloadIcon = (p: IconProps) => <Icon {...p}><path d="M8 2.8v7.7M5 7.6l3 3 3-3M2.8 10.5v1.7c0 .6.5 1.1 1.1 1.1h8.2c.6 0 1.1-.5 1.1-1.1v-1.7" /></Icon>;
export const ChevronDownIcon = (p: IconProps) => <Icon {...p}><path d="M4 6.2l4 4 4-4" /></Icon>;
export const TrashIcon = (p: IconProps) => <Icon {...p}><path d="M3 4.6h10M6.4 4.6V3.2h3.2v1.4M4.4 4.6l.5 8c0 .6.5 1 1.1 1h4c.6 0 1-.4 1.1-1l.5-8M6.7 7v3.8M9.3 7v3.8" /></Icon>;
export const PencilIcon = (p: IconProps) => <Icon {...p}><path d="M10.2 3.4l2.4 2.4M3 13l.6-2.8 6.6-6.8 2.4 2.4-6.8 6.6z" /></Icon>;
export const UndoIcon = (p: IconProps) => <Icon {...p}><path d="M3.4 6.2h6.1a3.2 3.2 0 010 6.4H6M3.4 6.2l2.6-2.6M3.4 6.2L6 8.8" /></Icon>;
export const ArrowLeftIcon = (p: IconProps) => <Icon {...p}><path d="M13 8H3.5M7.5 4l-4 4 4 4" /></Icon>;
export const FolderIcon = (p: IconProps) => <Icon {...p}><path d="M2.4 4.6c0-.6.5-1.1 1.1-1.1h2.7l1.4 1.6h4.9c.6 0 1.1.5 1.1 1.1v5.6c0 .6-.5 1.1-1.1 1.1H3.5c-.6 0-1.1-.5-1.1-1.1z" /></Icon>;
export const CopyIcon = (p: IconProps) => <Icon {...p}><rect x="5.6" y="5.6" width="7.4" height="7.4" rx="1.4" /><path d="M10.4 5.6V4.4c0-.6-.5-1.1-1.1-1.1H4.5c-.6 0-1.1.5-1.1 1.1v4.8c0 .6.5 1.1 1.1 1.1h1.1" /></Icon>;
export const MailIcon = (p: IconProps) => <Icon {...p}><rect x="2.4" y="3.6" width="11.2" height="8.8" rx="1.4" /><path d="M2.8 4.6L8 8.6l5.2-4" /></Icon>;
export const BrowserIcon = (p: IconProps) => <Icon {...p}><rect x="2.2" y="3" width="11.6" height="10" rx="1.6" /><path d="M2.2 6h11.6M4.6 4.5h.1M6.5 4.5h.1" /></Icon>;

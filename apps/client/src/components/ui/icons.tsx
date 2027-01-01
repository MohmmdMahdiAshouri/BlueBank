'use client';

import {
  ArrowLeft,
  ArrowUp,
  AtSign,
  Calendar,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleQuestionMark,
  Clock,
  ContactRound,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  MessageCircleQuestionMark,
  MessagesSquare,
  Monitor,
  Moon,
  PartyPopper,
  PhoneCall,
  RotateCcw,
  Search,
  Smartphone,
  Sun,
  Ticket,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import type { SVGProps } from 'react';

export type IconProps = SVGProps<SVGSVGElement>;

/** Custom national-ID card icon matching design/assets/icons/national-id.svg */
export function NationalIdIcon({ className, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="9" cy="11" r="2" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M6 16c.6-1.2 1.7-1.8 3-1.8s2.4.6 3 1.8M14.5 10h4M14.5 13.5h4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Semantic icon registry — RTL directions are chosen explicitly rather than mirrored via CSS. */
export const Icons = {
  back: ChevronRight,
  next: ArrowLeft,
  close: X,
  help: CircleQuestionMark,
  phone: Smartphone,
  nationalId: NationalIdIcon,
  person: UserRound,
  calendar: Calendar,
  referralTicket: Ticket,
  usernameAt: AtSign,
  passwordKey: KeyRound,
  showPassword: Eye,
  hidePassword: EyeOff,
  ruleMet: CircleCheck,
  search: Search,
  check: Check,
  video: Video,
  retake: RotateCcw,
  sendUp: ArrowUp,
  statusPending: Clock,
  statusApproved: PartyPopper,
  statusRejected: CircleAlert,
  supportFaq: MessageCircleQuestionMark,
  supportChat: MessagesSquare,
  supportCall: PhoneCall,
  biometric: Fingerprint,
  forgotUsername: ContactRound,
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
} as const;

export type IconName = keyof typeof Icons;

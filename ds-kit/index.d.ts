import * as React from 'react';

export interface CostLedgerEntry {
  projectSlug?: string;
  outcome?: 'complete' | 'cap_breach' | 'uat_fail' | 'returned' | string;
  totalUsd?: number;
  cacheSavingsUsd?: number;
  lanes?: Record<string, number>;
}

export interface CostDashboardProps {
  entries?: CostLedgerEntry[];
}
export declare function CostDashboard(props: CostDashboardProps): React.JSX.Element;

export interface FileTreeEntry {
  type: 'file' | 'dir';
  path: string;
}

export interface FileTreeProps {
  entries?: FileTreeEntry[];
  ready?: boolean;
}
export declare function FileTree(props: FileTreeProps): React.JSX.Element;

export interface LoadingScreenProps {
  brandName?: string;
  logoSrc?: string;
  onComplete?: () => void;
}
export declare function LoadingScreen(props: LoadingScreenProps): React.JSX.Element;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'start' | 'stop' | 'resume';
  children?: React.ReactNode;
}
export declare function Button(props: ButtonProps): React.JSX.Element;

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
}
export declare function Input(props: InputProps): React.JSX.Element;

export interface StageItemProps {
  label?: string;
  state?: 'idle' | 'active' | 'done';
}
export declare function StageItem(props: StageItemProps): React.JSX.Element;

export interface ExitBadgeProps {
  ok?: boolean;
  children?: React.ReactNode;
}
export declare function ExitBadge(props: ExitBadgeProps): React.JSX.Element;

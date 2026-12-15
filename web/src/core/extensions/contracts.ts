import type { ComponentType, ReactNode } from 'react';

export interface NavContribution {
  id: string;
  label: string;
  route: string;
  icon: ComponentType<{ className?: string }>;
}

export interface HeaderSlotContext {
  activeRoute: string;
  navigate: (route: string) => void;
}

export interface HeaderSlotContribution {
  id: string;
  order: number;
  render: (context?: HeaderSlotContext) => ReactNode;
}

export interface ViewRenderContext {
  activeRoute: string;
  navigate: (route: string) => void;
}

export interface ViewContribution {
  route: string;
  title: string;
  render: (context: ViewRenderContext) => ReactNode;
}

export interface RailSlotContext {
  activeRoute: string;
  navigate: (route: string) => void;
}

export interface RailSlotContribution {
  id: string;
  order: number;
  render: (context: RailSlotContext) => ReactNode;
}

/**
 * Isolated extension descriptor implemented by self-contained feature modules.
 * Allows adding new workspaces, header telemetry, or rail sections without editing shell code.
 */
export interface FeatureModule {
  id: string;
  order: number;
  nav?: NavContribution;
  headerSlot?: HeaderSlotContribution;
  railSlot?: RailSlotContribution;
  view?: ViewContribution;
}

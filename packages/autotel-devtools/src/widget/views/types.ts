import type { Component } from 'svelte';
import type { TabType } from '../types';

/** The views a build bundled, by tab. */
export type ViewRegistry = Partial<Record<TabType, Component>>;
